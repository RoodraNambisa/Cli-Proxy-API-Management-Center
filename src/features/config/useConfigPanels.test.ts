import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { saveChangedPanels, useConfigPanels } from './useConfigPanels';

function panel(save = vi.fn(async () => true)) {
  return { save, validate: () => true, reload: vi.fn(async () => {}), reset: vi.fn() };
}

test('orders independent writes, reports partial success and reloads only untouched panels', async () => {
  const { result } = renderHook(useConfigPanels);
  const { bindings } = result.current;
  const started: string[] = [];
  const release = panel(
    vi.fn(async () => {
      started.push('release');
      return true;
    })
  );
  const audit = panel(
    vi.fn(async () => {
      started.push('audit');
      return false;
    })
  );
  const other = panel();
  bindings.release.ref.current = release;
  bindings.audit.ref.current = audit;
  bindings.sentinel.ref.current = other;
  act(() => {
    bindings.audit.onDirtyChange(true);
    bindings.release.onDirtyChange(true);
    bindings.audit.onErrorCountChange(2);
    bindings.sentinel.onErrorCountChange(1);
  });
  expect(result.current.bindings).toBe(bindings);
  expect(result.current.request).toEqual({ dirty: true, errors: 2 });
  expect(result.current.web).toEqual({ dirty: false, errors: 0 });
  const snapshot = result.current.changed;
  const output = await saveChangedPanels(snapshot, undefined, new AbortController().signal);
  expect(started).toEqual(['release', 'audit']);
  expect(output).toEqual({ succeeded: ['request-body-release'], failed: ['request-body-audit'] });
  await result.current.reload(snapshot);
  expect(other.reload).toHaveBeenCalledOnce();
  expect(other.reload).toHaveBeenCalledWith('preserve');
  expect(release.reload).not.toHaveBeenCalled();
  expect(audit.reload).not.toHaveBeenCalled();
  await result.current.reload([], 'discard');
  expect(audit.reload).toHaveBeenCalledWith('discard');
  expect(release.reload).toHaveBeenCalledWith('discard');
});
test('cancellation prevents the next panel from writing to a new connection', async () => {
  const { result } = renderHook(useConfigPanels);
  const controller = new AbortController();
  const second = panel();
  const { bindings } = result.current;
  bindings.release.ref.current = panel(
    vi.fn(async () => {
      controller.abort();
      return true;
    })
  );
  bindings.sentinel.ref.current = second;
  act(() => {
    bindings.release.onDirtyChange(true);
    bindings.sentinel.onDirtyChange(true);
  });
  await expect(
    saveChangedPanels(result.current.changed, undefined, controller.signal)
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(second.save).not.toHaveBeenCalled();
});
