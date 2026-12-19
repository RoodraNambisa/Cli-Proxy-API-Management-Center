import { act, renderHook } from '@testing-library/react';
import { parse } from 'yaml';
import { afterEach, it, expect } from 'vitest';
import { overlapsVisualEdits } from '@/features/config/document/snapshot';
import { useConfigStore } from '@/stores/useConfigStore';
import { useVisualConfig } from './useVisualConfig';

it('round trips explicit scopes, inherited values and model overrides', () => {
  const source =
    'model-level-cooling:\n  codex: false\n  test: true # extension\nrouting: {strategy: fill-first}\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => result.current.loadVisualValuesFromYaml(source));
  expect(result.current.visualValues.cooldownScopes).toEqual({ codex: false, test: true });
  act(() =>
    result.current.setVisualValues({
      routingRebind: 'quota',
      routingNeverModels: 'Model-A,Model-B\nModel-A',
      cooldownPersist: true,
      cooldownSeconds: '-1',
      cooldownScopes: { test: true, claude: false },
    })
  );
  const saved = result.current.applyVisualChangesToYaml(source);
  expect(saved).toContain('# extension');
  expect(parse(saved)).toMatchObject({
    'model-level-cooling': { test: true, claude: false },
    'save-cooldown-status': true,
    'transient-error-cooldown-seconds': -1,
    routing: {
      strategy: 'fill-first',
      'session-affinity-rebind-on': 'quota',
      'session-affinity-rebind-on-models': ['Model-A', 'Model-B'],
    },
  });
  expect(parse(saved)['model-level-cooling'].codex).toBeUndefined();
  act(() => result.current.setVisualValues({ cooldownSeconds: '-2' }));
  expect(result.current.visualValidationErrors.cooldownSeconds).toBeTruthy();
});

it('keeps old YAML free of new fields', () => {
  const { result } = renderHook(() => useVisualConfig());
  act(() => result.current.loadVisualValuesFromYaml('debug: false'));
  act(() => result.current.setVisualValues({ debug: true }));
  expect(result.current.applyVisualChangesToYaml('debug: false')).not.toMatch(
    /model-level-cooling|save-cooldown-status|transient-error-cooldown|session-affinity-rebind/
  );
});

const originalConfig = useConfigStore.getState().config;
afterEach(() => {
  useConfigStore.setState({ config: originalConfig });
});

function editCooldown(source: string) {
  useConfigStore.setState({ config: { raw: { 'media-settings-supported': true } } });
  const { result } = renderHook(() => useVisualConfig());
  const load = (yaml: string) =>
    act(() => {
      result.current.loadVisualValuesFromYaml(yaml);
    });
  load(source);
  const change = (routingCooldownStatusCode: string) =>
    act(() => result.current.setVisualValues({ routingCooldownStatusCode }));
  const save = () => result.current.applyVisualChangesToYaml(source, { strict: true });
  return { result, change, load, save };
}

it.each(['', '  cooldown: {status-code: 0}\n', '  cooldown: {status-code: null}\n'])(
  'keeps a missing or zero override blank, while 429 is an explicit override (%s)',
  (entry) => {
    const source = '# preserve\nrouting:\n  strategy: fill-first\n' + entry;
    const { result, change, save, load } = editCooldown(source);
    expect(result.current.visualParseError).toBeNull();
    expect(result.current.visualValues.routingCooldownStatusCode).toBe('');
    for (const code of ['400', '599', '503', '429']) {
      change(code);
      expect(result.current.visualDirtyFields).toEqual(['routingCooldownStatusCode']);
      expect(result.current.visualValidationErrors.routingCooldownStatusCode).toBeUndefined();
      expect(parse(save())).toEqual({
        routing: { strategy: 'fill-first', cooldown: { 'status-code': Number(code) } },
      });
    }
    for (const code of ['0', '']) {
      change(code);
      expect(result.current.visualDirty).toBe(false);
      expect(save()).toBe(source);
    }
    change('429');
    load(save());
    expect(result.current.visualValues.routingCooldownStatusCode).toBe('429');
    expect(result.current.visualDirty).toBe(false);
  }
);

it.each([
  'defaults: &c {status-code: 503, future: 9007199254740993}\nrouting: {cooldown: *c}\n',
  'defaults: &c {status-code: 503, future: 9007199254740993}\nrouting: {cooldown: {<<: *c}}\n',
  'defaults: &c {status-code: 429, future: 9007199254740993}\nrouting: {cooldown: {<<: *c, status-code: 503}}\n',
  'defaults: &r {cooldown: {status-code: 503, future: 9007199254740993}}\nrouting: *r\n',
  'defaults: &r {cooldown: {status-code: 503, future: 9007199254740993}}\nrouting: {<<: *r}\n',
  'defaults: &root {routing: {cooldown: {status-code: 503, future: 9007199254740993}}}\n<<: *root\n',
  'routing: {cooldown: &c {status-code: 503, future: 9007199254740993}}\ncopy: *c\n',
  'routing: {cooldown: {status-code: &s 503, future: 9007199254740993}}\ncopy: *s\n',
  'status: &s 503\nrouting: {cooldown: {status-code: *s, future: 9007199254740993}}\n',
  'first: &first {status-code: 503}\nsecond: &second {status-code: 429, future: 9007199254740993}\nrouting: {cooldown: {<<: [*first, *second]}}\n',
  'defaults: &root {routing: {cooldown: {status-code: 400, hidden: true}}}\n<<: *root\nrouting: {cooldown: {status-code: 503, future: 9007199254740993}}\n',
])('edits and clears status without mutating shared YAML or other fields (%s)', (source) => {
  const { result, change, save, load } = editCooldown(source);
  const decode = (yaml: string) => parse(yaml, { merge: true, intAsBigInt: true });
  expect(result.current.visualValues.routingCooldownStatusCode).toBe('503');
  const initial = decode(source);
  for (const code of ['429', '', '0']) {
    change(code);
    const saved = save();
    const next = decode(saved);
    expect(next.routing.cooldown.future).toBe(9007199254740993n);
    expect(next.routing.cooldown['status-code'] ?? 0n).toBe(BigInt(code));
    expect(next.defaults).toEqual(initial.defaults);
    expect(next.copy).toEqual(initial.copy);
    load(saved);
    expect(result.current.visualParseError).toBeNull();
    expect(result.current.visualValues.routingCooldownStatusCode).toBe(code === '0' ? '' : code);
    expect(result.current.visualDirty).toBe(false);
    load(source);
  }
});

it('preserves other cooldown settings, annotations, error rules, and source documents', () => {
  const source = [
    'routing:',
    '  cooldown:',
    '    status-code: 503 # client',
    '    future: 0100 # keep',
    'no-cooldown-status-codes: [ 429, 503 ]',
    'error-response-rewrites:',
    '  - status-code: 429',
    '    response-status-code: 429',
    '  - status-code: 503',
    '    response-status-code: 503',
    '---',
    'routing: {cooldown: {status-code: 502}}',
    '',
  ].join('\n');
  const { change, save } = editCooldown(source);
  change('429');
  expect(save()).toBe(source.replace('503 # client', '429 # client'));
  change('');
  expect(save()).toBe(source.replace('    status-code: 503 # client\n', ''));
  const only = editCooldown('routing: {cooldown: {status-code: 429}}\n');
  only.change('');
  expect(parse(only.save())).toEqual({});
});

it('uses the server integer syntax for raw YAML but decimal input in the form', () => {
  for (const code of ['0765', '5_01', '0x1f5', '501']) {
    const { result } = editCooldown('routing: {cooldown: {status-code: ' + code + '}}\n');
    expect(result.current.visualValues.routingCooldownStatusCode).toBe('501');
  }
});

it('rejects malformed overrides in YAML and in the form without losing the draft', () => {
  const { result, load, change, save } = editCooldown('{}\n');
  for (const code of ['-1', '399', '600', '429.0', '429.5', '4e2', '"429"', 'false']) {
    load('routing: {cooldown: {status-code: ' + code + '}}\n');
    expect(result.current.visualParseError).toContain('routing.cooldown.status-code');
    load('{}\n');
    change(code);
    expect(result.current.visualValidationErrors.routingCooldownStatusCode).toBe(
      'http_status_range'
    );
    expect(result.current.visualDirty).toBe(true);
    expect(save).toThrow('routing.cooldown.status-code');
  }
  load('routing: {cooldown: [503]}\n');
  expect(result.current.visualParseError).toContain('routing.cooldown');
});

it('keeps a quoted merge-like extension in an aliased cooldown map', () => {
  const source = 'defaults: &c {status-code: 503, "<<": opaque}\nrouting: {cooldown: *c}\n';
  const { change, save } = editCooldown(source);
  change('');
  expect(parse(save()).routing.cooldown).toEqual({ '<<': 'opaque' });
});

it.each([
  'key: &k status-code\nrouting:\n  cooldown:\n    *k : 503\n    future: keep\n',
  'key: &k cooldown\nrouting:\n  *k : {status-code: 503, future: keep}\n',
  'key: &k routing\n*k : {cooldown: {status-code: 503, future: keep}}\n',
])('edits an aliased key without creating duplicate keys (%s)', (source) => {
  const { result, change, save, load } = editCooldown(source);
  expect(result.current.visualValues.routingCooldownStatusCode).toBe('503');
  change('429');
  const next = save();
  load(next);
  expect(result.current.visualParseError).toBeNull();
  expect(result.current.visualValues.routingCooldownStatusCode).toBe('429');
  expect(parse(next).routing.cooldown.future).toBe('keep');
});

it('detects an independent server override but rebases changes to neighboring settings', () => {
  const source = 'routing: {cooldown: {status-code: 0, duration: 5}}\n';
  const { result, change } = editCooldown(source);
  change('429');
  const { baselineValues, visualDirtyFields, applyVisualChangesToYaml } = result.current;
  const sibling = source.replace('duration: 5', 'duration: 12');
  expect(overlapsVisualEdits(sibling, baselineValues, visualDirtyFields)).toBe(false);
  expect(parse(applyVisualChangesToYaml(sibling, { strict: true }))).toEqual({
    routing: { cooldown: { 'status-code': 429, duration: 12 } },
  });
  for (const remote of [429, 503]) {
    const updated = source.replace('status-code: 0', 'status-code: ' + remote);
    expect(overlapsVisualEdits(updated, baselineValues, visualDirtyFields)).toBe(true);
  }
});
