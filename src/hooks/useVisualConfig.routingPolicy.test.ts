import { act, renderHook } from '@testing-library/react';
import { parse } from 'yaml';
import { it, expect } from 'vitest';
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
