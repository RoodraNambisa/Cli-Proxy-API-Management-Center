import { expect, test } from 'vitest';
import { compare, type CompareInput } from './compare';
import { defaults, invalidField, prefill, presets, startRequest } from '@/domain/requestCapture/settings';

const maxima = {
  max_duration_seconds: 900,
  max_retention_seconds: 1800,
  max_records: 100,
  max_memory_mib: 1024,
  max_record_kib: 0,
  max_in_flight: 0,
};

test('starts with only metadata, a shared GiB and no separate record or concurrency cap', () => {
  const form = defaults(maxima, prefill(''));
  expect(startRequest(form)).toEqual({
    mode: 'next',
    duration_seconds: 300,
    retention_seconds: 600,
    parts: [],
    stream_events: false,
    filters: {
      outcome: 'any',
      client_models: [],
      upstream_models: [],
      paths: [],
      credential_refs: [],
      key_refs: [],
    },
    limits: { records: 100, memory_mib: 1024, record_kib: 0, in_flight: 0 },
  });
  expect(invalidField({ ...form, in_flight: '34', record_kib: '16384' }, maxima)).toBeUndefined();
  expect(startRequest({ ...form, stream_events: true, parts: presets.compare }).stream_events).toBe(
    false
  );
  expect(startRequest({ ...form, stream_events: true, parts: presets.bodies }).stream_events).toBe(
    true
  );
});

test('bounds positive limits by the requested memory and the hard in-flight ceiling', () => {
  const form = defaults(maxima, prefill(''));
  for (const mib of [1, 7, 1024, 2048]) {
    const limits = { ...maxima, max_memory_mib: 2048 };
    const request = { ...form, memory_mib: String(mib) };
    for (const kib of [0, 1, mib * 1024]) {
      expect(invalidField({ ...request, record_kib: String(kib) }, limits)).toBeUndefined();
    }
    expect(invalidField({ ...request, record_kib: String(mib * 1024 + 1) }, limits)).toBe(
      'record_kib'
    );
  }
  expect(invalidField({ ...form, in_flight: '100000' }, maxima)).toBeUndefined();
  expect(invalidField({ ...form, in_flight: '100001' }, maxima)).toBe('in_flight');
});

test('bounds explicit per-record sizes by both the server cap and the capture budget', () => {
  for (const [cap, limit] of [
    [32, 32],
    [2048, 1024],
  ]) {
    const limits = { ...maxima, max_record_kib: cap };
    const form = { ...defaults(limits, prefill('')), memory_mib: '1' };
    expect(startRequest(form).limits.record_kib).toBe(0);
    expect(invalidField(form, limits)).toBeUndefined();
    expect(invalidField({ ...form, record_kib: String(limit) }, limits)).toBeUndefined();
    expect(invalidField({ ...form, record_kib: String(limit + 1) }, limits)).toBe('record_kib');
  }
});

test('applies lower server limits and validates whole numbers, exact IDs and paths', () => {
  const limits = {
    ...maxima,
    max_duration_seconds: 60,
    max_retention_seconds: 90,
    max_records: 8,
    max_memory_mib: 128,
    max_record_kib: 44,
    max_in_flight: 3,
  };
  const form = defaults(limits, prefill(''));
  expect(startRequest(form)).toMatchObject({
    duration_seconds: 60,
    retention_seconds: 90,
    limits: { records: 8, memory_mib: 128, in_flight: 0, record_kib: 0 },
  });
  for (const [field, value] of Object.entries({
    duration_seconds: '0',
    retention_seconds: '2.5',
    memory_mib: '129',
    records: '1e1',
    record_kib: '-1',
    in_flight: '4',
    credential_refs: 'not@an.index',
    paths: '/v1/path?query',
    key_refs: 'A'.repeat(32),
  })) {
    expect(invalidField({ ...form, [field]: value }, limits)).toBe(field);
  }
});

test('keeps request ID out of the creation body and only accepts explicit capture deep links', () => {
  const seed = prefill(
    '?tab=capture&model=demo%2Fv1&auth_index=0011&request_id=abc-123&key_refs=fake'
  );
  expect(seed).toEqual({ model: 'demo/v1', authIndex: '0011', requestId: 'abc-123' });
  const form = {
    ...defaults(maxima, seed),
    client_models: 'one, two,one',
    key_refs: 'a'.repeat(32),
  };
  expect(invalidField(form, maxima)).toBeUndefined();
  expect(startRequest(form).filters).toEqual({
    outcome: 'any',
    client_models: ['one', 'two'],
    upstream_models: [],
    credential_refs: ['0011'],
    paths: [],
    key_refs: ['a'.repeat(32)],
  });
  expect(prefill('?tab=logs&model=wrong')).toEqual(prefill(''));
  expect(prefill('?tab=capture&request_id=' + '0'.repeat(64))).toEqual(prefill(''));
  expect(
    prefill('?tab=capture&request_id=sk-placeholder&auth_index=user%40example.org&model=x%2Cy')
  ).toEqual(prefill(''));
});

function diff(left: string, right: string, extra?: Partial<CompareInput>) {
  return compare({ format: 'diff', headers: false, plain: false, left, right, ...extra });
}

test('tracks paths, ordered arrays, deletion and large numeric lexemes without rounding', () => {
  const left = '{"a.b":[9007199254740992,2],"drop":null}';
  const right = '{"a.b":[9007199254740993,1],"service_tier":"priority"}';
  expect(diff(left, right).changes).toEqual([
    { path: '$["a.b"][0]', before: '9007199254740992', after: '9007199254740993' },
    { path: '$["a.b"][1]', before: '2', after: '1' },
    { path: '$.drop', before: 'null' },
    { path: '$.service_tier', after: '"priority"' },
  ]);
  const formatted = compare({ format: 'json', left: right, headers: false, plain: false });
  expect(formatted.left).toContain('9007199254740993');
  expect(formatted.left).toContain('\n  "a.b": [');
  expect(diff('{"a": 1,"b": true}', '{"b":true,"a":1}').changes).toEqual([]);
});

test('treats masked values as incomparable and header keys as case insensitive', () => {
  const headers = { headers: true };
  expect(diff('X-Test: a\r\nx-test: b', '{"x-test":["a","b"]}', headers).changes).toEqual([]);
  expect(diff('X-Test: a\nX-Test: b', 'x-test: b', headers).changes).toEqual([
    { path: '$.x-test', before: '["a", "b"]', after: '["b"]' },
  ]);
  expect(diff('{"a":"[REDACTED]","b":"***"}', '{"a":"after"}').changes).toEqual([
    { path: '$.a', masked: true },
    { path: '$.b', masked: true },
  ]);
});

test('falls back for duplicate, partial or oversized structures and bounds diff output', () => {
  for (const sample of [
    '{"a":1,"\\u0061":2}',
    '{"x":',
    '[1,]',
    'true false',
    '01',
    'data: {}',
    '['.repeat(50) + ']'.repeat(50),
    JSON.stringify(Array(5000).fill(1)),
  ]) {
    expect(diff(sample, '{}')).toEqual({ fallback: true });
  }
  expect(diff('abc\ndef', 'abc\nxyz', { plain: true }).changes).toEqual([
    { path: '$[1]', before: 'def', after: 'xyz' },
  ]);
  expect(diff(JSON.stringify(Array(200).fill(0)), '[]').limited).toBe(true);
});
