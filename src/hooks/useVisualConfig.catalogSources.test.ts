import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { useVisualConfig } from './useVisualConfig';
it('edits catalog sources independently and retains neighboring config', () => {
  const src = 'models:\n  # retain source\n  catalog: /tmp/initial.json\n  future: true\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(src);
  });
  expect(result.current.visualValues.modelCatalogSource).toBe('/tmp/initial.json');
  act(() =>
    result.current.setVisualValues({ codexCatalogSource: 'https://example.org/models.json', devinCatalogSource: '/tmp/devin.json' })
  );
  const updated = result.current.applyVisualChangesToYaml(src);
  expect(updated).toContain('# retain source');
  expect(parse(updated).models).toEqual({
    catalog: '/tmp/initial.json',
    'codex-catalog': 'https://example.org/models.json',
    'devin-catalog': '/tmp/devin.json',
    future: true,
  });
});

it('adds Devin to root-merged models without losing the two older catalogs', () => {
  const src = `defaults: &base
  models:
    catalog: /tmp/base.json
    codex-catalog: /tmp/cli.json
<<: *base
`;
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(src);
  });
  act(() => result.current.setVisualValues({ devinCatalogSource: '/tmp/devin.json' }));
  const saved = parse(result.current.applyVisualChangesToYaml(src), { merge: true });
  expect(saved.models).toEqual({
    catalog: '/tmp/base.json',
    'codex-catalog': '/tmp/cli.json',
    'devin-catalog': '/tmp/devin.json',
  });
  expect(saved.defaults.models).not.toHaveProperty('devin-catalog');
});

const sources = {
  catalog: '/tmp/models.json',
  'codex-catalog': '/tmp/codex.json',
  'devin-catalog': '/tmp/devin.json',
  extension: { enabled: true },
};
const defaults = `sources: &sources
  catalog: /tmp/models.json
  codex-catalog: /tmp/codex.json
  devin-catalog: /tmp/devin.json
  extension: { enabled: true }
`;

it.each([
  ['modelCatalogSource', 'catalog'],
  ['codexCatalogSource', 'codex-catalog'],
  ['devinCatalogSource', 'devin-catalog'],
] as const)('keeps the other root-merged sources when editing %s', (field, key) => {
  const src = defaults + 'profile: &profile {models: *sources}\n<<: *profile\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(src);
  });
  expect(result.current.visualValues[field]).toBe(sources[key]);
  act(() => result.current.setVisualValues({ [field]: ' /tmp/new.json ' }));
  const updated = result.current.applyVisualChangesToYaml(src);
  const saved = parse(updated, { merge: true });
  expect(saved.models).toEqual({ ...sources, [key]: '/tmp/new.json' });
  expect(saved.profile.models).toEqual(sources);
  expect(saved.sources).toEqual(sources);
  act(() => {
    result.current.loadVisualValuesFromYaml(updated);
  });
  expect(result.current.visualValues[field]).toBe('/tmp/new.json');
});

it.each(['models: *sources', 'models: {<<: *sources}'])(
  'can clear an inherited source without changing its anchor in %s',
  (mapping) => {
    const src = defaults + mapping + '\n';
    const { result } = renderHook(() => useVisualConfig());
    act(() => {
      result.current.loadVisualValuesFromYaml(src);
    });
    act(() => result.current.setVisualValues({ devinCatalogSource: '' }));
    const saved = parse(result.current.applyVisualChangesToYaml(src), { merge: true });
    expect(saved.models).toEqual({ ...sources, 'devin-catalog': '' });
    expect(saved.sources).toEqual(sources);
  }
);

it('does not change other consumers of an anchored models map', () => {
  const src = defaults.replace('sources: &sources', 'models: &sources') + 'copy: *sources\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(src);
  });
  act(() => result.current.setVisualValues({ devinCatalogSource: '/tmp/new.json' }));
  const saved = parse(result.current.applyVisualChangesToYaml(src), { merge: true });
  expect(saved.models['devin-catalog']).toBe('/tmp/new.json');
  expect(saved.copy).toEqual(sources);
});
