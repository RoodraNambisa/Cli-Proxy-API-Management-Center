import { describe, expect, it } from 'vitest';
import { defaultStorage, legacyStorage } from '@/domain/config/observabilityDefaults';
import { getNextDirtyFields } from './dirty';
import { readVisualDocument, readVisualDraft } from './read';
import { createInitialVisualConfigState, visualConfigReducer } from './state';
import { writeVisualDocument } from './write';

describe('visual document compatibility', () => {
  it('retains explicit zero and false when defaults arrive after an edit', () => {
    const draft = readVisualDraft(`request-error-log: false
request-log-retention: {days: 0}
logsMaxTotalSizeMb: 73
usageStatisticsPersistenceEnabled: false
usage-statistics-max-storage-megabytes: 0
`);
    expect(draft.storage).toStrictEqual({
      explicit: {
        requestErrorLog: false,
        requestLogRetentionDays: '0',
        usageStatisticsMaxStorageMegabytes: '0',
      },
      legacy: { logsMaxTotalSizeMb: '73', usageStatisticsPersistenceEnabled: false },
    });
    const loaded = visualConfigReducer(createInitialVisualConfigState(legacyStorage), {
      type: 'load_success',
      ...draft,
    });
    expect(loaded.visualValues.logsMaxTotalSizeMb).toBe('73');
    const edited = visualConfigReducer(loaded, {
      type: 'set_values',
      values: { logsMaxTotalSizeMb: '99' },
    });
    const refreshed = visualConfigReducer(edited, {
      type: 'storage_defaults',
      defaults: { ...defaultStorage, requestErrorLog: true, requestLogRetentionDays: 2 },
    });
    expect(refreshed.baselineValues.logsMaxTotalSizeMb).toBe(
      String(defaultStorage.logsMaxTotalSizeMb)
    );
    expect(refreshed.visualValues).toMatchObject({
      logsMaxTotalSizeMb: '99',
      requestErrorLog: false,
      requestLogRetentionDays: '0',
      usageStatisticsMaxStorageMegabytes: '0',
    });
    expect(refreshed.dirtyFields).toEqual(new Set(['logsMaxTotalSizeMb']));
  });

  it('keeps aliases, precise numbers and unrelated legacy fields through dirty-only writes', () => {
    const yaml = `limit: &limit 9007199254740993123
max-request-body-bytes: *limit
error-response-rewrites:
  - response-body: {limit: *limit}
routing:
  claude-code-session-affinity: true
  session-affinity-use-history: null
  sessionAffinityUseHistory: false
  priority-overrides: [{priority: 3, strategy: rr}]
images:
  override-unsupported-params: true
  overrideResponseFormatURL: false
  chatgptWeb: {reasoningMode: " HIGH "}
streaming:
  streamFlushIntervalMS: 25
  trustUpstreamSse: true
  future: 7 # kept
`;
    const initial = readVisualDocument(yaml);
    expect(initial).toMatchObject({
      legacySessionAffinity: true,
      routingSessionAffinity: true,
      routingSessionAffinityUseHistory: true,
      images: { overrideResponseFormatUrl: false, overrideInputFidelity: true },
      chatgptWebImageReasoningMode: 'high',
      network: { body: '9007199254740993123' },
      streaming: { streamFlushIntervalMs: '25', trustUpstreamSSE: true },
    });
    expect(initial.errorResponseRewrites[0].responseBody).toContain('9007199254740993123');
    const next = readVisualDocument(yaml);
    expect(getNextDirtyFields(new Set(), next, next, initial).size).toBe(0);
    next.streaming.streamFlushIntervalMs = '30';
    const dirty = getNextDirtyFields(new Set(), next, next, initial);
    expect(dirty).toEqual(new Set(['streaming.streamFlushIntervalMs']));
    const saved = writeVisualDocument(yaml, next, initial, dirty);
    expect(saved).toContain('future: 7 # kept');
    expect(saved).toContain('claude-code-session-affinity: true');
    expect(saved).not.toContain('streamFlushIntervalMS');
    const reread = readVisualDocument(saved);
    expect(reread.streaming.streamFlushIntervalMs).toBe('30');
    expect(getNextDirtyFields(new Set(), reread, reread, next).size).toBe(0);
  });

  it('rejects invalid policies in the same order across sections', () => {
    const routes = 'routing: {session-affinity-lcp: 1}\n';
    const images = 'images: {chatgpt-web: {reasoning-mode: null}}\n';
    expect(() => readVisualDraft('codex: {live-enabled: 0}\n' + images + routes)).toThrow(
      'codex.live-enabled must be a boolean'
    );
    expect(() => readVisualDraft(images + routes)).toThrow(
      'images.chatgpt-web.reasoning-mode must be a string'
    );
    expect(() => readVisualDraft(routes)).toThrow('routing.session-affinity-lcp must be a boolean');
  });
});
