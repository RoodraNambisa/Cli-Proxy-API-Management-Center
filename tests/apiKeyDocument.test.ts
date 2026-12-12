import { act, renderHook } from '@testing-library/react';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { expect, test } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { readVisualDocument } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';
import { writeAccess } from '@/features/config/document/writeAccess';
import type { VisualConfigValues } from '@/types/visualConfig';

function edit(source: string, patch: Partial<VisualConfigValues>, latest = source) {
  const base = readVisualDocument(source);
  const values = { ...base, ...patch };
  return writeVisualDocument(
    latest,
    values,
    base,
    getNextDirtyFields(new Set(), patch, values, base)
  );
}

const source = `api-keys:
  - 'alpha' # first key
  - beta # second key
api-key-groups:
  - api-key: alpha
    name: "One" # first label
    providers: [ codex ] # keep
    future: 9007199254740993123
  # second group
  - api-key: beta
    name: Two
    rpm-limit: 0 # explicit
    queue: { enabled: false, extra: "" }
`;

test('a name edit touches only that scalar in the latest document', () => {
  const latest = source
    .replace('name: Two', "name: 'Remote'")
    .replace('[ codex ]', '[ codex, xai ]');
  expect(edit(source, { apiKeyNames: { alpha: '  Local  ', beta: 'Two' } }, latest)).toBe(
    latest.replace('"One"', '"Local"')
  );
});

test('a single replacement keeps entry comments, effective restrictions and the exact integer', () => {
  const latest = source.replace('"One"', '"Latest"');
  expect(edit(source, { apiKeysText: 'other\nbeta' }, latest)).toBe(
    latest.replace(/alpha/g, 'other')
  );
  expect(
    edit(source, { apiKeysText: 'other\nbeta', apiKeyNames: { other: 'New', beta: 'Two' } })
  ).toBe(source.replace(/alpha/g, 'other').replace('"One"', '"New"'));
});

test('reordering, removal and explicit labels match by key even if the group order differs', () => {
  const saved = edit(source, {
    apiKeysText: 'beta\nnew',
    apiKeyNames: { beta: 'Edited', new: 'Added' },
  });
  expect(saved).toContain('beta # second key');
  expect(saved).toContain('rpm-limit: 0 # explicit');
  expect(parse(saved)['api-key-groups']).toEqual([
    { 'api-key': 'beta', name: 'Edited', 'rpm-limit': 0, queue: { enabled: false, extra: '' } },
    { 'api-key': 'new', providers: [], name: 'Added' },
  ]);
  const reordered = edit(source, {
    apiKeysText: 'beta\nalpha',
    apiKeyNames: { beta: 'Two', alpha: 'Updated' },
  });
  expect(reordered).toContain("  - beta # second key\n  - 'alpha' # first key");
  expect(readVisualDocument(reordered).apiKeyNames).toEqual({ alpha: 'Updated', beta: 'Two' });
});

test('a batch list change cannot assign removed labels to unrelated new keys', () => {
  const saved = edit(source, { apiKeysText: 'new-a\nnew-b' });
  expect(readVisualDocument(saved).apiKeyNames).toEqual({});
});

test('clearing an inherited label keeps local comments and leaves other references intact', () => {
  const yaml = `defaults: &defaults { name: Old, future: 9007199254740993123 }
api-keys: [alpha, beta]
api-key-groups:
  - &first
    <<: *defaults
    api-key: alpha
    providers: [ codex ] # keep
  - <<: *first
    api-key: beta
copy: *first
`;
  const saved = edit(yaml, { apiKeysText: 'new\nbeta', apiKeyNames: { beta: 'Old' } });
  const result = parse(saved, { merge: true, intAsBigInt: true });
  expect(result['api-key-groups'][0]).toEqual({
    'api-key': 'new',
    providers: ['codex'],
    future: 9007199254740993123n,
  });
  expect(result['api-key-groups'][1].name).toBe('Old');
  expect(result.copy).toMatchObject({ 'api-key': 'alpha', name: 'Old' });
  expect(saved).toContain('providers: [ codex ] # keep');
});

test('editing an aliased sequence leaves its source intact and clearing shadows inherited lists', () => {
  const yaml = `base: &base
  api-keys: [alpha]
  api-key-groups: &groups [{ api-key: alpha, name: Old, future: 9007199254740993123 }]
<<: *base
api-key-groups: *groups
`;
  const saved = parse(edit(yaml, { apiKeyNames: { alpha: 'New' } }), {
    merge: true,
    intAsBigInt: true,
  });
  expect(saved['api-key-groups'][0]).toMatchObject({ name: 'New', future: 9007199254740993123n });
  expect(saved.base['api-key-groups'][0].name).toBe('Old');
  expect(readVisualDocument(edit(yaml, { apiKeysText: '', apiKeyNames: {} }))).toMatchObject({
    apiKeysText: '',
    apiKeyNames: {},
  });
});

test('legacy providers and key aliases are normalized only on a list edit', () => {
  const yaml = `auth:
  providers:
    config-api-key:
      api-key-entries: [{ Key: alpha }, { apiKey: beta }]
      api-keys: [obsolete]
      custom: 0 # retain
    other: {}
api-key-groups:
  - apiKey: alpha # keep
    name: Old
  - key: beta
    providers: []
  - api-key: beta
    name: Duplicate
`;
  const saved = edit(yaml, { apiKeysText: 'alpha\nbeta\nadded' });
  expect(parse(saved)).toEqual({
    auth: { providers: { 'config-api-key': { custom: 0 }, other: {} } },
    'api-keys': ['alpha', 'beta', 'added'],
    'api-key-groups': [
      { 'api-key': 'alpha', name: 'Old' },
      { 'api-key': 'beta', providers: [] },
    ],
  });
  expect(saved).toContain('api-key: alpha # keep');
  expect(saved).toContain('custom: 0 # retain');
});

test('a name edit reloads on a legacy key without migrating its sibling', () => {
  const yaml = `api-keys: [ alpha, beta ]
api-key-groups:
  - Key: alpha # edit
    custom: 0
  - key: beta # untouched
    name: Two
`;
  const saved = edit(yaml, { apiKeyNames: { alpha: 'New' } });
  expect(readVisualDocument(saved).apiKeyNames).toEqual({ alpha: 'New' });
  expect(saved).toBe(
    yaml.replace('Key: alpha', 'api-key: alpha').replace('custom: 0', 'custom: 0\n    name: New')
  );
});

test('an exact latest group wins over an inferred replacement with the same destination', () => {
  const latest = source + '  - api-key: other\n    name: Independent\n    providers: [xai]\n';
  const saved = edit(source, { apiKeysText: 'other\nbeta' }, latest);
  const groups = parse(saved)['api-key-groups'];
  expect(groups.filter((g: Record<string, string>) => g['api-key'] === 'other')).toEqual([
    { 'api-key': 'other', name: 'Independent', providers: ['xai'] },
  ]);
});

test('key anchors are resolved before a replacement; other references retain their value', () => {
  const yaml = `api-keys:
  - &primary alpha # original
api-key-groups:
  - api-key: *primary
    name: One
copy: *primary
`;
  const saved = parse(edit(yaml, { apiKeysText: 'other' }));
  expect(saved['api-key-groups']).toEqual([{ 'api-key': 'other', name: 'One' }]);
  expect(saved.copy).toBe('alpha');
});

test('removing a group preserves aliases of nested settings in the retained group', () => {
  const yaml = `api-keys: [alpha, beta]
api-key-groups:
  - api-key: alpha
    providers: &shared [codex]
  - api-key: beta
    providers: *shared
    name: Two # keep
`;
  const saved = edit(yaml, { apiKeysText: 'beta', apiKeyNames: { beta: 'Two' } });
  expect(parse(saved)['api-key-groups']).toEqual([
    { 'api-key': 'beta', providers: ['codex'], name: 'Two' },
  ]);
  expect(saved).toContain('name: Two # keep');
});

test('normalizes inherited legacy key fields and preserves unchanged scalar aliases', () => {
  const yaml = `fixture: &fixture beta
base: &base { apiKey: alpha, name: One, future: 9007199254740993123 }
api-keys:
  - alpha
  - *fixture # shared
api-key-groups:
  - <<: *base
    providers: [ codex ] # local
`;
  const saved = edit(yaml, { apiKeysText: 'new\nbeta', apiKeyNames: { new: 'Edited' } });
  const parsed = parse(saved, { merge: true, intAsBigInt: true });
  expect(parsed.base).toMatchObject({ apiKey: 'alpha', name: 'One' });
  expect(parsed['api-key-groups']).toEqual([
    { 'api-key': 'new', providers: ['codex'], name: 'Edited', future: 9007199254740993123n },
  ]);
  expect(saved).toContain('*fixture # shared');
  expect(saved).toContain('[ codex ] # local');
});

test('clearing a label already removed elsewhere keeps the latest empty list', () => {
  const latest = 'api-keys: [ alpha, beta ]\napi-key-groups: [] # deliberate\n';
  expect(edit(source, { apiKeyNames: { beta: 'Two' } }, latest)).toBe(latest);
});

test('editing a large list reuses the parsed sequence and unchanged sibling nodes', () => {
  const keys = Array.from({ length: 300 }, (_, i) => 'fixture-' + i);
  const currentYaml =
    'api-keys: [' +
    keys.join(', ') +
    ']\napi-key-groups:\n' +
    keys.map((key) => '  - api-key: ' + key + '\n    name: ' + key).join('\n');
  const doc = parseDocument(currentYaml, { intAsBigInt: true });
  const baselineValues = readVisualDocument(currentYaml);
  const values = {
    ...baselineValues,
    apiKeyNames: { ...baselineValues.apiKeyNames, [keys[299]]: 'Changed' },
  };
  const sequence = doc.get('api-key-groups', true);
  const sibling = doc.getIn(['api-key-groups', 150], true);
  writeAccess({ currentYaml, doc, values, baselineValues, dirtyFields: new Set(['apiKeyNames']) });
  expect(doc.get('api-key-groups', true)).toBe(sequence);
  expect(doc.getIn(['api-key-groups', 150], true)).toBe(sibling);
  expect(doc.getIn(['api-key-groups', 299, 'name'])).toBe('Changed');
});

test('keeps independent row replacements through several form edits and an addition', () => {
  const { result } = renderHook(() => useVisualConfig());
  act(() => result.current.loadVisualValuesFromYaml(source));
  for (const keys of ['rotated\nbeta', 'rotated\nnext', 'rotated\nnext\nnew', 'last\nnext\nnew']) {
    act(() => result.current.setVisualValues({ apiKeysText: keys }));
  }
  const output = result.current.applyVisualChangesToYaml(source, { strict: true });
  expect(readVisualDocument(output).apiKeyNames).toEqual({ last: 'One', next: 'Two' });
  expect(output).toContain('9007199254740993123');
  expect(output).toContain('rpm-limit: 0 # explicit');
  expect(output).toContain('providers: [ codex ] # keep');
});
test('a removal followed by an addition at the same index is not a replacement', () => {
  const { result } = renderHook(() => useVisualConfig());
  act(() => result.current.loadVisualValuesFromYaml(source));
  act(() => result.current.setVisualValues({ apiKeysText: 'alpha' }));
  act(() => result.current.setVisualValues({ apiKeysText: 'alpha\nnew' }));
  const output = result.current.applyVisualChangesToYaml(source, { strict: true });
  expect(readVisualDocument(output).apiKeyNames).toEqual({ alpha: 'One' });
  expect(output).not.toContain('rpm-limit');
});
