import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { readVisualDocument } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';
import type { VisualConfigValues } from '@/types/visualConfig';

const update = (
  yaml: string,
  patch: (initial: VisualConfigValues) => Partial<VisualConfigValues>
) => {
  const before = readVisualDocument(yaml);
  const changed = patch(before);
  return writeVisualDocument(
    yaml,
    { ...before, ...changed },
    before,
    new Set(Object.keys(changed))
  );
};

test('only the selected priority changes, retaining annotated nested settings and comments', () => {
  const yaml = `# Server
remote-management:
  disable-auto-update-panel: true
  diagnostics:
    detail-level: safe
routing:
  # explicit priorities
  priority-overrides:
    - priority: 5
      service-tier-policy: force-fast # urgent
      strategy: rr
      queue:
        enabled: false # queue off
        custom: 9007199254740993
      per-auth-concurrency: 0
      subscription-overrides:
        - providers: [ codex ] # scope
          plan-types: [ ChatGPTProPlan ]
          per-auth-request-limit: 2
    - priority: 3
      service-tier-policy: force-standard
      future-option: 'keep'
  fill-first-range: 1
`;
  const saved = update(yaml, (v) => ({
    routingPriorityOverrides: v.routingPriorityOverrides.map((r) =>
      r.priority === '5' ? { ...r, serviceTierPolicy: 'force-standard' } : r
    ),
  }));
  expect(saved).toBe(yaml.replace('force-fast', 'force-standard'));
});

test('does not materialize unrelated fields for admission, visibility and tier edits', () => {
  const a = update('', (v) => ({ routingAdmission: { ...v.routingAdmission!, concurrency: 4 } }));
  expect(parse(a)).toEqual({ routing: { 'per-auth-concurrency': 4 } });
  const b = update(a, (v) => ({
    routingAdmission: { ...v.routingAdmission!, maxQueuedRequests: 700 },
  }));
  expect(parse(b)).toEqual({
    routing: { 'per-auth-concurrency': 4 },
    admission: { 'max-queued-requests': 700 },
  });
  const c = update(b, (v) => ({
    routingAdmission: {
      ...v.routingAdmission!,
      queue: { ...v.routingAdmission!.queue, enabled: true },
    },
    trafficVisibility: { ...v.trafficVisibility!, apiKeyTraffic: false },
    routingServiceTierPolicy: 'force-standard',
  }));
  expect(parse(c)).toEqual({
    routing: {
      'per-auth-concurrency': 4,
      queue: { enabled: true },
      'service-tier-policy': 'force-standard',
    },
    admission: { 'max-queued-requests': 700 },
    'management-ui': { 'api-key-traffic': false },
  });
  const d = update(c, () => ({ routingServiceTierPolicy: 'inherit' }));
  expect(parse(d).routing).toEqual({ 'per-auth-concurrency': 4, queue: { enabled: true } });
});

test('preserves source templates when changing only a merged override', () => {
  const yaml = `template: &base
  strategy: random
  service-tier-policy: force-fast
  future-config: 0
routing:
  <<: *base
  per-auth-request-limit: 18
`;
  const output = update(yaml, () => ({ routingServiceTierPolicy: 'inherit' }));
  expect(parse(output, { merge: true })).toEqual({
    template: { strategy: 'random', 'service-tier-policy': 'force-fast', 'future-config': 0 },
    routing: { strategy: 'random', 'future-config': 0, 'per-auth-request-limit': 18 },
  });
});

test('updates nested queue while preserving exact unknown integer and optional fields', () => {
  const yaml = `routing:
  priority-overrides:
    - priority: -5
      queue:
        enabled: true
        custom: 9007199254740993 # future
`;
  const output = update(yaml, (v) => ({
    routingPriorityOverrides: v.routingPriorityOverrides.map((r) => ({
      ...r,
      queue: { ...r.queue!, 'max-waiting': 5 },
    })),
  }));
  expect(output).toContain('9007199254740993 # future');
  expect(parse(output).routing['priority-overrides'][0].queue).toMatchObject({
    enabled: true,
    'max-waiting': 5,
  });
  expect(output).not.toContain('wait-timeout-seconds');
});

test('preserves the original document byte for byte on a clean form', () => {
  const source = 'routing: {strategy: rr} # shorthand\n';
  expect(update(source, () => ({}))).toBe(source);
});
