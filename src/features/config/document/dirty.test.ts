import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { getNextDirtyFields } from './dirty';
import { readVisualDocument } from './read';
import { writeVisualDocument } from './write';
import { getVisualConfigValidationErrors } from './validation';

describe('visual document change tracking', () => {
  it('tracks every scalar returned by the reader and clears only the reverted field', () => {
    const base = readVisualDocument('');
    for (const [name, value] of Object.entries(base)) {
      if (typeof value !== 'string' && typeof value !== 'boolean') continue;
      const patch = { [name]: typeof value === 'boolean' ? !value : value + 'x' };
      const initial = new Set(['unrelated']);
      const dirty = getNextDirtyFields(initial, patch, { ...base, ...patch }, base);
      expect([...dirty], name).toEqual(['unrelated', name]);
      expect([...initial]).toEqual(['unrelated']);
      expect([...getNextDirtyFields(dirty, { [name]: value }, base, base)], name).toEqual([
        'unrelated',
      ]);
    }
  });

  it('distinguishes omitted, inherited and explicitly cleared optional maps', () => {
    const base = readVisualDocument('routing: {per-auth-concurrency: 2}\n');
    const next = { ...base, routingAdmission: undefined, trafficVisibility: undefined };
    const initial = new Set(['debug']);
    expect(getNextDirtyFields(initial, {}, next, base)).toEqual(initial);
    expect(getNextDirtyFields(initial, Object.create(next), next, base)).toEqual(initial);
    const patch = Object.defineProperty({ trafficVisibility: undefined }, 'routingAdmission', {
      value: undefined,
    });
    expect([...getNextDirtyFields(initial, patch, next, base)]).toEqual([
      'debug',
      'routingAdmission',
      'trafficVisibility',
    ]);
    expect([...getNextDirtyFields(initial, { routingAdmission: undefined }, next, base)]).toEqual([
      'debug',
      'routingAdmission',
    ]);
    expect([
      ...getNextDirtyFields(initial, { routingAdmission: base.routingAdmission }, base, next),
    ]).toEqual(['debug', 'routingAdmission']);
  });

  it('treats zero like its effective default while retaining invalid input for validation', () => {
    const raw = 'usage-statistics-memory-max-details: 0\nrouting: {cooldown: {status-code: 0}}\n';
    const base = readVisualDocument(raw);
    const patch = { usageStatisticsMemoryMaxDetails: '000', routingCooldownStatusCode: ' 0 ' };
    const next = { ...base, ...patch };
    const clean = getNextDirtyFields(new Set(Object.keys(patch)), patch, next, base);
    expect(clean.size).toBe(0);
    expect(writeVisualDocument(raw, next, base, clean)).toBe(raw);
    const invalid = {
      ...next,
      usageStatisticsMemoryMaxDetails: '',
      routingCooldownStatusCode: '-1',
    };
    expect([...getNextDirtyFields(clean, invalid, invalid, base)]).toEqual([
      'usageStatisticsMemoryMaxDetails',
      'routingCooldownStatusCode',
    ]);
    expect(getVisualConfigValidationErrors(invalid, base)).toMatchObject({
      usageStatisticsMemoryMaxDetails: 'integer_range_0_2147483647',
      routingCooldownStatusCode: 'http_status_range',
    });
  });

  it('compares resolved values across aliases and keeps unknown YAML out of the patch', () => {
    const legacy = `common: &common
  strategy: ff
  claude-code-session-affinity: true
  session-affinity-use-history: null
  sessionAffinityUseHistory: false
  priorityOverrides: [{priority: -1, maxRetryCredentials: null, perAuthRequestLimit: 0}]
routing: {<<: *common}
streaming: {trustUpstreamSse: true, streamFlushIntervalMS: 25}
images: {override-unsupported-params: true, overrideResponseFormatURL: false}
future-setting: unchanged
`;
    const canonical = `routing:
  strategy: fill-first
  session-affinity: true
  session-affinity-use-history: true
  priority-overrides: [{priority: -1, per-auth-request-limit: 0}]
streaming: {trust-upstream-sse: true, stream-flush-interval-ms: 25}
images: {override-transparent-background: true, override-input-fidelity: true}
`;
    const before = readVisualDocument(legacy);
    const after = readVisualDocument(canonical);
    const dirty = getNextDirtyFields(new Set(), after, after, before);
    expect([...dirty]).toEqual([]);
    expect(writeVisualDocument(legacy, after, before, dirty)).toBe(legacy);
    expect(getVisualConfigValidationErrors(after, before)).toStrictEqual(
      getVisualConfigValidationErrors(before)
    );
  });

  it('keeps section paths in writer order, ignoring unchanged native endpoints and regenerated row IDs', () => {
    const raw = `images:
  imageModels: [one]
  native: {edits: {enabled: true, models: [two]}}
auth-maintenance: {scan-interval-seconds: null}
streaming: {streamFlushIntervalMS: 10}
routing:
  priority-overrides:
    - {priority: 1, subscription-overrides: [{providers: [Codex], per-auth-request-limit: 1}]}
`;
    const base = readVisualDocument(raw);
    const next = readVisualDocument(raw);
    expect(getNextDirtyFields(new Set(), next, next, base).size).toBe(0);
    next.streaming.streamFlushIntervalMs = '0';
    next.images.imageModels = [];
    next.images.enableStreamFlush = false;
    next.authMaintenance.enable = true;
    next.routingPriorityOverrides[0].subscriptionOverrides = [];
    const dirty = getNextDirtyFields(new Set(), next, next, base);
    expect([...dirty]).toEqual([
      'authMaintenance.enable',
      'images.imageModels',
      'images.enableStreamFlush',
      'routingPriorityOverrides',
      'streaming.streamFlushIntervalMs',
    ]);
    const saved = writeVisualDocument(raw, next, base, dirty);
    const restored = readVisualDocument(saved);
    expect(restored.authMaintenance.scanIntervalSeconds).toBe('');
    expect(getNextDirtyFields(new Set(), restored, restored, next).size).toBe(0);
  });

  it('separates explicit false from inheritance and removes a local override without restoring the merged value', () => {
    const raw = `defaults: &defaults
  service-tier-policy: force-fast
  priority-overrides:
    - {priority: 3, session-affinity-capacity-spillover: false}
routing: {<<: *defaults}
`;
    const base = readVisualDocument(raw);
    const next = readVisualDocument(raw);
    next.routingPriorityOverrides[0].sessionAffinityCapacitySpillover = undefined;
    next.routingServiceTierPolicy = 'inherit';
    const dirty = getNextDirtyFields(new Set(), next, next, base);
    expect([...dirty]).toEqual(['routingServiceTierPolicy', 'routingPriorityOverrides']);
    const saved = writeVisualDocument(raw, next, base, dirty);
    expect(parse(saved).defaults['service-tier-policy']).toBe('force-fast');
    const restored = readVisualDocument(saved);
    expect(restored.routingServiceTierPolicy).toBe('inherit');
    expect(restored.routingPriorityOverrides[0].sessionAffinityCapacitySpillover).toBeUndefined();
    expect(getNextDirtyFields(new Set(), restored, restored, next).size).toBe(0);
  });
});
