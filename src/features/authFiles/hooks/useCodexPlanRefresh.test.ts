import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { authFilesApi } from '@/services/api/authFiles';
import { useNotificationStore } from '@/stores';
import type { CodexPlanTypeRefreshTask } from '@/types';
import { useDeskRefresh } from '../desk/useDeskRefresh';
import { useAuthFilesData } from './useAuthFilesData';

const task = (state: CodexPlanTypeRefreshTask['state']): CodexPlanTypeRefreshTask => ({
  state,
  running: state === 'running',
  paused: state === 'paused',
  canRetryFailed: false,
  summary: { eligible: 1, processed: 1, updated: 1, unchanged: 0, skipped: 0, failed: 0 },
  results: [],
});

const refreshKeyStats = vi.fn(async () => {});
const notify = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  notify.mockClear();
  refreshKeyStats.mockClear();
  vi.spyOn(useNotificationStore.getState(), 'showNotification').mockImplementation(notify);
});
afterEach(() => {
  vi.useRealTimers();
});

async function tick(ms = 3000) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('Codex refresh task lifecycle', () => {
  it('polls only on the active layer, refreshes both data sources once on completion and stops', async () => {
    const get = vi
      .spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
      .mockResolvedValueOnce(task('running'))
      .mockResolvedValueOnce(task('paused'))
      .mockResolvedValue(task('completed'));
    const list = vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
    refreshKeyStats.mockRejectedValueOnce(new Error('stats unavailable'));
    const { result, rerender } = renderHook(
      (active: boolean) => useAuthFilesData({ active, refreshKeyStats }),
      { initialProps: true }
    );
    await tick(0);
    expect(result.current.codexPlanRefreshTask?.state).toBe('running');
    rerender(false);
    await tick(9000);
    expect(get).toHaveBeenCalledTimes(1);
    rerender(true);
    await tick(0);
    expect(result.current.codexPlanRefreshTask?.state).toBe('paused');
    await tick(2999);
    expect(get).toHaveBeenCalledTimes(2);
    await tick(1);
    expect(result.current.codexPlanRefreshTask?.state).toBe('completed');
    await tick(9000);
    expect(get).toHaveBeenCalledTimes(3);
    expect(list).toHaveBeenCalledOnce();
    expect(refreshKeyStats).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'success');
  });

  it.each(['poll', 'header'])(
    'refreshes once on completion when the %s status reply arrives first',
    async (first) => {
      const poll = deferred<CodexPlanTypeRefreshTask>();
      const header = deferred<CodexPlanTypeRefreshTask>();
      const get = vi
        .spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
        .mockResolvedValueOnce(task('running'))
        .mockReturnValueOnce(poll.promise)
        .mockReturnValueOnce(header.promise)
        .mockResolvedValue(task('completed'));
      const list = vi
        .spyOn(authFilesApi, 'listPaged')
        .mockResolvedValue({ files: [{ name: 'one', plan_type: 'free' }] });
      const oauth = { loadExcluded: vi.fn(async () => {}), loadModelAlias: vi.fn(async () => {}) };
      const { result } = renderHook(() => {
        const data = useAuthFilesData({ refreshKeyStats, listParams: { page: 1, pageSize: 20 } });
        useDeskRefresh({
          session: { connectionGenerationKey: '', isCurrentLayer: true },
          data,
          oauth,
          queryPending: false,
          showCost: false,
          refreshKeyStats,
        });
        return data;
      });
      await tick(0);
      await tick();
      expect(get).toHaveBeenCalledTimes(2);
      let refreshing!: Promise<void>;
      await act(async () => {
        refreshing = triggerHeaderRefresh();
      });
      expect(result.current.files[0].plan_type).toBe('free');
      expect(list).toHaveBeenCalledTimes(2);
      list.mockClear().mockResolvedValue({ files: [{ name: 'one', plan_type: 'pro' }] });
      refreshKeyStats.mockClear();
      const replies = first === 'poll' ? [poll, header] : [header, poll];
      for (const reply of replies) {
        await act(async () => {
          reply.resolve(task('completed'));
          if (reply === header) await refreshing;
        });
      }
      expect(result.current.files[0].plan_type).toBe('pro');
      expect(result.current.codexPlanRefreshTask?.state).toBe('completed');
      expect(result.current.codexPlanRefreshLoading).toBe(false);
      await act(() => result.current.refreshCodexPlanTypeRefreshStatus());
      await tick(9000);
      expect(get).toHaveBeenCalledTimes(4);
      expect(list).toHaveBeenCalledOnce();
      expect(refreshKeyStats).toHaveBeenCalledOnce();
      expect(notify).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'success');
    }
  );

  it.each(['read', 'new task', 'clear', 'reconnect'])(
    'handles a later %s while the terminal refresh is pending',
    async (action) => {
      const stats = deferred<void>();
      refreshKeyStats.mockReturnValueOnce(stats.promise);
      vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
        .mockResolvedValueOnce(task('running'))
        .mockResolvedValueOnce({ ...task('completed'), startedAt: '2026-01-01T00:00:00Z' })
        .mockResolvedValue({
          ...task('completed'),
          startedAt: action === 'new task' ? '2026-01-02T00:00:00Z' : '2026-01-01T00:00:00Z',
        });
      vi.spyOn(authFilesApi, 'clearCodexPlanTypeRefreshStatus').mockResolvedValue(task('idle'));
      const list = vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
      const { result, rerender } = renderHook(
        (connectionGenerationKey: string) =>
          useAuthFilesData({ connectionGenerationKey, refreshKeyStats }),
        { initialProps: 'original' }
      );
      await tick(0);
      await tick();
      expect(result.current.codexPlanRefreshTask?.state).toBe('completed');
      expect(notify).not.toHaveBeenCalled();
      if (action === 'clear') await act(() => result.current.clearCodexPlanTypeRefresh());
      else if (action === 'reconnect') rerender('replacement');
      else await act(() => result.current.refreshCodexPlanTypeRefreshStatus());
      await act(async () => {
        stats.resolve();
      });
      expect(list).toHaveBeenCalledOnce();
      expect(refreshKeyStats).toHaveBeenCalledOnce();
      if (action === 'read') {
        expect(notify).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'success');
      } else {
        expect(notify).not.toHaveBeenCalled();
      }
    }
  );

  it('prevents overlapping polls, ignores a poll overtaken by pause and clears the interval on unmount', async () => {
    const poll = deferred<CodexPlanTypeRefreshTask>();
    const get = vi
      .spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
      .mockResolvedValueOnce(task('running'))
      .mockReturnValue(poll.promise);
    const control = vi
      .spyOn(authFilesApi, 'controlCodexPlanTypeRefresh')
      .mockResolvedValue(task('paused'));
    const { result, unmount } = renderHook(() => useAuthFilesData({ refreshKeyStats }));
    await tick(0);
    await tick(9000);
    expect(get).toHaveBeenCalledTimes(2);
    await act(async () => {
      await Promise.all([
        result.current.pauseCodexPlanTypeRefresh(),
        result.current.pauseCodexPlanTypeRefresh(),
      ]);
      poll.resolve(task('completed'));
      await poll.promise;
    });
    expect(control).toHaveBeenCalledExactlyOnceWith(
      'pause',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(get.mock.calls[1]?.[0]?.aborted).toBe(true);
    expect(result.current.codexPlanRefreshTask?.state).toBe('paused');
    expect(result.current.codexPlanRefreshActionLoading).toBe(false);
    expect(refreshKeyStats).not.toHaveBeenCalled();
    unmount();
    await tick(9000);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('drops an unsupported reply from an old connection without disabling start on the new one', async () => {
    let rejectOld!: (err: Error) => void;
    const old = new Promise<CodexPlanTypeRefreshTask>((_, reject) => {
      rejectOld = reject;
    });
    vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
      .mockReturnValueOnce(old)
      .mockResolvedValue(task('idle'));
    const start = vi
      .spyOn(authFilesApi, 'startCodexPlanTypeRefresh')
      .mockResolvedValue(task('running'));
    const { result, rerender } = renderHook(
      (connectionGenerationKey: string) =>
        useAuthFilesData({ connectionGenerationKey, refreshKeyStats }),
      { initialProps: 'old' }
    );
    rerender('new');
    await tick(0);
    await act(async () => {
      rejectOld(Object.assign(new Error('not supported'), { status: 404 }));
    });
    await act(() => result.current.startCodexPlanTypeRefresh());
    expect(start).toHaveBeenCalledExactlyOnceWith(
      'all',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(result.current.codexPlanRefreshTask?.state).toBe('running');
    expect(result.current.codexPlanRefreshStarting).toBe(false);
  });

  it('reports only one poll error per uninterrupted failure streak', async () => {
    const failed = new Error('offline');
    vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
      .mockResolvedValueOnce(task('running'))
      .mockRejectedValueOnce(failed)
      .mockRejectedValueOnce(failed)
      .mockResolvedValueOnce(task('running'))
      .mockRejectedValue(failed);
    renderHook(() => useAuthFilesData({ refreshKeyStats }));
    await tick(0);
    await tick(6000);
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('offline'), 'error');
    await tick();
    await tick(6000);
    expect(notify).toHaveBeenCalledTimes(2);
  });
  it('shows a skipped selection as a warning when a batch finishes', async () => {
    vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
      .mockResolvedValueOnce(task('running'))
      .mockResolvedValue({
        ...task('completed'),
        results: [{ name: 'changed.json', status: 'skipped', errorCategory: 'credential_changed' }],
      });
    vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
    renderHook(() => useAuthFilesData({ active: true, refreshKeyStats }));
    await tick(0);
    await tick();
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'warning');
  });

  it('does not claim a new job when the server returns a conflict or a different active job', async () => {
    vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus').mockResolvedValue(task('idle'));
    vi.spyOn(authFilesApi, 'startCodexPlanTypeRefresh')
      .mockRejectedValueOnce({ status: 409, details: { error_category: 'credential_changed' } })
      .mockResolvedValueOnce({ ...task('running'), actionConflict: true });
    const { result } = renderHook(() => useAuthFilesData({ active: true, refreshKeyStats }));
    await tick(0);
    await act(() => result.current.startCodexPlanTypeRefresh());
    expect(notify).toHaveBeenLastCalledWith(expect.any(String), 'warning');
    expect(result.current.codexPlanRefreshTask?.state).toBe('idle');
    await act(() => result.current.startCodexPlanTypeRefresh());
    expect(result.current.codexPlanRefreshTask?.state).toBe('running');
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenLastCalledWith(expect.any(String), 'warning');
  });
  it('cancels reads on layer exit without clearing the running server task', async () => {
    const late = deferred<CodexPlanTypeRefreshTask>();
    const get = vi
      .spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus')
      .mockResolvedValueOnce(task('running'))
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue(task('paused'));
    const clear = vi.spyOn(authFilesApi, 'clearCodexPlanTypeRefreshStatus');
    const { result, rerender, unmount } = renderHook(
      (active: boolean) => useAuthFilesData({ active, refreshKeyStats }),
      { initialProps: true }
    );
    await tick(0);
    await tick();
    expect(get).toHaveBeenCalledTimes(2);
    const previous = get.mock.calls[1]?.[0];
    expect(previous).toBeInstanceOf(AbortSignal);
    expect(previous?.aborted).toBe(false);
    rerender(false);
    expect(previous?.aborted).toBe(true);
    await act(async () => {
      late.resolve(task('completed'));
      await late.promise;
    });
    expect(result.current.codexPlanRefreshTask?.state).toBe('running');
    expect(notify).not.toHaveBeenCalled();
    expect(refreshKeyStats).not.toHaveBeenCalled();
    rerender(true);
    await tick(0);
    expect(result.current.codexPlanRefreshTask?.state).toBe('paused');
    unmount();
    expect(clear).not.toHaveBeenCalled();
  });

  it('cancels the local wait for a submitted command on unmount', async () => {
    const response = deferred<CodexPlanTypeRefreshTask>();
    vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus').mockResolvedValue(task('idle'));
    const start = vi
      .spyOn(authFilesApi, 'startCodexPlanTypeRefresh')
      .mockReturnValue(response.promise);
    const { result, unmount } = renderHook(() => useAuthFilesData({ refreshKeyStats }));
    await tick(0);
    let command: Promise<void> | undefined;
    act(() => {
      command = result.current.startCodexPlanTypeRefresh();
    });
    const signal = start.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      response.resolve(task('running'));
      await command;
    });
    expect(notify).not.toHaveBeenCalled();
  });
});
