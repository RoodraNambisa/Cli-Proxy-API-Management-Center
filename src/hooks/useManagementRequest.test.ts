import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { captureManagementSession } from '@/stores/connectionLifecycle';
import { useAuthStore } from '@/stores/useAuthStore';
import { useManagementRequest } from './useManagementRequest';

const initial = useAuthStore.getState();
afterEach(() => {
  useAuthStore.setState(initial);
});

it('protects a pending operation across replacement and unmount', () => {
  const view = renderHook(useManagementRequest);
  const slot = view.result.current;
  const first = slot.begin()!;
  expect(slot.begin('exclusive')).toBeUndefined();
  const next = slot.begin()!;
  expect(first.signal.aborted).toBe(true);
  expect(first.finish()).toBe(false);
  expect(next.current()).toBe(true);
  expect(next.finish()).toBe(true);
  const third = slot.begin('exclusive')!;
  view.unmount();
  expect(third.signal.aborted).toBe(true);
  expect(third.finish()).toBe(false);
  expect(slot.begin()).toBeUndefined();
});
it('rejects retired reads after same-address login, even if values are restored', () => {
  const initial = captureManagementSession();
  const view = renderHook(useManagementRequest);
  const oldSlot = view.result.current;
  const first = oldSlot.begin()!;
  const previous = useAuthStore.getState().managementKey;
  act(() => {
    useAuthStore.setState({ managementKey: 'test-changed' });
    useAuthStore.setState({ managementKey: previous });
  });
  expect(initial.signal.aborted).toBe(true);
  expect(initial.current()).toBe(false);
  expect(first.current()).toBe(false);
  expect(oldSlot.begin()).toBeUndefined();
  const restored = view.result.current.begin()!;
  expect(restored.current()).toBe(true);
  oldSlot.cancel();
  expect(restored.signal.aborted).toBe(false);
  act(() => useAuthStore.setState((s) => ({ connectionGeneration: s.connectionGeneration + 1 })));
  const next = view.result.current.begin()!;
  expect(next.current()).toBe(true);
  act(() => useAuthStore.setState({ serverIdMismatch: true }));
  expect(next.signal.aborted).toBe(true);
  expect(view.result.current.begin()).toBeUndefined();
  act(() => useAuthStore.setState({ serverIdMismatch: false }));
  expect(view.result.current.begin()?.current()).toBe(true);
  view.unmount();
});

it('rejects held callbacks from an earlier resource even after selecting it again', () => {
  const page = renderHook((row: string) => useManagementRequest(row), { initialProps: 'first' });
  const first = page.result.current;
  const old = first.begin();
  page.rerender('second');
  expect(old?.signal.aborted).toBe(true);
  page.rerender('first');
  const current = page.result.current.begin();
  first.cancel();
  expect(first.begin()).toBeUndefined();
  expect(current?.current()).toBe(true);
  page.unmount();
});

it('does not revive a prior result when selecting the same resource again', () => {
  const view = renderHook((key: string) => useManagementRequest(key), { initialProps: 'one' });
  const first = view.result.current.identity;
  view.rerender('one');
  expect(view.result.current.identity).toBe(first);
  view.rerender('two');
  view.rerender('one');
  expect(view.result.current.identity).not.toBe(first);
});
