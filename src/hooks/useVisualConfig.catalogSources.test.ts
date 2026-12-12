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
