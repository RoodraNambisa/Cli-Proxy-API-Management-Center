import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { parse } from 'yaml';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useConfigStore } from '@/stores/useConfigStore';
import type { VisualConfigValues } from '@/types/visualConfig';
import { defaultStorage, storageDefaultsFor } from '@/domain/config/observabilityDefaults';
import { readVisualDocument } from './read';
import { overlapsVisualEdits } from './snapshot';
import { needsRequestLogConfirmation } from './requestLogConfirmation';

const previous = useConfigStore.getState();
afterEach(() => useConfigStore.setState(previous));

function mount(source: string, flag: unknown = true) {
  useConfigStore.setState({ config: { raw: { 'log-management-v2-supported': flag } } });
  const { result } = renderHook(useVisualConfig);
  act(() => {
    expect(result.current.loadVisualValuesFromYaml(source)).toEqual({ ok: true });
  });
  return {
    result,
    change: (patch: Partial<VisualConfigValues>) =>
      act(() => result.current.setVisualValues(patch)),
    save: (yaml = source) => result.current.applyVisualChangesToYaml(yaml, { strict: true }),
  };
}

it('keeps defaults implicit and explicitly writes false when disabling the error fallback', () => {
  const source = 'debug: false # keep\n';
  const { result, change, save } = mount(source);
  expect(result.current.visualValues).toMatchObject({
    requestLog: false,
    requestErrorLog: true,
    errorLogsMaxFiles: '10',
    requestLogRetentionMaxTotalSizeMb: '0',
    requestLogRetentionDays: '0',
  });
  change({ requestLog: false, requestErrorLog: false });
  expect(save()).toBe(source + 'request-error-log: false\n');
  change({ requestLog: true });
  expect(parse(save())).toEqual({ debug: false, 'request-log': true, 'request-error-log': false });
  change({ requestLog: false, requestErrorLog: true });
  expect(result.current.visualDirty).toBe(false);
  expect(save()).toBe(source);
});

it('edits only the selected leaves and preserves comments, explicit limits, maintenance and later documents', () => {
  const main = `# history
request-log: false # all
request-error-log: false # preference
error-logs-max-files: 10 # count
request-log-retention:
  max-total-size-mb: 500 # size
  days: 5 # days
  future: { x: keep } # custom
auth-maintenance:
  enable: true # automatic
  delete-status-codes: [ 401, 403 ] # delete
  disable-quota-exceeded: false
remote-management:
  diagnostics: { detail-level: safe, future: true }
  live-logs: { enabled: false, custom: 2 }
`;
  const tail = '--- # inactive\r\nrequest-log: false\r\n';
  const { result, change, save } = mount(main + tail);
  change({ requestLog: true, errorLogsMaxFiles: '0', requestLogRetentionDays: '0' });
  const output = save();
  expect(output).toBe(
    main
      .replace('false # all', 'true # all')
      .replace('10 # count', '0 # count')
      .replace('5 # days', '0 # days') + tail
  );
  expect(readVisualDocument(output)).toMatchObject({
    requestLog: true,
    requestErrorLog: false,
    errorLogsMaxFiles: '0',
    requestLogRetentionMaxTotalSizeMb: '500',
    requestLogRetentionDays: '0',
  });
  const { baselineValues, visualDirtyFields } = result.current;
  const newer = main.replace('500 # size', '600 # size');
  expect(overlapsVisualEdits(newer, baselineValues, visualDirtyFields)).toBe(false);
  expect(save(newer)).toContain('600 # size');
  expect(
    overlapsVisualEdits(main.replace('5 # days', '4 # days'), baselineValues, visualDirtyFields)
  ).toBe(true);
});

it('keeps inherited keys, aliases and unknown options independent when editing scalar and map settings', () => {
  const source = `defaults: &limits
  days: 9
  extension: retained
request-log-retention: *limits # policy
error-logs-max-files: &count 6 # files
other: *count
`;
  const { change, save } = mount(source);
  change({ requestLogRetentionMaxTotalSizeMb: '8', errorLogsMaxFiles: '0' });
  expect(parse(save())).toEqual({
    defaults: { days: 9, extension: 'retained' },
    'request-log-retention': { days: 9, extension: 'retained', 'max-total-size-mb': 8 },
    'error-logs-max-files': 0,
    other: 6,
  });
  expect(save()).toContain('0 # files');
  expect(save()).toContain('# policy');
});

it('ignores hidden v2 validation and edits when the capability is revoked', () => {
  const source =
    'request-error-log: false # future\nrequest-log-retention: { days: -2, extra: true }\n';
  const { result, change, save } = mount(source);
  change({
    requestErrorLog: true,
    requestLogRetentionDays: '-1',
    requestLogRetentionMaxTotalSizeMb: '2',
  });
  expect(result.current.visualValidationErrors.requestLogRetentionDays).toBe(
    'non_negative_integer'
  );
  act(() =>
    useConfigStore.setState({ config: { raw: { 'log-management-v2-supported': 'true' } } })
  );
  expect(result.current.visualDirty).toBe(false);
  expect(result.current.visualValidationErrors.requestLogRetentionDays).toBeUndefined();
  change({ requestLog: true, errorLogsMaxFiles: '0' });
  expect(save()).toBe(source + 'request-log: true\nerror-logs-max-files: 0\n');
});

it.each([
  'errorLogsMaxFiles',
  'requestLogRetentionDays',
  'requestLogRetentionMaxTotalSizeMb',
] as const)('validates %s before serializing a draft', (field) => {
  const { result, change, save } = mount('port: 8000\n');
  for (const invalid of ['', '1.2', '-1', '1e2', '9007199254740992']) {
    change({ [field]: invalid });
    expect(result.current.visualValidationErrors[field]).toBe('non_negative_integer');
    expect(() => save()).toThrow();
  }
  change({ [field]: '0' });
  expect(result.current.visualValidationErrors[field]).toBeUndefined();
  expect(() => save()).not.toThrow();
});

it('asks for confirmation only when unlimited full logging is being introduced or reactivated', () => {
  const all = 'request-log: true\n';
  const errorCount = 'error-logs-max-files: 10\n';
  const requestLimit = 'request-log-retention: { days: 1 }\n';
  const shared = 'logs-max-total-size-mb: 100\n';
  expect(needsRequestLogConfirmation('', all + errorCount, true)).toBe(true);
  expect(needsRequestLogConfirmation('', all + requestLimit, false)).toBe(true);
  expect(needsRequestLogConfirmation('', all + requestLimit, true)).toBe(false);
  expect(needsRequestLogConfirmation('', all + shared, false)).toBe(false);
  expect(needsRequestLogConfirmation(all + shared, all, true)).toBe(true);
  expect(needsRequestLogConfirmation(all, all + 'debug: true', true)).toBe(false);
  expect(needsRequestLogConfirmation(all + 'commercial-mode: true', all, true)).toBe(true);
  expect(needsRequestLogConfirmation('', '# request-log: true\nport: 1\n---\n' + all, true)).toBe(
    false
  );
  expect(
    needsRequestLogConfirmation('', 'base: &defaults { request-log: true }\n<<: *defaults', true)
  ).toBe(true);
  expect(needsRequestLogConfirmation('', 'key: &key request-log\n*key : true\n', true)).toBe(true);
  expect(needsRequestLogConfirmation('', '!!binary cmVxdWVzdC1sb2c=: true\n', true)).toBe(true);
});

it.each(['logsRetentionDays: 7', 'logsMaxTotalSizeMb: 128'])(
  'requires confirmation without migrating the ignored history key %s',
  (legacy) => {
    const source = legacy + ' # leave inactive\nrequest-log: false\n';
    const { change, save } = mount(source);
    change({ requestLog: true });
    const next = save();
    expect(next).toBe(source.replace('request-log: false', 'request-log: true'));
    for (const supported of [true, false]) {
      expect(needsRequestLogConfirmation(source, next, supported)).toBe(true);
      expect(
        needsRequestLogConfirmation('request-log: true\nlogs-retention-days: 7\n', next, supported)
      ).toBe(true);
    }
  }
);

it('counts effective directory limits, including inherited keys and explicit zero overrides', () => {
  const inherited = 'base: &base { logs-retention-days: 7 }\n<<: *base\nrequest-log: true\n';
  expect(needsRequestLogConfirmation('', inherited, false)).toBe(false);
  const override = inherited + 'logs-retention-days: 0\nlogsMaxTotalSizeMb: 128\n';
  expect(needsRequestLogConfirmation(inherited, override, true)).toBe(true);
  expect(needsRequestLogConfirmation('', override + 'logs-max-total-size-mb: 128\n', false)).toBe(
    false
  );
});

it.each([
  ['010', '8'],
  ['1_024', '1024'],
])('reads a legacy error file count of %s without blocking unrelated saves', (raw, count) => {
  const source = 'error-logs-max-files: ' + raw + ' # keep\n';
  const { result, change, save } = mount(source, false);
  expect(result.current.visualValues.errorLogsMaxFiles).toBe(count);
  expect(result.current.visualValidationErrors.errorLogsMaxFiles).toBeUndefined();
  change({ debug: true });
  expect(save()).toBe(source + 'debug: true\n');
});

it('uses the server integer values for retention, capture and unlimited confirmation', () => {
  const source = [
    'memory: &memory 1_024',
    'remote-management: { request-capture: { max-memory-mib: *memory, max-records: 010 } }',
    'request-log-retention: { max-total-size-mb: *memory, days: 010 }',
    'request-log: true',
    '',
  ].join('\n');
  expect(readVisualDocument(source)).toMatchObject({
    requestCaptureMaxMemoryMiB: '1024',
    requestCaptureMaxRecords: '8',
    requestLogRetentionMaxTotalSizeMb: '1024',
    requestLogRetentionDays: '8',
  });
  const daily = 'request-log: true\nrequest-log-retention: { max-total-size-mb: 1_024 }\n';
  expect(needsRequestLogConfirmation('', daily, true)).toBe(false);
  expect(needsRequestLogConfirmation('', daily, false)).toBe(true);
  expect(needsRequestLogConfirmation('', daily + 'logs-max-total-size-mb: 1_024\n', false)).toBe(
    false
  );
});

it.each(['FULL', '" FuLL "', 'full'])(
  'reads diagnostic level %s as full and leaves its spelling alone on unrelated edits',
  (level) => {
    const source = 'remote-management: { diagnostics: { detail-level: ' + level + ' } }\n';
    const { result, change, save } = mount(source);
    expect(result.current.visualValues.rmDiagnosticsDetailLevel).toBe('full');
    change({ debug: true });
    expect(save()).toBe(source + 'debug: true\n');
    change({ rmDiagnosticsDetailLevel: 'safe' });
    expect(readVisualDocument(save()).rmDiagnosticsDetailLevel).toBe('safe');
  }
);

const capped = {
  'log-management-v2-supported': true,
  'observability-defaults': {
    'request-log': false,
    'request-error-log': false,
    'request-log-retention': { 'max-total-size-mb': 1024, days: 0 },
    'logs-max-total-size-mb': 2048,
    'logs-retention-days': 0,
    'usage-statistics-persistence-enabled': false,
    'usage-statistics-detail-retention-days': 0,
    'usage-statistics-max-storage-megabytes': 512,
  },
};

const customDays = {
  ...capped,
  'observability-defaults': {
    ...capped['observability-defaults'],
    'request-log-retention': { 'max-total-size-mb': 1024, days: 3 },
    'logs-retention-days': 7,
    'usage-statistics-detail-retention-days': 30,
  },
};

it('keeps day limits implicit until edited, independently of size limits', () => {
  const source = 'port: 8321 # keep\n';
  const raw = { ...capped, 'request-error-log': true, 'usage-statistics-persistence-enabled': true };
  expect(storageDefaultsFor(raw)).toEqual(defaultStorage);
  useConfigStore.setState({ config: { raw } });
  const { result } = renderHook(useVisualConfig);
  act(() => {
    result.current.loadVisualValuesFromYaml(source);
  });
  const { baselineValues, storageDefaults } = result.current;
  expect(baselineValues).toMatchObject({
    requestLog: false,
    requestErrorLog: false,
    requestLogRetentionMaxTotalSizeMb: '1024',
    requestLogRetentionDays: '0',
    logsMaxTotalSizeMb: '2048',
    logsRetentionDays: '0',
    usageStatisticsPersistenceEnabled: false,
    usageStatisticsMaxStorageMegabytes: '512',
    usageStatisticsDetailRetentionDays: '0',
  });
  expect(result.current.applyVisualChangesToYaml(source)).toBe(source);
  const edits = {
    requestErrorLog: true,
    requestLogRetentionDays: '3',
    logsMaxTotalSizeMb: '0',
    logsRetentionDays: '7',
    usageStatisticsPersistenceEnabled: true,
    usageStatisticsMaxStorageMegabytes: '0',
    usageStatisticsDetailRetentionDays: '30',
  };
  act(() => result.current.setVisualValues(edits));
  const change = result.current.applyVisualChangesToYaml(source);
  expect(parse(change)).toEqual({
    port: 8321,
    'request-error-log': true,
    'request-log-retention': { days: 3 },
    'logs-max-total-size-mb': 0,
    'logs-retention-days': 7,
    'usage-statistics-persistence-enabled': true,
    'usage-statistics-max-storage-megabytes': 0,
    'usage-statistics-detail-retention-days': 30,
  });
  expect(readVisualDocument(change, storageDefaults)).toMatchObject({
    ...edits,
    requestLogRetentionMaxTotalSizeMb: '1024',
  });
  const { visualDirtyFields } = result.current;
  expect(
    overlapsVisualEdits(source + 'debug: true\n', baselineValues, visualDirtyFields, storageDefaults)
  ).toBe(false);
  expect(overlapsVisualEdits(change, baselineValues, visualDirtyFields, storageDefaults)).toBe(true);
});

it('requires consent when both size limits are removed and no day limit applies', () => {
  const all = 'request-log: true\n';
  const noSizes =
    all + 'logs-max-total-size-mb: 0\nrequest-log-retention: { max-total-size-mb: 0 }\n';
  expect(needsRequestLogConfirmation('', all, true, defaultStorage)).toBe(false);
  expect(needsRequestLogConfirmation('', all, true, storageDefaultsFor({}))).toBe(true);
  expect(needsRequestLogConfirmation(all, noSizes, true, defaultStorage)).toBe(true);

  const custom = storageDefaultsFor(customDays);
  const noRequestDays = noSizes.replace('{ ', '{ days: 0, ');
  const noDirectoryDays = noSizes + 'logs-retention-days: 0\n';
  const unlimited = noRequestDays + 'logs-retention-days: 0\n';
  expect(needsRequestLogConfirmation(all, noRequestDays, true, custom)).toBe(false);
  expect(needsRequestLogConfirmation(all, noDirectoryDays, true, custom)).toBe(false);
  expect(needsRequestLogConfirmation(all, unlimited, true, custom)).toBe(true);
});

it('rebases only omitted fields when /config arrives and keeps the loader stable', () => {
  const source = [
    'logs-max-total-size-mb: 0',
    'request-log-retention: { days: 0 }',
    'usage-statistics-persistence-enabled: true',
    'usage-statistics-detail-retention-days: null',
    '',
  ].join('\n');
  useConfigStore.setState({ config: null });
  const { result } = renderHook(useVisualConfig);
  const load = result.current.loadVisualValuesFromYaml;
  act(() => {
    expect(load(source).ok).toBe(true);
    result.current.setVisualValues({ logsRetentionDays: '42', debug: true });
  });
  act(() => useConfigStore.setState({ config: { raw: customDays } }));
  expect(result.current.loadVisualValuesFromYaml).toBe(load);
  expect(result.current.baselineValues).toMatchObject({
    requestErrorLog: false,
    requestLogRetentionDays: '0',
    requestLogRetentionMaxTotalSizeMb: '1024',
    logsMaxTotalSizeMb: '0',
    logsRetentionDays: '7',
    usageStatisticsPersistenceEnabled: true,
    usageStatisticsDetailRetentionDays: '30',
    usageStatisticsMaxStorageMegabytes: '512',
  });
  expect(result.current.visualValues).toEqual({
    ...result.current.baselineValues,
    debug: true,
    logsRetentionDays: '42',
  });
  expect([...result.current.visualDirtyFields].sort()).toEqual(['debug', 'logsRetentionDays']);
  expect(parse(result.current.applyVisualChangesToYaml(source))).toEqual({
    ...parse(source),
    debug: true,
    'logs-retention-days': 42,
  });
  act(() => result.current.setVisualValues({ logsRetentionDays: '7', debug: false }));
  expect(result.current.visualDirty).toBe(false);
  expect(result.current.applyVisualChangesToYaml(source)).toBe(source);
});

it('clears matching edits and keeps the last policy during cache invalidation', () => {
  const source = 'port: 8317\n';
  useConfigStore.setState({ config: null });
  const { result } = renderHook(useVisualConfig);
  const load = result.current.loadVisualValuesFromYaml;
  act(() => {
    load(source);
    result.current.setVisualValues({ logsMaxTotalSizeMb: '2048' });
  });
  act(() => useConfigStore.setState({ config: { raw: customDays } }));
  expect(result.current.visualValues.logsRetentionDays).toBe('7');
  expect(result.current.visualDirty).toBe(false);
  act(() =>
    result.current.setVisualValues({ logsRetentionDays: '0', requestLogRetentionDays: '0' })
  );
  act(() => useConfigStore.setState({ config: null }));
  expect(result.current.storageDefaults).toEqual(storageDefaultsFor(customDays));
  expect(result.current.baselineValues.logsRetentionDays).toBe('7');
  expect(result.current.visualDirtyFields).toEqual([
    'logsRetentionDays',
    'requestLogRetentionDays',
  ]);
  expect(parse(result.current.applyVisualChangesToYaml(source))).toEqual({
    port: 8317,
    'logs-retention-days': 0,
    'request-log-retention': { days: 0 },
  });
  act(() => {
    load('logs-retention-days: 0\n');
  });
  expect(result.current.visualValues).toMatchObject({
    logsRetentionDays: '0',
    requestLogRetentionDays: '3',
  });
  act(() => useConfigStore.setState({ config: { raw: {} } }));
  expect(result.current.visualValues.requestLogRetentionDays).toBe('0');
  expect(result.current.visualDirty).toBe(false);
});

it('returns only inherited days to zero when the server removes its day limits', () => {
  const source = 'request-log-retention: { days: 3 }\n';
  useConfigStore.setState({ config: { raw: customDays } });
  const { result } = renderHook(useVisualConfig);
  act(() => {
    result.current.loadVisualValuesFromYaml(source);
    result.current.setVisualValues({ logsRetentionDays: '42' });
  });
  act(() => useConfigStore.setState({ config: { raw: capped } }));
  expect(result.current.baselineValues).toMatchObject({
    requestLogRetentionDays: '3',
    logsRetentionDays: '0',
    usageStatisticsDetailRetentionDays: '0',
  });
  expect(result.current.visualValues.logsRetentionDays).toBe('42');
  expect(result.current.visualValues.usageStatisticsDetailRetentionDays).toBe('0');
  expect(result.current.visualDirtyFields).toEqual(['logsRetentionDays']);
  expect(result.current.applyVisualChangesToYaml(source)).toBe(source + 'logs-retention-days: 42\n');
});

const history = [
  'logsRetentionDays: 91 # history',
  'logsMaxTotalSizeMb: 600',
  'usageStatisticsPersistenceEnabled: true # inactive',
  'usageStatisticsPersistIntervalSeconds: 60',
  'usageStatisticsDetailRetentionDays: 90',
  'usageStatisticsMaxStorageMegabytes: 5000',
  '',
].join('\n');

it('ignores inactive camelCase keys on advertised servers, even with legacy-sized limits', () => {
  const { result, change, save } = mount(history);
  const raw = {
    'log-management-v2-supported': true,
    'observability-defaults': { 'usage-statistics-persistence-enabled': false },
  };
  act(() => useConfigStore.setState({ config: { raw } }));
  expect(result.current.visualValues).toMatchObject({
    logsRetentionDays: '0',
    logsMaxTotalSizeMb: '0',
    usageStatisticsPersistenceEnabled: false,
    usageStatisticsPersistIntervalSeconds: '',
    usageStatisticsDetailRetentionDays: '0',
    usageStatisticsMaxStorageMegabytes: '0',
  });
  expect(result.current.visualDirty).toBe(false);
  change({ logsRetentionDays: '8' });
  expect(save()).toBe(history.replace('logsRetentionDays: 91', 'logs-retention-days: 8'));
  expect(
    overlapsVisualEdits(
      history.replace('91', '92'),
      result.current.baselineValues,
      result.current.visualDirtyFields,
      result.current.storageDefaults
    )
  ).toBe(false);
  expect(readVisualDocument(history + 'logs-retention-days: 0\n', defaultStorage)).toMatchObject({
    logsRetentionDays: '0',
    logsMaxTotalSizeMb: '2048',
    usageStatisticsPersistenceEnabled: false,
  });
});

it('keeps the legacy history migration when no defaults are advertised', () => {
  const { result, change, save } = mount(history);
  expect(result.current.visualValues).toMatchObject({
    logsRetentionDays: '91',
    usageStatisticsPersistenceEnabled: true,
    usageStatisticsPersistIntervalSeconds: '60',
  });
  change({ logsRetentionDays: '8' });
  expect(parse(save())).toEqual({
    'logs-retention-days': 8,
    'logs-max-total-size-mb': 600,
    'usage-statistics-persistence-enabled': true,
    'usage-statistics-persist-interval-seconds': 60,
    'usage-statistics-detail-retention-days': 90,
    'usage-statistics-max-storage-megabytes': 5000,
  });
});

it.each([
  ['logs-retention-days', 'logsRetentionDays', '7'],
  ['logs-max-total-size-mb', 'logsMaxTotalSizeMb', '2048'],
  ['days', 'requestLogRetentionDays', '3'],
  ['max-total-size-mb', 'requestLogRetentionMaxTotalSizeMb', '1024'],
] as const)('inherits a null %s before removing the last cap', (key, field, expected) => {
  const unlimited = [
    'request-log: true',
    'logs-retention-days: 0',
    'logs-max-total-size-mb: 0',
    'request-log-retention:',
    '  days: 0',
    '  max-total-size-mb: 0',
    '',
  ].join('\n');
  const source = unlimited.replace(new RegExp('^( *)' + key + ': 0', 'm'), '$1' + key + ': null');
  const defaults = storageDefaultsFor(customDays);
  expect(readVisualDocument(source, defaults)[field]).toBe(expected);
  expect(needsRequestLogConfirmation('', source, true, defaults)).toBe(false);
  expect(needsRequestLogConfirmation(source, unlimited, true, defaults)).toBe(true);
});

it('uses the advertised key behavior even if every default equals the legacy value', () => {
  const { result, change, save } = mount(history);
  change({ logsMaxTotalSizeMb: '1024' });
  const raw = { 'log-management-v2-supported': true, 'observability-defaults': {} };
  act(() => useConfigStore.setState({ config: { raw } }));
  expect(result.current.baselineValues.logsMaxTotalSizeMb).toBe('0');
  expect(result.current.visualValues.logsMaxTotalSizeMb).toBe('1024');
  expect(result.current.visualDirtyFields).toEqual(['logsMaxTotalSizeMb']);
  expect(save()).toBe(history.replace('logsMaxTotalSizeMb: 600', 'logs-max-total-size-mb: 1024'));
});
