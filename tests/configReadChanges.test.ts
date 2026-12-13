import { expect, it, vi } from 'vitest';
import { Document, parseDocument } from 'yaml';
import { readVisualDocument } from '@/features/config/document/read';
import { readCodexLiveMediaYaml } from '@/utils/codexLiveMedia';
import { readMergedYamlField, readOAuthErrorRulesYaml } from '@/utils/requestScopedErrorsYaml';

it('keeps ordinary numbers, field order and literal merge-like keys outside merged sections', () => {
  const values = readVisualDocument(`port: 8317
no-cooldown-status-codes: [429, 503]
usage-statistics-persistence-enabled: 1
opaque: {"<<": ignored}
routing: {priority-overrides: [{priority: 3}, {priority: 0}, {priority: -2}]}
payload:
  override:
    - params: {z: 0, a: 1.25, x: [3, false], "<<": "literal"}
oauth-request-scoped-errors:
  codex: [{status: 429, action: stop, extra: -0}]
`);
  expect(values).toMatchObject({
    port: '8317',
    noCooldownStatusCodes: '429, 503',
    usageStatisticsPersistenceEnabled: true,
    oauthRequestScopedErrors: { codex: [{ status: 429, action: 'stop' }] },
  });
  expect(values.oauthRequestScopedErrors.codex[0].extra).toBe(-0);
  expect(values.routingPriorityOverrides.map((row) => row.priority)).toEqual(['3', '0', '-2']);
  expect(values.payloadOverrideRules[0].params).toMatchObject([
    { path: 'z', valueType: 'number', value: '0' },
    { path: 'a', valueType: 'number', value: '1.25' },
    { path: 'x', valueType: 'json', value: '[\n  3,\n  false\n]' },
    { path: '<<', valueType: 'string', value: 'literal' },
  ]);
});

it('resolves root and nested merges selectively, keeping first-source and explicit field priority', () => {
  const values = readVisualDocument(`routes: &routes {strategy: fill-first, session-affinity: true}
extra: &extra {strategy: random, per-auth-concurrency: 7}
first: &first
  port: 9999
  models: {catalog: first}
  routing: {<<: [*routes, *extra], session-affinity: false}
  response-compression: {enabled: true, min-bytes: 0}
second: &second {models: {catalog: second}}
<<: [*first, *second]
oauthRequestScopedErrors: {codex: [{status: 429}]}
oauth-request-scoped-errors: null
`);
  expect(values).toMatchObject({
    port: '9999',
    modelCatalogSource: 'first',
    routingStrategy: 'fill-first',
    routingSessionAffinity: false,
    routingAdmission: { concurrency: 7 },
    network: { compression: true, responseMin: '0' },
    oauthRequestScopedErrors: {},
  });
});

it('preserves exact integers through aliases while ordinary readers get numbers', () => {
  const values = readVisualDocument(`large: &large 9007199254740993123
max-request-body-bytes: *large
error-response-rewrites:
  - response-body: {last: *large, id: -9007199254740993, decimal: 1.25, hex: 0x20000000000001}
response-model-rewrite:
  rules: [{auth-priorities: [*large, 0]}]
payload: {default: [{params: {limit: 0x10}}]}
`);
  expect(values.network.body).toBe('9007199254740993123');
  expect(values.responseModelRewrite.rules[0].authPriorities).toEqual(['9007199254740993123', '0']);
  expect(values.errorResponseRewrites[0].responseBody).toBe(`{
  "last": 9007199254740993123,
  "id": -9007199254740993,
  "decimal": 1.25,
  "hex": 9007199254740993
}`);
  expect(values.payloadDefaultRules[0].params[0]).toMatchObject({
    valueType: 'number',
    value: '16',
  });
  expect(() => JSON.stringify(values)).not.toThrow();
});

it('matches live media integer checks and visual field mapping', () => {
  const source = `media: &media
  maxSessions: 4
  ice-servers: [{urls: ["stun:one.invalid", "stun:two.invalid"]}]
base: &base {liveMediaRelay: *media, websocket-compression: false}
codex: {<<: *base}
`;
  expect(readVisualDocument(source).codexLiveMediaRelay).toEqual(readCodexLiveMediaYaml(source));
  expect(readVisualDocument(source).network.sockets).toBe('disabled');
  for (const invalid of ['4.0', '"4"', '9007199254740993']) {
    expect(() =>
      readVisualDocument(source.replace('maxSessions: 4', 'maxSessions: ' + invalid))
    ).toThrow('max-sessions');
  }
});

it('reads the current writer document without changing its schema, aliases or integer types', () => {
  const doc = parseDocument(
    `base: &base {status: 400, future: 9007199254740993}
oauthRequestScopedErrors:
  codex: [{<<: *base, action: stop}]
`,
    { intAsBigInt: true }
  );
  const before = doc.toString();
  const schema = doc.schema;
  const initial = readOAuthErrorRulesYaml(doc);
  expect(initial).toEqual({ codex: [{ status: 400n, future: 9007199254740993n, action: 'stop' }] });
  expect(doc.schema).toBe(schema);
  expect(doc.toString()).toBe(before);
  doc.setIn(['base', 'status'], 503n);
  expect(readOAuthErrorRulesYaml(doc)).toMatchObject({ codex: [{ status: 503n }] });
  expect(initial).toMatchObject({ codex: [{ status: 400n }] });
  doc.set('oauth-request-scoped-errors', doc.createNode(null));
  expect(readOAuthErrorRulesYaml(doc)).toBeNull();
  doc.delete('oauth-request-scoped-errors');
  expect(readOAuthErrorRulesYaml(doc)).toMatchObject({ codex: [{ status: 503n }] });
});

it('rejects duplicate keys, unresolved aliases and recursive root merges', () => {
  expect(() => readVisualDocument('port: 1\nport: 2')).toThrow();
  expect(() => readVisualDocument('data: {1: a, "1": b}')).toThrow(/DUPLICATE_KEY/);
  expect(() => readVisualDocument('models: *missing')).toThrow();
  const doc = parseDocument('loop: &loop {<<: *loop}\n<<: *loop\n');
  expect(() => readMergedYamlField(doc, ['missing'])).toThrow('Recursive configuration YAML merge');
});

it('matches the server for literal merge keys and different physical numeric keys', () => {
  for (const prefix of ['port: 8317\n', 'port: 8317\n---\n']) {
    expect(
      readVisualDocument(prefix + 'data: {1: a, 1.0: b}\nopaque: {"<<": ignored}')
    ).toMatchObject({
      port: '8317',
    });
    expect(() => readVisualDocument(prefix + 'opaque: {<<: ignored}')).toThrow(/INVALID_MERGE/);
    expect(() => readVisualDocument(prefix + 'data: {1: a, "1": b}')).toThrow(/DUPLICATE_KEY/);
  }
});

it('avoids full document clones for present and missing fields', () => {
  const clone = vi.spyOn(Document.prototype, 'clone');
  readVisualDocument('base: &base {strategy: fill-first}\nrouting: {<<: *base}\n');
  expect(clone).not.toHaveBeenCalled();
});
