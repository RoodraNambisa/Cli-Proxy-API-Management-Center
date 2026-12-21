import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { useAccountTask, type TaskAdapter } from './useAccountTask';

type Task = { id: string; state: 'running' | 'canceled' | 'completed' };
const running: Task = { id: 'same', state: 'running' };
function adapter(): TaskAdapter<Task> {
  return {
    kind: 'import',
    terminal: (state) => state === 'canceled' || state === 'completed',
    read: vi.fn().mockResolvedValue(running),
    cancel: vi.fn().mockResolvedValue({ ...running, state: 'canceled' }),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  useNotificationStore.getState().clearAll();
  vi.useRealTimers();
});

it('waits for each poll, polls identical snapshots again, and stops at completion', async () => {
  const api = adapter();
  const view = renderHook(() => useAccountTask(api));
  const start = vi.fn(async () => running);
  await act(async () => {
    await Promise.all([
      view.result.current.start(start, vi.fn()),
      view.result.current.start(start, vi.fn()),
    ]);
  });
  expect(start).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3100);
  });
  expect(api.read).toHaveBeenCalledTimes(2);
  vi.mocked(api.read).mockResolvedValue({ ...running, state: 'completed' });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
  expect(view.result.current.active).toBe(false);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(api.read).toHaveBeenCalledTimes(3);
  view.unmount();
});
it('rejects results for another ID and stops client observation on unmount', async () => {
  const api = adapter();
  const view = renderHook(() => useAccountTask(api));
  await act(async () => {
    await view.result.current.start(async () => running, vi.fn());
  });
  vi.mocked(api.read).mockResolvedValueOnce({ id: 'other', state: 'completed' });
  await act(async () => {
    await view.result.current.refresh('same');
  });
  expect(view.result.current.task).toEqual(running);
  let done!: (v: Task) => void;
  vi.mocked(api.read).mockReturnValueOnce(
    new Promise((resolve) => {
      done = resolve;
    })
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3100);
  });
  expect(api.read).toHaveBeenCalledTimes(2);
  const signal = vi.mocked(api.read).mock.calls[1][1];
  view.unmount();
  expect(signal.aborted).toBe(true);
  done(running);
  await vi.advanceTimersByTimeAsync(3000);
  expect(api.cancel).not.toHaveBeenCalled();
  expect(api.read).toHaveBeenCalledTimes(2);
});
