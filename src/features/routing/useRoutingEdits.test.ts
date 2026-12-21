import { act, fireEvent, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { filterFor, type Credential } from '@/domain/routing/types';
import { useRoutingEdits, useRoutingShortcuts } from './useRoutingEdits';
import { useRoutingDialogs, useRoutingInteractions } from './useRoutingInteractions';

const row = (auth_index: string): Credential => ({
  auth_index,
  revision: 'rev-' + auth_index,
  name: auth_index + '.json',
  provider: 'codex',
  kind: 'file',
  priority: 4,
  weight: 1,
  websocket: false,
  candidate: true,
  active: 0,
  concurrency_limit: 0,
  window_used: 0,
  request_limit: 0,
  window_minutes: 1,
  sessions: 0,
  rpm_60s: 0,
  request_source: 'global',
  concurrency_source: 'global',
});
const first = row('first');
const second = row('second');

function workspace() {
  const setFilters = vi.fn();
  const onLimit = vi.fn();
  const initialProps = { identity: {}, saving: false, connected: true, search: '' };
  const hook = renderHook(
    ({ identity, saving, connected, search }) => {
      const dialogs = useRoutingDialogs(connected);
      const edits = useRoutingEdits({
        search,
        setFilters,
        close: dialogs.close,
        rememberHistoryFocus: dialogs.rememberHistoryFocus,
        onLimit,
      });
      useRoutingShortcuts(edits, saving || !!dialogs.dialog);
      const actions = useRoutingInteractions(identity, saving || !connected, dialogs, edits);
      return { edits, dialogs, actions };
    },
    { initialProps }
  );
  return { ...hook, initialProps, setFilters };
}

it('keeps selections for the same snapshot and expires the move dialog without losing staged edits', () => {
  const { result, rerender, initialProps, setFilters } = workspace();
  act(() => result.current.edits.stage([first], { priority: 7 }));
  expect(setFilters).toHaveBeenCalledWith(filterFor(7));
  act(() => result.current.actions.selectRows([second], true));
  act(() => result.current.actions.move([second]));
  rerender({ ...initialProps });
  expect(result.current.edits.selected.get('second')).toBe(second);
  expect(result.current.dialogs.dialog?.type).toBe('move');
  rerender({ ...initialProps, identity: {} });
  expect(result.current.dialogs.dialog).toBeNull();
  expect(result.current.edits.cleared).toBe(1);
  expect(result.current.edits.selected.size).toBe(0);
  expect(result.current.edits.failed).toBeUndefined();
  expect(result.current.edits.history.current.get('first')?.change).toEqual({
    auth_index: 'first',
    priority: 7,
    revision: first.revision,
  });
});

it('keeps a failed edit by object identity after partial success and never resurrects its error on redo', () => {
  const { result } = workspace();
  act(() => result.current.edits.stage([first, second], { weight: 3 }));
  const remaining = result.current.edits.history.current.get('second')!;
  act(() => result.current.edits.recordSave(['first'], { second: 'conflict', unknown: 'access' }));
  expect(result.current.edits.history.current.size).toBe(1);
  expect(result.current.edits.history.current.get('second')).toBe(remaining);
  expect(result.current.edits.history.undo).toHaveLength(0);
  expect([...result.current.edits.rowErrors]).toEqual([[remaining, 'conflict']]);
  act(() => result.current.edits.dropEdit('second'));
  act(() => result.current.edits.undo('undo'));
  expect(result.current.edits.history.current.get('second')).toBe(remaining);
  expect(result.current.edits.rowErrors.size).toBe(0);
  act(() => result.current.edits.undo('redo'));
  expect(result.current.edits.history.current.size).toBe(0);
  expect(result.current.edits.rowErrors.size).toBe(0);
});

it('respects listboxes, composition and suspended shortcuts and removes listeners on unmount', () => {
  const { result, rerender, unmount, initialProps } = workspace();
  act(() => result.current.edits.stage([first], { weight: 4 }));
  act(() => result.current.actions.selectRows([second], true));
  const undo = { key: 'z', ctrlKey: true };
  const listbox = document.createElement('div');
  listbox.setAttribute('role', 'listbox');
  document.body.appendChild(listbox);
  try {
    expect(fireEvent.keyDown(window, undo)).toBe(true);
    expect(fireEvent.keyDown(window, { key: 'Escape' })).toBe(true);
  } finally {
    listbox.remove();
  }
  expect(fireEvent.keyDown(window, { ...undo, isComposing: true })).toBe(true);
  rerender({ ...initialProps, saving: true });
  expect(fireEvent.keyDown(window, undo)).toBe(true);
  expect(result.current.edits.selected.size).toBe(1);
  expect(result.current.edits.history.current.size).toBe(1);
  rerender(initialProps);
  expect(fireEvent.keyDown(window, { key: 'Escape' })).toBe(false);
  expect(result.current.edits.selected.size).toBe(0);
  expect(fireEvent.keyDown(window, undo)).toBe(false);
  expect(result.current.edits.history.current.size).toBe(0);
  expect(fireEvent.keyDown(window, { key: 'Z', metaKey: true, shiftKey: true })).toBe(false);
  expect(result.current.edits.history.current.size).toBe(1);
  unmount();
  expect(fireEvent.keyDown(window, undo)).toBe(true);
});
