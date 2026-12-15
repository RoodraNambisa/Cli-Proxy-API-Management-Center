import { expect, test } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { defaultStorage, legacyStorage } from '@/features/config/observabilityDefaults';
import { readVisualDocument } from '@/features/config/document/read';
import { writeAccess } from '@/features/config/document/writeAccess';
import { writeObservability } from '@/features/config/document/writeObservability';
import { writeStreaming } from '@/features/config/document/writeStreaming';
import type { VisualConfigValues } from '@/types/visualConfig';

function edit(
  currentYaml: string,
  change: (base: VisualConfigValues) => Partial<VisualConfigValues>,
  defaults = defaultStorage
) {
  const doc = parseDocument(currentYaml, { intAsBigInt: true });
  const baselineValues = readVisualDocument(currentYaml, defaults);
  const patch = change(baselineValues);
  const values = { ...baselineValues, ...patch };
  const dirtyFields = getNextDirtyFields(new Set(), patch, values, baselineValues);
  expect(dirtyFields.size).toBeGreaterThan(0);
  const context = { doc, currentYaml, values, baselineValues, dirtyFields };
  writeAccess(context);
  writeObservability(context);
  writeStreaming(context);
  return doc.toString();
}

test('a priority tier change leaves access, logging and streaming nodes untouched', () => {
  const yaml = `host: ""
port: 0
tls: {}
remote-management:
  allow-remote: false
  panel-repo: old # leave this alias alone
  custom: true
api-keys:
  - fixture # annotation
logsRetentionDays: 0
usageStatisticsPersistenceEnabled: false
pprof:
  addr: ""
streaming:
  streamFlushIntervalMS: 0
  other: 9007199254740993
routing:
  priority-overrides:
    - priority: 5
      service-tier-policy: force-standard
`;
  expect(
    edit(yaml, (base) => ({
      routingPriorityOverrides: base.routingPriorityOverrides.map((rule) => ({
        ...rule,
        serviceTierPolicy: 'force-fast',
      })),
    }))
  ).toBe(yaml);
});

test('a single access or profiler edit never adds sibling settings', () => {
  expect(parse(edit('{}', () => ({ rmAllowRemote: true })))).toEqual({
    'remote-management': { 'allow-remote': true },
  });
  expect(parse(edit('{}', () => ({ rmAuthFilesPagination: true })))).toEqual({
    'remote-management': { 'auth-files-pagination': { enabled: true } },
  });
  expect(parse(edit('{}', () => ({ tlsCert: 'fixture.pem' })))).toEqual({
    tls: { cert: 'fixture.pem' },
  });
  expect(parse(edit('{}', () => ({ pprofAddr: '127.0.0.1:8316' })))).toEqual({
    pprof: { addr: '127.0.0.1:8316' },
  });
});

test('remote aliases change only with their field, retaining custom live log options', () => {
  const yaml = `remote-management:
  panel-repo: old
  accessPath: original
  # live options
  liveLogs:
    enabled: true # toggle
    future: 42 # custom
  diagnostics:
    detailLevel: full # detail
    extra: 0 # future
`;
  const result = edit(yaml, () => ({ rmLiveLogs: false }));
  expect(result).toContain('future: 42 # custom');
  expect(result).toContain('# live options\n  live-logs:');
  expect(result).toContain('enabled: false # toggle');
  expect(parse(result)['remote-management']).toEqual({
    'panel-repo': 'old',
    accessPath: 'original',
    'live-logs': { enabled: false, future: 42 },
    diagnostics: { detailLevel: 'full', extra: 0 },
  });
  const changed = edit(yaml, () => ({
    rmPanelRepo: 'new',
    rmAccessPath: '',
    rmDiagnosticsDetailLevel: 'safe',
  }));
  expect(readVisualDocument(changed)).toMatchObject({
    rmPanelRepo: 'new',
    rmAccessPath: '',
    rmDiagnosticsDetailLevel: 'safe',
  });
  expect(changed).not.toContain('panel-repo:');
  expect(changed).toContain('detail-level: safe # detail');
  expect(changed).toContain('extra: 0 # future');
});

test('storage alias migration preserves unedited scalar nodes and clearing removes the old value', () => {
  const yaml =
    'logsRetentionDays: 3\n# disabled\nusageStatisticsPersistenceEnabled: false # intentional\nlogsMaxTotalSizeMb: 0\n';
  expect(edit(yaml, () => ({ debug: true }))).toBe(yaml + 'debug: true\n');
  expect(edit(yaml, () => ({ logsRetentionDays: '' }))).toBe(
    '# disabled\nusageStatisticsPersistenceEnabled: false # intentional\nlogsMaxTotalSizeMb: 0\n'
  );
  expect(edit(yaml, () => ({ logsRetentionDays: '' }), legacyStorage)).toBe(
    '# disabled\nusage-statistics-persistence-enabled: false # intentional\nlogs-max-total-size-mb: 0\n'
  );
});

test('nonstream keepalive does not create streaming defaults and clearing the last setting removes the map', () => {
  expect(
    parse(
      edit('{}', ({ streaming }) => ({
        streaming: { ...streaming, nonstreamKeepaliveInterval: '0' },
      }))
    )
  ).toEqual({ 'nonstream-keepalive-interval': 0 });
  expect(
    parse(
      edit('streaming: {streamFlushIntervalMS: 5}\n', ({ streaming }) => ({
        streaming: { ...streaming, streamFlushIntervalMs: '' },
      }))
    )
  ).toEqual({});
});

test('streaming changes retain explicit false, zero and untouched legacy keys', () => {
  const yaml =
    'streaming:\n  enableStreamFlush: true\n  streamFlushIntervalMS: 15\n  streamFlushMinBytes: 0\n  trustUpstreamSse: false\n';
  const result = edit(yaml, ({ streaming }) => ({
    streaming: { ...streaming, enableStreamFlush: false, bootstrapRetries: '0' },
  }));
  expect(parse(result)).toEqual({
    streaming: {
      'enable-stream-flush': false,
      'bootstrap-retries': 0,
      streamFlushIntervalMS: 15,
      streamFlushMinBytes: 0,
      trustUpstreamSse: false,
    },
  });
});
