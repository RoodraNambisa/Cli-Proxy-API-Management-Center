import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { parse } from 'yaml';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useConfigStore } from '@/stores/useConfigStore';
import type { VisualConfigValues } from '@/types/visualConfig';
import { readVisualDocument } from './read';
import { overlapsVisualEdits } from './snapshot';

const initial = useConfigStore.getState();
afterEach(() => useConfigStore.setState(initial));

function edit(source: string, supported: unknown = true) {
  useConfigStore.setState({ config: { raw: { 'request-capture-supported': supported } } });
  const { result } = renderHook(useVisualConfig);
  act(() => expect(result.current.loadVisualValuesFromYaml(source)).toEqual({ ok: true }));
  return {
    result,
    change: (patch: Partial<VisualConfigValues>) =>
      act(() => result.current.setVisualValues(patch)),
    save: (yaml = source) => result.current.applyVisualChangesToYaml(yaml, { strict: true }),
  };
}

it('keeps server defaults implicit and writes the first explicit false without starting a capture', () => {
  const original = 'debug: false # keep\n';
  const { result, change, save } = edit(original);
  expect(result.current.visualValues).toMatchObject({
    requestCaptureAllowed: true,
    requestCaptureMaxDurationSeconds: '900',
    requestCaptureMaxRetentionSeconds: '1800',
    requestCaptureMaxRecords: '100',
    requestCaptureMaxMemoryMiB: '1024',
    requestCaptureMaxRecordKiB: '0',
    requestCaptureMaxInFlight: '0',
  });
  change({ requestCaptureAllowed: false });
  expect(save()).toBe(original + 'remote-management:\n  request-capture:\n    allowed: false\n');
  change({ requestCaptureAllowed: true });
  expect(result.current.visualDirty).toBe(false);
  expect(save()).toBe(original);
});

it('preserves comments, explicit zeros, unknown fields, sibling settings and later documents', () => {
  const original = [
    'remote-management:',
    '  live-logs: { enabled: false, extra: true }',
    '  request-capture: # manual',
    '    allowed: false # keep',
    '    max-memory-mib: 0 # default',
    '    max-record-kib: 0 # shared',
    '    max-in-flight: 30 # concurrent',
    '    future: { option: 12 } # extension',
    '--- # inactive',
    'remote-management: { request-capture: { allowed: true } }',
    '',
  ].join('\r\n');
  const { change, save, result } = edit(original);
  expect(result.current.visualValues.requestCaptureMaxMemoryMiB).toBe('0');
  change({ requestCaptureMaxInFlight: '0', rmLiveLogs: true });
  expect(save()).toBe(
    original.replace('enabled: false', 'enabled: true').replace('30 # concurrent', '0 # concurrent')
  );
  const { baselineValues, visualDirtyFields } = result.current;
  expect(visualDirtyFields.sort()).toEqual(['requestCaptureMaxInFlight', 'rmLiveLogs']);
  expect(
    overlapsVisualEdits(original.replace('30 #', '22 #'), baselineValues, visualDirtyFields)
  ).toBe(true);
  const newer = original.replace('0 # default', '2 # default');
  expect(overlapsVisualEdits(newer, baselineValues, visualDirtyFields)).toBe(false);
  expect(save(newer)).toContain('2 # default');
  change({
    requestCaptureAllowed: true,
    requestCaptureMaxDurationSeconds: '0',
    requestCaptureMaxRetentionSeconds: '0',
    requestCaptureMaxRecords: '0',
  });
  expect(readVisualDocument(save())).toMatchObject({
    requestCaptureAllowed: true,
    requestCaptureMaxDurationSeconds: '0',
    requestCaptureMaxRetentionSeconds: '0',
    requestCaptureMaxRecords: '0',
  });
});

it('overrides an aliased policy locally without mutating its source', () => {
  const source =
    'preset: &policy { allowed: false, max-records: 7, other: 0 }\nremote-management:\n  request-capture: *policy # alias\n';
  const { change, save } = edit(source);
  change({ requestCaptureMaxRecords: '200' });
  const output = save();
  expect(output).toContain('# alias');
  expect(parse(output)).toEqual({
    preset: { allowed: false, 'max-records': 7, other: 0 },
    'remote-management': { 'request-capture': { allowed: false, 'max-records': 200, other: 0 } },
  });
});

it.each([
  ['requestCaptureMaxDurationSeconds', 86_400],
  ['requestCaptureMaxRetentionSeconds', 86_400],
  ['requestCaptureMaxRecords', 100_000],
  ['requestCaptureMaxMemoryMiB', 16_384],
  ['requestCaptureMaxRecordKiB', 1_048_576],
  ['requestCaptureMaxInFlight', 100_000],
] as const)(
  'checks %s at both bounds and rejects non-integer drafts even in strict writes',
  (field, max) => {
    const { result, change, save } = edit('port: 8000\n');
    for (const value of ['', '-1', '1.5', '1e2', '9007199254740992', String(max + 1)]) {
      change({ [field]: value });
      expect(result.current.visualValidationErrors[field]).toBeTruthy();
      expect(() => save()).toThrow();
    }
    for (const value of ['0', String(max)]) {
      change({ [field]: value });
      expect(result.current.visualValidationErrors[field]).toBeUndefined();
      expect(readVisualDocument(save())[field]).toBe(value);
    }
  }
);

it('checks single-record capacity against resolved memory, including an unchanged record limit', () => {
  const { result, change, save } = edit(
    'remote-management: { request-capture: { allowed: false, max-record-kib: 2049 } }\n'
  );
  change({ requestCaptureMaxMemoryMiB: '2' });
  expect(result.current.visualValidationErrors.requestCaptureMaxRecordKiB).toBe(
    'request_capture_range'
  );
  expect(() => save()).toThrow(/max-record-kib.*2048/);
  change({ requestCaptureMaxRecordKiB: '2048' });
  expect(() => save()).not.toThrow();
  change({ requestCaptureMaxMemoryMiB: '0', requestCaptureMaxRecordKiB: '1048577' });
  expect(() => save()).toThrow(/1048576/);
  change({ requestCaptureMaxMemoryMiB: '16384', requestCaptureMaxRecordKiB: '16777216' });
  expect(() => save()).not.toThrow();
});

it.each([false, 'true', 1, null])(
  'excludes hidden edits and validation after capability changes to %s',
  (flag) => {
    const source = 'remote-management: { request-capture: { allowed: false, max-records: -2 } }\n';
    const { result, change, save } = edit(source);
    change({ requestCaptureAllowed: true, requestCaptureMaxRecords: '-1' });
    act(() =>
      useConfigStore.setState({
        config: {
          raw: {
            'log-management-v2-supported': true,
            'request-capture-supported': flag,
            'remote-management': { 'request-capture-supported': true },
          },
        },
      })
    );
    expect(result.current.visualDirty).toBe(false);
    expect(result.current.visualValidationErrors.requestCaptureMaxRecords).toBeUndefined();
    change({ requestErrorLog: false });
    expect(save()).toBe(source + 'request-error-log: false\n');
  }
);

it('matches the request retention day cap and keeps zero available', () => {
  const { result, change, save } = edit('port: 8000\n');
  act(() => useConfigStore.setState({ config: { raw: { 'log-management-v2-supported': true } } }));
  change({ requestLogRetentionDays: '36501' });
  expect(result.current.visualValidationErrors.requestLogRetentionDays).toBe(
    'integer_range_0_36500'
  );
  expect(() => save()).toThrow();
  change({ requestLogRetentionDays: '36500' });
  expect(save()).toContain('days: 36500');
  change({ requestLogRetentionDays: '0' });
  expect(result.current.visualDirty).toBe(false);
});
