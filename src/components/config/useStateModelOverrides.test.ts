import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { useStateModelOverrides } from './useStateModelOverrides';

test('preserves adjacent groups, extension settings and empty draft rows across JSON changes', () => {
  const update = vi.fn();
  const original = [
    { model: 'alpha', extra: 42 },
    { model: 'beta', extra: 42 },
    { model: 'gamma', extra: 7 },
  ];
  const { result } = renderHook(() => {
    const [raw, setRaw] = useState(JSON.stringify(original));
    const overrides = useStateModelOverrides(raw, (next) => {
      update(next);
      setRaw(next);
    });
    return { ...overrides, setRaw };
  });
  expect(result.current.groups?.map((group) => group.models)).toEqual([
    ['alpha', 'beta'],
    ['gamma'],
  ]);
  act(() => result.current.update(0, { prompt: 'note' }));
  const serialized = update.mock.calls[0][0];
  expect(JSON.parse(serialized)).toEqual(
    original.map((row) => (row.extra === 42 ? { ...row, prompt: 'note' } : row))
  );
  act(() => result.current.replace(1, { models: [] }));
  expect(result.current.count).toBe(3);
  expect(result.current.conflicts.has(result.current.groups![1])).toBe(true);
  act(() => result.current.setRaw('{'));
  expect(result.current.groups).toBeUndefined();
  expect(update).toHaveBeenCalledTimes(2);
  act(() => result.current.setRaw('[]'));
  expect(result.current.count).toBe(0);
});

test('every conflicting group is marked, and resolving a conflict releases its name', () => {
  const { result, rerender } = renderHook((raw) => useStateModelOverrides(raw, vi.fn()), {
    initialProps: JSON.stringify([
      { model: 'a' },
      { model: 'a' },
      { model: 'a' },
      { model: 'b', extra: 1 },
    ]),
  });
  const { groups, conflicts, claimedByAnother } = result.current;
  expect(conflicts.size).toBe(3);
  for (const group of groups!.slice(0, 3)) {
    expect(claimedByAnother('a', group)).toBe(true);
    expect(conflicts.has(group)).toBe(true);
  }
  expect(claimedByAnother('b', groups![3])).toBe(false);
  expect(claimedByAnother('b', groups![0])).toBe(true);
  rerender(JSON.stringify([{ model: 'a' }, { model: 'b', extra: 1 }]));
  expect(result.current.conflicts.size).toBe(0);
  expect(result.current.claimedByAnother('a', result.current.groups![0])).toBe(false);
});
