import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  markChatGptWebAccountInfoUnsupported,
  resetChatGptWebAccountInfoCapabilityCache,
} from '@/features/chatgptWeb/accountInfoCapability';
import { apiClient, chatGptWebApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type {
  ChatGptWebAccountInfoRefreshTask as Task,
  ChatGptWebAccountInfoSnapshot,
} from '@/types';
import { useChatGptWebAccountInfoRefresh } from './useChatGptWebAccountInfoRefresh';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const connection = { apiBase: 'https://fixture.invalid', managementKey: '', timeout: 1000 };
const snapshot: ChatGptWebAccountInfoSnapshot = {
  config: {
    'refresh-workers': 2,
    'refresh-queue-size': 0,
    'refresh-ttl-minutes': 15,
    'recovery-jitter-seconds': 30,
    'max-retries': 3,
  },
  runtime: {
    busy: 0,
    queued: 0,
    scheduled: 0,
    inflight: 0,
    refresh_count: 0,
    retry_count: 0,
    failed_count: 0,
    last_error: '',
  },
};
const finished = (names: string[]): Task => ({
  id: 'fixture-run',
  state: 'completed',
  results: names.map((name) => ({ name, status: 'updated' })),
});
const notify = vi.fn();
const reloadFiles = vi.fn(async () => {});
const options = {
  active: true,
  disabled: false,
  connectionGenerationKey: 'first',
  selectedNames: ['manual.json'],
  reloadFiles,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetChatGptWebAccountInfoCapabilityCache();
  notify.mockClear();
  reloadFiles.mockClear();
  vi.spyOn(useNotificationStore.getState(), 'showNotification').mockImplementation(notify);
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(chatGptWebApi, 'getAccountInfo').mockResolvedValue(snapshot);
  vi.spyOn(chatGptWebApi, 'startAccountInfoRefreshTask').mockImplementation(async (names) =>
    finished(names)
  );
  vi.spyOn(chatGptWebApi, 'getAccountInfoRefreshTask').mockResolvedValue(
    finished(options.selectedNames)
  );
  vi.spyOn(chatGptWebApi, 'cancelAccountInfoRefreshTask').mockImplementation(async (id) => ({
    id,
    state: 'canceled',
  }));
});

afterEach(() => {
  vi.useRealTimers();
});

it('debounces equivalent lists once and retries only unsuccessful members of the original visible scope', async () => {
  const start = vi.mocked(chatGptWebApi.startAccountInfoRefreshTask);
  start.mockResolvedValueOnce({
    id: 'initial',
    state: 'completed_with_errors',
    results: [
      { name: 'a', status: 'partial' },
      { name: 'b', status: 'updated' },
      { name: 'b', status: 'failed' },
    ],
  });
  const { rerender } = renderHook(
    ({ names, enabled }) =>
      useChatGptWebAccountInfoRefresh({
        ...options,
        visibleNames: names,
        automaticRefreshEnabled: enabled,
        visibleScopeKey: 'same',
      }),
    { initialProps: { names: [] as string[], enabled: true }, wrapper: StrictMode }
  );
  rerender({ names: [' a ', '', 'b', 'a'], enabled: true });
  await tick(299);
  expect(start).not.toHaveBeenCalled();
  rerender({ names: ['a', 'b'], enabled: true });
  await tick(1);
  expect(start).toHaveBeenCalledExactlyOnceWith(['a', 'b'], false, connection);
  rerender({ names: ['a', 'b', 'new'], enabled: false });
  rerender({ names: ['a', 'b', 'new'], enabled: true });
  await tick(300);
  expect(start).toHaveBeenLastCalledWith(['b'], false, connection);
  rerender({ names: ['b', 'new'], enabled: true });
  await tick(3000);
  expect(start).toHaveBeenCalledTimes(2);
  expect(chatGptWebApi.getAccountInfo).not.toHaveBeenCalled();
  expect(reloadFiles).toHaveBeenCalledTimes(2);
  expect(notify).not.toHaveBeenCalled();
});

it('does not let a late automatic result mark the same names as refreshed on a new connection', async () => {
  const names = ['same.json'];
  const first = deferred<Task>();
  const start = vi.mocked(chatGptWebApi.startAccountInfoRefreshTask);
  start.mockReturnValueOnce(first.promise);
  const { rerender } = renderHook(
    (connectionGenerationKey: string) =>
      useChatGptWebAccountInfoRefresh({ ...options, connectionGenerationKey, visibleNames: names }),
    { initialProps: 'first' }
  );
  await tick(300);
  expect(start).toHaveBeenCalledOnce();
  rerender('second');
  await act(async () => {
    first.resolve(finished(names));
    await first.promise;
  });
  expect(reloadFiles).not.toHaveBeenCalled();
  expect(chatGptWebApi.cancelAccountInfoRefreshTask).not.toHaveBeenCalled();
  await tick(300);
  expect(start).toHaveBeenCalledTimes(2);
  expect(reloadFiles).toHaveBeenCalledOnce();
  rerender('first');
  await tick(300);
  expect(start).toHaveBeenCalledTimes(3);
  expect(reloadFiles).toHaveBeenCalledTimes(2);
  expect(chatGptWebApi.getAccountInfo).not.toHaveBeenCalled();
});

it('retires only the automatic task on scope changes while a manual run is polling', async () => {
  const start = vi.mocked(chatGptWebApi.startAccountInfoRefreshTask);
  start.mockImplementation(async (_names, force) => ({
    id: force ? 'manual' : 'automatic',
    state: 'running',
  }));
  const { result, rerender } = renderHook(
    (visibleNames: string[]) => useChatGptWebAccountInfoRefresh({ ...options, visibleNames }),
    { initialProps: ['visible.json'] }
  );
  await tick(300);
  let manual!: Promise<void>;
  await act(async () => {
    manual = result.current.refreshNames([' manual.json ', 'manual.json', ' ']);
    await result.current.refreshSelected();
  });
  expect(result.current.manualRefreshingNames).toEqual(options.selectedNames);
  expect(start).toHaveBeenCalledTimes(2);
  expect(start).toHaveBeenLastCalledWith(options.selectedNames, true, connection);
  rerender([]);
  expect(chatGptWebApi.cancelAccountInfoRefreshTask).toHaveBeenCalledExactlyOnceWith(
    'automatic',
    { followCanceling: false },
    connection
  );
  expect(result.current.manualRefreshing).toBe(true);
  vi.mocked(chatGptWebApi.getAccountInfoRefreshTask).mockResolvedValueOnce({
    ...finished(options.selectedNames),
    id: 'manual',
  });
  await tick(1500);
  await manual;
  expect(chatGptWebApi.getAccountInfoRefreshTask).toHaveBeenCalledExactlyOnceWith(
    'manual',
    expect.any(AbortSignal),
    connection
  );
  expect(reloadFiles).toHaveBeenCalledOnce();
  expect(result.current.manualRefreshing).toBe(false);
  expect(notify).toHaveBeenCalledExactlyOnceWith(
    'auth_files.chatgpt_web_account_refresh_success',
    'success'
  );
});

it('keeps the new manual run and live announcement isolated from a late list reload', async () => {
  const reload = deferred<void>();
  reloadFiles.mockReturnValueOnce(reload.promise);
  const next = deferred<Task>();
  const { result, rerender } = renderHook(
    (connectionGenerationKey: string) =>
      useChatGptWebAccountInfoRefresh({ ...options, connectionGenerationKey }),
    { initialProps: 'first' }
  );
  let first!: Promise<void>;
  await act(async () => {
    first = result.current.refreshSelected();
  });
  expect(reloadFiles).toHaveBeenCalledOnce();
  rerender('second');
  vi.mocked(chatGptWebApi.startAccountInfoRefreshTask).mockReturnValueOnce(next.promise);
  let second!: Promise<void>;
  await act(async () => {
    second = result.current.refreshNames(['new.json']);
  });
  await act(async () => {
    reload.resolve();
    await first;
  });
  expect(result.current.manualRefreshingNames).toEqual(['new.json']);
  expect(result.current.manualLiveMessage).toBe('');
  expect(notify).not.toHaveBeenCalled();
  await act(async () => {
    next.resolve({
      id: 'fixture-run',
      state: 'completed_with_errors',
      results: [{ name: 'new.json', status: 'partial' }],
    });
    await second;
  });
  expect(result.current.manualRefreshingNames).toEqual([]);
  expect(result.current.manualLiveMessage).toBe('auth_files.chatgpt_web_account_refresh_partial');
  expect(notify).toHaveBeenCalledExactlyOnceWith(result.current.manualLiveMessage, 'warning');
  rerender('third');
  expect(result.current.manualLiveMessage).toBe('');
});

it('clears an earlier success announcement and stays silent for a fully canceled manual task', async () => {
  const { result } = renderHook(() => useChatGptWebAccountInfoRefresh(options));
  await act(() => result.current.refreshSelected());
  expect(result.current.manualLiveMessage).toBe('auth_files.chatgpt_web_account_refresh_success');
  vi.mocked(chatGptWebApi.startAccountInfoRefreshTask).mockResolvedValueOnce({
    id: 'canceled',
    state: 'canceled',
    results: [{ name: 'manual.json', status: 'canceled' }],
  });
  await act(() => result.current.refreshSelected());
  expect(result.current.manualLiveMessage).toBe('');
  expect(result.current.manualRefreshing).toBe(false);
  expect(notify).toHaveBeenCalledOnce();
  expect(reloadFiles).toHaveBeenCalledTimes(2);
  expect(chatGptWebApi.getAccountInfoRefreshTask).not.toHaveBeenCalled();
  expect(chatGptWebApi.cancelAccountInfoRefreshTask).not.toHaveBeenCalled();
});

it('settles a capacity wait on unmount without starting a task or reloading', async () => {
  vi.mocked(chatGptWebApi.getAccountInfo).mockResolvedValue({
    ...snapshot,
    runtime: { ...snapshot.runtime, busy: 2 },
  });
  const { result, unmount } = renderHook(() => useChatGptWebAccountInfoRefresh(options));
  let pending!: Promise<void>;
  await act(async () => {
    pending = result.current.refreshSelected();
  });
  expect(chatGptWebApi.getAccountInfo).toHaveBeenCalledOnce();
  expect(result.current.manualRefreshing).toBe(true);
  unmount();
  await pending;
  expect(vi.getTimerCount()).toBe(0);
  expect(chatGptWebApi.startAccountInfoRefreshTask).not.toHaveBeenCalled();
  expect(chatGptWebApi.cancelAccountInfoRefreshTask).not.toHaveBeenCalled();
  expect(reloadFiles).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});

it('aborts the capability probe when another connection replaces it and ignores its late 404', async () => {
  markChatGptWebAccountInfoUnsupported('first');
  const probe = deferred<ChatGptWebAccountInfoSnapshot>();
  const read = vi.mocked(chatGptWebApi.getAccountInfo);
  read.mockReturnValueOnce(
    probe.promise.then(() => {
      throw Object.assign(new Error('missing'), { status: 404 });
    })
  );
  const { result, rerender } = renderHook(
    (connectionGenerationKey: string) =>
      useChatGptWebAccountInfoRefresh({ ...options, connectionGenerationKey }),
    { initialProps: 'first' }
  );
  expect(result.current.unsupported).toBe(true);
  rerender('second');
  expect(read).toHaveBeenCalledOnce();
  const signal = read.mock.calls[0][1];
  expect(signal?.aborted).toBe(false);
  rerender('third');
  expect(signal?.aborted).toBe(true);
  await act(async () => {
    probe.resolve(snapshot);
    await probe.promise;
  });
  expect(result.current.unsupported).toBe(false);
  expect(read).toHaveBeenCalledOnce();
  expect(notify).not.toHaveBeenCalled();
});

it.each([404, 410])(
  'stops the selection after a task disappears (%i) without disabling refresh',
  async (status) => {
    const start = vi
      .mocked(chatGptWebApi.startAccountInfoRefreshTask)
      .mockResolvedValueOnce({ id: 'retired', state: 'running' });
    const read = vi
      .mocked(chatGptWebApi.getAccountInfoRefreshTask)
      .mockRejectedValueOnce({ status });
    const { result } = renderHook(() =>
      useChatGptWebAccountInfoRefresh({
        ...options,
        selectedNames: ['one.json', 'two.json', 'three.json'],
      })
    );
    await act(async () => {
      const pending = result.current.refreshSelected();
      await vi.advanceTimersByTimeAsync(5000);
      await pending;
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(chatGptWebApi.cancelAccountInfoRefreshTask).not.toHaveBeenCalled();
    expect(result.current.unsupported).toBe(false);
    expect(reloadFiles).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('auth_files.chatgpt_web_account_refresh_failed', 'error');
  }
);

it('captures selected revisions once and passes only the entries for each conditional batch', async () => {
  const names = ['a.json', 'b.json', 'c.json'];
  const files = names.map((name, i) => ({ name, credential_revision: 'version-' + i }));
  vi.mocked(chatGptWebApi.getAccountInfo).mockResolvedValue({
    ...snapshot,
    supports_credential_revisions: true,
  });
  const start = vi
    .mocked(chatGptWebApi.startAccountInfoRefreshTask)
    .mockImplementationOnce(async (batch) => {
      files[2].credential_revision = 'replacement';
      return finished(batch);
    });
  const { result } = renderHook(() =>
    useChatGptWebAccountInfoRefresh({ ...options, selectedNames: names, selectedFiles: files })
  );
  await act(async () => {
    await result.current.refreshSelected();
  });
  expect(start.mock.calls).toEqual([
    [['a.json', 'b.json'], true, connection, { 'a.json': 'version-0', 'b.json': 'version-1' }],
    [['c.json'], true, connection, { 'c.json': 'version-2' }],
  ]);
});

it('stops on a stale row without resubmitting by name', async () => {
  vi.mocked(chatGptWebApi.getAccountInfo).mockResolvedValue({
    ...snapshot,
    supports_credential_revisions: true,
  });
  const start = vi
    .mocked(chatGptWebApi.startAccountInfoRefreshTask)
    .mockRejectedValueOnce({ status: 409, details: { error_category: 'credential_changed' } });
  const { result } = renderHook(() => useChatGptWebAccountInfoRefresh(options));
  const name = 'row.json';
  await act(async () => {
    await result.current.refreshNames([name], [{ name, credential_revision: 'original' }]);
  });
  expect(start).toHaveBeenCalledExactlyOnceWith([name], true, connection, { [name]: 'original' });
  expect(notify).toHaveBeenCalledWith('credential_desk.edit_changed', 'warning');
  expect(result.current.manualRefreshing).toBe(false);
});

it('sends the original request shape to older servers and does not drop a condition mid-run', async () => {
  const selectedNames = ['a.json', 'b.json', 'c.json'];
  const selectedFiles = selectedNames.map((name) => ({ name, credential_revision: 'original' }));
  const { result } = renderHook(() =>
    useChatGptWebAccountInfoRefresh({ ...options, selectedNames, selectedFiles })
  );
  const start = vi.mocked(chatGptWebApi.startAccountInfoRefreshTask);
  await act(async () => {
    await result.current.refreshSelected();
  });
  expect(start).toHaveBeenLastCalledWith(['c.json'], true, connection);
  start.mockClear();
  vi.mocked(chatGptWebApi.getAccountInfo).mockResolvedValueOnce({
    ...snapshot,
    supports_credential_revisions: true,
  });
  await act(async () => {
    await result.current.refreshSelected();
  });
  expect(start).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenLastCalledWith('credential_desk.edit_changed', 'warning');
});

it('rejects a name-only manual call when the server supports credential revisions', async () => {
  vi.mocked(chatGptWebApi.getAccountInfo).mockResolvedValue({
    ...snapshot,
    supports_credential_revisions: true,
  });
  const { result } = renderHook(() => useChatGptWebAccountInfoRefresh(options));
  await act(async () => {
    await result.current.refreshNames(['original.json']);
  });
  expect(chatGptWebApi.startAccountInfoRefreshTask).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith('credential_desk.edit_changed', 'warning');
});

it('rejects missing revisions on a conditional server even for a single stale selection', async () => {
  vi.mocked(chatGptWebApi.getAccountInfo).mockResolvedValue({
    ...snapshot,
    supports_credential_revisions: true,
  });
  const { result } = renderHook(() =>
    useChatGptWebAccountInfoRefresh({
      ...options,
      selectedFiles: [{ name: options.selectedNames[0] }],
    })
  );
  await act(async () => {
    await result.current.refreshSelected();
  });
  expect(chatGptWebApi.startAccountInfoRefreshTask).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith('credential_desk.edit_changed', 'warning');
});
