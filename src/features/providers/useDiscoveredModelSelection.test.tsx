import { act, renderHook } from '@testing-library/react';
import { expect, test } from 'vitest';
import { useDiscoveredModelSelection } from './useDiscoveredModelSelection';

test('search does not deselect hidden models, a refreshed catalog removes stale selections', () => {
  const { result, unmount } = renderHook(useDiscoveredModelSelection);
  act(() =>
    result.current.setModels([
      { name: 'a', alias: 'First' },
      { name: 'b', description: 'Second' },
    ])
  );
  act(() => result.current.handleSelectVisible());
  act(() => result.current.setSearch('SECOND'));
  expect(result.current.filteredModels.map((m) => m.name)).toEqual(['b']);
  expect([...result.current.selected]).toEqual(['a', 'b']);
  act(() => result.current.setModels([{ name: 'b', description: 'Second' }]));
  expect([...result.current.selected]).toEqual(['b']);
  expect(result.current.allVisibleSelected).toBe(true);
  act(() => result.current.setModels([{ name: 'a', alias: 'First' }, { name: 'b' }]));
  expect(result.current.selected.has('a')).toBe(false);
  unmount();
});
