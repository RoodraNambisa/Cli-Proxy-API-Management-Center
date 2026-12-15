import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { parse } from 'yaml';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useConfigStore } from '@/stores/useConfigStore';
import type { VisualConfigValues } from '@/types/visualConfig';
import { defaultStorage, storageDefaultsFor } from '../observabilityDefaults';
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
    'request-log-retention': { 'max-total-size-mb': 1024, days: 3 },
    'logs-max-total-size-mb': 2048,
    'logs-retention-days': 7,
    'usage-statistics-persistence-enabled': false,
    'usage-statistics-detail-retention-days': 30,
    'usage-statistics-max-storage-megabytes': 512,
  },
};

it('applies only the advertised fallbacks and keeps untouched defaults out of YAML', () => {
  const source = 'port: 8321 # keep\n';
  const raw = { ...capped, 'request-error-log': true, 'usage-statistics-persistence-enabled': true };
  expect(storageDefaultsFor(raw)).toEqual(defaultStorage);
  useConfigStore.setState({ config: { raw } });
  const { result } = renderHook(useVisualConfig);
  act(() => { result.current.loadVisualValuesFromYaml(source); });
  const { baselineValues, storageDefaults } = result.current;
  expect(baselineValues).toMatchObject({
    requestLog: false, requestErrorLog: false,
    requestLogRetentionMaxTotalSizeMb: '1024', requestLogRetentionDays: '3',
    logsMaxTotalSizeMb: '2048', logsRetentionDays: '7',
    usageStatisticsPersistenceEnabled: false,
    usageStatisticsMaxStorageMegabytes: '512', usageStatisticsDetailRetentionDays: '30',
  });
  expect(result.current.applyVisualChangesToYaml(source)).toBe(source);
  act(() => result.current.setVisualValues({requestErrorLog:true,requestLogRetentionDays:'0',logsMaxTotalSizeMb:'0',usageStatisticsPersistenceEnabled:true,usageStatisticsMaxStorageMegabytes:'0'}));
  const change = result.current.applyVisualChangesToYaml(source);
  expect(parse(change)).toEqual({port:8321,'request-error-log':true,'request-log-retention':{days:0},'logs-max-total-size-mb':0,'usage-statistics-persistence-enabled':true,'usage-statistics-max-storage-megabytes':0});
  expect(readVisualDocument(change, storageDefaults)).toMatchObject({requestErrorLog:true,requestLogRetentionMaxTotalSizeMb:'1024',requestLogRetentionDays:'0',logsMaxTotalSizeMb:'0',usageStatisticsPersistenceEnabled:true,usageStatisticsMaxStorageMegabytes:'0'});
  expect(overlapsVisualEdits(source + 'debug: true\n', baselineValues, result.current.visualDirtyFields, storageDefaults)).toBe(false);
  expect(overlapsVisualEdits(change, baselineValues, result.current.visualDirtyFields, storageDefaults)).toBe(true);
});

it('requires unbounded logging consent only when all four effective caps are zero', () => {
  const all = 'request-log: true\n';
  const unlimited = all + 'logs-max-total-size-mb: 0\nlogs-retention-days: 0\nrequest-log-retention: { days: 0, max-total-size-mb: 0 }\n';
  expect(needsRequestLogConfirmation('', all, true, defaultStorage)).toBe(false);
  expect(needsRequestLogConfirmation('', all, true, storageDefaultsFor({}))).toBe(true);
  expect(needsRequestLogConfirmation(all, unlimited, true, defaultStorage)).toBe(true);
  expect(needsRequestLogConfirmation(all, unlimited.replace('days: 0, ', ''), true, defaultStorage)).toBe(false);
  expect(needsRequestLogConfirmation(all, unlimited.replace('logs-retention-days: 0\n',''), true, defaultStorage)).toBe(false);
});
