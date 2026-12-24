import { useAuthStore } from '@/stores/useAuthStore';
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

it('stops observing on an instance warning without leaving the next task busy', async () => {
  const api = adapter();
  const view = renderHook(() => useAccountTask(api));
  const first = view.result.current;
  const saved = useAuthStore.getState();
  try {
    await act(async () => {
      await first.start(async () => running, vi.fn());
    });
    let done!: (v: Task) => void;
    vi.mocked(api.read).mockReturnValueOnce(
      new Promise((r) => {
        done = r;
      })
    );
    let old!: Promise<void>;
    act(() => {
      old = view.result.current.refresh('same');
    });
    act(() => {
      useAuthStore.setState({ serverIdMismatch: true });
    });
    expect(view.result.current.task).toBeNull();
    expect(view.result.current.refreshing).toBe(false);
    act(() => {
      useAuthStore.setState({ serverIdMismatch: false });
    });
    const next = { ...running, id: 'new' };
    await act(async () => {
      await view.result.current.start(async () => next, vi.fn());
      done(running);
      await old;
    });
    expect(view.result.current.task).toEqual(next);
    await act(async () => {
      await first.refresh('new');
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(api.read).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.read).mock.calls[1][0]).toBe('new');
  } finally {
    view.unmount();
    useAuthStore.setState(saved);
  }
});

it.each([404, 410])(
  'retires unavailable tasks on %i without retrying or auto-starting',
  async (status) => {
    const api = adapter();
    const view = renderHook(() => useAccountTask(api));
    const start = vi.fn(async () => running);
    await act(async () => {
      await view.result.current.start(start, vi.fn());
    });
    vi.mocked(api.read).mockRejectedValue({ status });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(view.result.current.active).toBe(false);
    expect(view.result.current.task).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12000);
    });
    expect(api.read).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
    expect(api.cancel).not.toHaveBeenCalled();
    await act(async () => {
      await view.result.current.start(start, vi.fn());
    });
    expect(start).toHaveBeenCalledTimes(2);
    view.unmount();
  }
);
