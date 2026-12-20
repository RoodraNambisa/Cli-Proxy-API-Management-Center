import type { ChangeEvent } from 'react';
import * as downloads from '@/utils/download';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authFilesApi } from '@/services/api/authFiles';
import { chatGptWebApi } from '@/services/api/chatgptWeb';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem, AuthFilesResponse, ChatGptWebReloginResponse } from '@/types';
import { useAuthFilesData } from './useAuthFilesData';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const refreshKeyStats = vi.fn(async () => {});

function usePage(page: number, source: 'all' | 'file' = 'all', connectionGenerationKey = '') {
  return useAuthFilesData({
    active: false,
    refreshKeyStats,
    connectionGenerationKey,
    listParams: { page, source, pageSize: 10 },
  });
}

beforeEach(() => {
  refreshKeyStats.mockClear();
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.getState().clearAll();
});

describe('list request ownership', () => {
  it('keeps the loader stable across equal parameters and cancels obsolete requests on change and unmount', async () => {
    const first = deferred<AuthFilesResponse>();
    const last = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(last.promise);
    const { result, rerender, unmount } = renderHook((page: number) => usePage(page), {
      initialProps: 1,
    });
    const oldLoad = result.current.loadFiles;
    rerender(1);
    expect(result.current.loadFiles).toBe(oldLoad);
    let previous!: Promise<void>;
    act(() => {
      previous = oldLoad({ reportErrorToCaller: true });
    });
    rerender(2);
    expect(list.mock.calls[0][2]?.aborted).toBe(true);
    rerender(1);
    let current!: Promise<void>;
    act(() => {
      current = result.current.loadFiles();
    });
    await act(async () => {
      first.reject(new Error('obsolete'));
      await previous;
      await oldLoad();
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBe('');
    expect(result.current.loading).toBe(true);
    expect(list.mock.calls[1][2]?.aborted).toBe(false);
    unmount();
    expect(list.mock.calls[1][2]?.aborted).toBe(true);
    last.resolve({ files: [] });
    await current;
  });

  it('reports a failed background retry to the caller without replacing the visible snapshot', async () => {
    const files = [{ name: 'visible.json' }];
    const error = new Error('retry failed');
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files, total: 32, pagination: { enabled: true, page: 2 } })
      .mockRejectedValue(error);
    const { result } = renderHook(() => usePage(2));
    await act(() => result.current.loadFiles());
    const before = result.current.filesSnapshotOrder;
    await act(async () => {
      await expect(
        result.current.loadFiles({ background: true, reportErrorToCaller: true })
      ).rejects.toBe(error);
    });
    expect(result.current).toMatchObject({
      files,
      filesTotal: 32,
      filesPagination: { page: 2 },
      filesSnapshotOrder: before,
      error: '',
      loading: false,
    });
    await act(() => result.current.loadFiles());
    expect(result.current.error).toBe(error.message);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('reads a committed status after returning to the same source without resurrecting its lock', async () => {
    const file = { name: 'one.json', type: 'codex', disabled: false };
    const update = deferred<{ status: string; disabled: boolean }>();
    const status = vi.spyOn(authFilesApi, 'setStatus').mockReturnValue(update.promise);
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [file] });
    const { result, rerender } = renderHook((source: 'all' | 'file') => usePage(1, source), {
      initialProps: 'all',
    });
    await act(() => result.current.loadFiles());
    let write!: Promise<void>;
    act(() => {
      write = result.current.handleStatusToggle(file, false);
    });
    rerender('file');
    await act(() => result.current.loadFiles());
    rerender('all');
    await act(() => result.current.loadFiles());
    list.mockResolvedValue({ files: [{ ...file, disabled: true }] });
    await act(async () => {
      update.resolve({ status: 'ok', disabled: true });
      await write;
    });
    expect(list.mock.calls.map(([query]) => query.source)).toEqual(['all', 'file', 'all', 'all']);
    expect(status).toHaveBeenCalledOnce();
    expect(result.current.files[0].disabled).toBe(true);
    expect(result.current.statusUpdating).toEqual({});
    expect(useNotificationStore.getState().notifications.map((n) => n.type)).toEqual(['success']);
  });

  it.each(['source', 'connection'])('limits write errors after a %s round trip', async (change) => {
    const file = { name: 'one.json', type: 'codex', disabled: false };
    const update = deferred<never>();
    const status = vi.spyOn(authFilesApi, 'setStatus').mockReturnValue(update.promise);
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [file] });
    const { result, rerender } = renderHook(
      (away: boolean) =>
        usePage(
          1,
          change === 'source' && away ? 'file' : 'all',
          change === 'connection' && away ? 'B' : 'A'
        ),
      { initialProps: false }
    );
    await act(() => result.current.loadFiles());
    let write!: Promise<void>;
    act(() => {
      write = result.current.handleStatusToggle(file, false);
    });
    rerender(true);
    rerender(false);
    await act(() => result.current.loadFiles());
    await act(async () => {
      update.reject(new Error('update refused'));
      await write;
    });
    expect(status).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(2);
    expect(result.current.files[0].disabled).toBe(false);
    expect(useNotificationStore.getState().notifications.map((n) => n.type)).toEqual(
      change === 'source' ? ['error'] : []
    );
  });

  it('releases the old source lock without letting its reply clear a new same-name write', async () => {
    const file = { name: 'same.json', type: 'codex' };
    const first = deferred<{ status: string; disabled: boolean }>();
    const second = deferred<{ status: string; disabled: boolean }>();
    const status = vi
      .spyOn(authFilesApi, 'setStatus')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [file] });
    const { result, rerender } = renderHook((source: 'all' | 'file') => usePage(1, source), {
      initialProps: 'all',
    });
    await act(() => result.current.loadFiles());
    let oldWrite!: Promise<void>;
    let newWrite!: Promise<void>;
    act(() => {
      result.current.toggleSelect(file.name);
      oldWrite = result.current.handleStatusToggle(file, false);
    });
    rerender('file');
    await act(() => result.current.loadFiles());
    expect(result.current.selectionCount).toBe(0);
    act(() => {
      newWrite = result.current.handleStatusToggle(file, true);
    });
    await act(async () => {
      first.resolve({ status: 'ok', disabled: true });
      await oldWrite;
    });
    expect(status).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(2);
    expect(result.current.statusUpdating).toEqual({ [file.name]: true });
    await act(async () => {
      second.resolve({ status: 'ok', disabled: false });
      await newWrite;
    });
    expect(result.current.statusUpdating).toEqual({});
    expect(list).toHaveBeenCalledTimes(3);
  });
});

describe('provider writes', () => {
  it('coalesces an immediate field toggle and never rolls a replacement back, even before a render', async () => {
    const first = { name: 'x.json', type: 'xai', credential_uid: 'old', using_api: false };
    const replacement = { ...first, credential_uid: 'new', using_api: true };
    vi.spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [first] })
      .mockResolvedValue({ files: [replacement] });
    const request = deferred<{ status: string }>();
    const patch = vi.spyOn(authFilesApi, 'patchFields').mockReturnValue(request.promise);
    const { result } = renderHook(() => usePage(1));
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleXaiFieldToggle(first, 'using_api', true);
      void result.current.handleXaiFieldToggle(first, 'using_api', true);
    });
    expect(patch).toHaveBeenCalledOnce();
    expect(result.current.files[0]).toMatchObject({ using_api: true, usingApi: true });
    await act(async () => {
      await result.current.loadFiles({ background: true });
      request.reject(new Error('no change'));
      await pending;
    });
    expect(result.current.files[0]).toBe(replacement);
    expect(result.current.xaiFieldsUpdating).toEqual({});
  });

  function useSortedPage(sort: string, search = '') {
    return useAuthFilesData({
      active: false,
      refreshKeyStats,
      listParams: { page: 1, pageSize: 10, source: 'all', sort, search },
    });
  }

  it.each([
    { sort: 'default', search: '' },
    { sort: 'az', search: '' },
    { sort: 'default', search: 'web' },
  ])('reads back once after relogin using the current query %o', async (params) => {
    const file = {
      name: 'web.json',
      type: 'chatgpt-web',
      credential_uid: 'same',
      lifecycle_state: 'reauth_required',
    };
    const updated = { ...file, lifecycle_state: 'active', last_relogin_at: '2026-02-10T00:00:00Z' };
    const readback = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file] })
      .mockResolvedValueOnce({ files: [{ ...file }] })
      .mockReturnValue(readback.promise);
    const request = deferred<ChatGptWebReloginResponse>();
    const login = vi.spyOn(chatGptWebApi, 'relogin').mockReturnValue(request.promise);
    const { result, rerender } = renderHook(({ sort, search }) => useSortedPage(sort, search), {
      initialProps: { sort: 'default', search: '' },
    });
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleChatGptWebRelogin(file);
    });
    rerender(params);
    await act(() => result.current.loadFiles());
    await act(async () => {
      request.resolve({ status: 'ok', auth: updated });
    });
    expect(list).toHaveBeenCalledTimes(3);
    expect(list.mock.calls[2][0]).toMatchObject(params);
    expect(result.current.loading).toBe(false);
    expect(result.current.chatGptWebReloginUpdating[file.name]).toBe(true);
    await act(() => result.current.handleChatGptWebRelogin(result.current.files[0]));
    const latest = { ...updated, note: 'from list' };
    await act(async () => {
      readback.resolve({ files: [latest] });
      await pending;
    });
    expect(result.current.files).toEqual([latest]);
    expect(useNotificationStore.getState().notifications).toMatchObject([{ type: 'success' }]);
    expect(result.current.chatGptWebReloginUpdating).toEqual({});
    expect(login).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(3);
  });

  it.each([true, false])(
    'retains a relogin response when a concurrent list fails (background %s)',
    async (background) => {
      const file = {
        name: 'web.json',
        type: 'chatgpt-web',
        credential_uid: 'web',
        lifecycle_state: 'reauth_required',
      };
      const auth = { ...file, lifecycle_state: 'active', last_relogin_at: '2026-02-10T01:00:00Z' };
      const refresh = deferred<AuthFilesResponse>();
      const list = vi
        .spyOn(authFilesApi, 'listPaged')
        .mockResolvedValueOnce({ files: [file] })
        .mockReturnValueOnce(refresh.promise);
      const login = vi.spyOn(chatGptWebApi, 'relogin').mockResolvedValue({ status: 'ok', auth });
      const { result } = renderHook(() => usePage(1));
      await act(() => result.current.loadFiles());
      await act(async () => {
        const saved = result.current.handleChatGptWebRelogin(file);
        const loading = result.current.loadFiles({ background });
        await Promise.resolve();
        refresh.reject(new Error('refresh failed'));
        await Promise.all([saved, loading]);
      });
      expect(result.current.files).toEqual([auth]);
      expect(result.current.error).toBe('refresh failed');
      expect(result.current.chatGptWebReloginUpdating).toEqual({});
      expect(useNotificationStore.getState().notifications).toMatchObject([{ type: 'success' }]);
      expect(list).toHaveBeenCalledTimes(2);
      expect(login).toHaveBeenCalledOnce();
    }
  );

  it.each([
    { warningFirst: true, readFailed: false },
    { warningFirst: false, readFailed: false },
    { warningFirst: true, readFailed: true },
  ])('shares one readback across concurrent relogins %o', async ({ warningFirst, readFailed }) => {
    const files = ['a', 'b'].map((name) => ({
      name: name + '.json',
      type: 'chatgpt-web',
      credential_uid: name,
      lifecycle_state: 'reauth_required',
    }));
    const active = files.map((file) => ({ ...file, lifecycle_state: 'active' }));
    const refresh = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files })
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValue({ files: active });
    if (readFailed) list.mockRejectedValue(new Error('readback failed'));
    const warning = 'cleanup warning';
    const login = vi
      .spyOn(chatGptWebApi, 'relogin')
      .mockResolvedValueOnce({
        status: 'ok',
        auth: active[0],
        warning: warningFirst ? warning : undefined,
      })
      .mockResolvedValueOnce({
        status: 'ok',
        auth: active[1],
        warning: warningFirst ? undefined : warning,
      });
    const { result } = renderHook(() => usePage(1));
    await act(() => result.current.loadFiles());
    await act(async () => {
      const saved = files.map((file) => result.current.handleChatGptWebRelogin(file));
      const loading = result.current.loadFiles({ background: warningFirst });
      await Promise.resolve();
      refresh.resolve({ files });
      await Promise.all([loading, ...saved]);
    });
    const notes = useNotificationStore.getState().notifications;
    if (readFailed) {
      expect(result.current.error).toBe('readback failed');
      expect(notes).toMatchObject([{ message: warning, type: 'warning' }]);
    } else {
      expect(notes).toHaveLength(2);
      expect(notes).toContainEqual(expect.objectContaining({ message: warning, type: 'warning' }));
      expect(notes).toContainEqual(expect.objectContaining({ type: 'success' }));
      expect(result.current.files).toEqual(active);
    }
    expect(result.current.chatGptWebReloginUpdating).toEqual({});
    expect(list).toHaveBeenCalledTimes(3);
    expect(login).toHaveBeenCalledTimes(2);
  });

  it('preserves a same-name replacement and merges the next current reply without reloading', async () => {
    const first: AuthFileItem = { name: 'web.json', type: 'chatgpt-web', credential_uid: 'old' };
    const replacement = { ...first, credential_uid: 'new', note: 'replacement' };
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [first] })
      .mockResolvedValue({ files: [replacement] });
    const request = deferred<ChatGptWebReloginResponse>();
    const login = vi
      .spyOn(chatGptWebApi, 'relogin')
      .mockReturnValueOnce(request.promise)
      .mockResolvedValue({ status: 'ok', auth: { name: first.name, status: 'updated' } });
    const { result } = renderHook(() => usePage(1));
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleChatGptWebRelogin(first);
      void result.current.handleChatGptWebRelogin(first);
    });
    expect(login).toHaveBeenCalledOnce();
    await act(async () => {
      await result.current.loadFiles();
      request.resolve({ status: 'ok', auth: first });
      await pending;
    });
    expect(result.current.files).toEqual([replacement]);
    expect(list).toHaveBeenCalledTimes(2);
    expect(useNotificationStore.getState().notifications).toEqual([]);
    await act(() => result.current.handleChatGptWebRelogin(first));
    expect(login).toHaveBeenCalledOnce();
    await act(() => result.current.handleChatGptWebRelogin(replacement));
    expect(result.current.files).toEqual([{ ...replacement, status: 'updated' }]);
    expect(result.current.chatGptWebReloginUpdating).toEqual({});
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('releases the relogin lock after one failed readback without retrying either request', async () => {
    const file = { name: 'web.json', type: 'chatgpt-web' };
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file] })
      .mockRejectedValue(new Error('readback failed'));
    const login = vi.spyOn(chatGptWebApi, 'relogin').mockResolvedValue({ status: 'ok' });
    const { result } = renderHook(() => usePage(1));
    await act(() => result.current.loadFiles());
    await act(() => result.current.handleChatGptWebRelogin(file));
    expect(result.current.error).toBe('readback failed');
    expect(useNotificationStore.getState().notifications).toEqual([]);
    expect(result.current.chatGptWebReloginUpdating).toEqual({});
    expect(login).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does not replace a page request when an earlier page finishes relogin', async () => {
    const file = { name: 'web.json', type: 'chatgpt-web' };
    const page = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file] })
      .mockReturnValue(page.promise);
    const request = deferred<ChatGptWebReloginResponse>();
    vi.spyOn(chatGptWebApi, 'relogin').mockReturnValue(request.promise);
    const { result, rerender } = renderHook((n: number) => usePage(n), { initialProps: 1 });
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleChatGptWebRelogin(file);
    });
    rerender(2);
    await act(async () => {
      const loading = result.current.loadFiles();
      request.resolve({ status: 'ok', auth: file });
      await pending;
      expect(list.mock.calls[1][2]?.aborted).toBe(false);
      page.resolve({ files: [{ name: 'next.json' }] });
      await loading;
    });
    expect(result.current.files).toEqual([{ name: 'next.json' }]);
    expect(list).toHaveBeenCalledTimes(2);
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it.each(['same', 'replacement', 'failed'])('guards a pending sort on %s', async (scenario) => {
    const file = { name: 'web.json', type: 'chatgpt-web', credential_uid: 'same' };
    const updated = { ...file, lifecycle_state: 'active' };
    const sorted = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file] })
      .mockReturnValueOnce(sorted.promise)
      .mockResolvedValue({ files: [updated] });
    const login = deferred<ChatGptWebReloginResponse>();
    vi.spyOn(chatGptWebApi, 'relogin').mockReturnValue(login.promise);
    const { result, rerender } = renderHook((sort: string) => useSortedPage(sort), {
      initialProps: 'default',
    });
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleChatGptWebRelogin(file);
    });
    rerender('az');
    const next = scenario === 'replacement' ? { ...file, credential_uid: 'new' } : file;
    if (scenario === 'failed') list.mockRejectedValue(new Error('background read failed'));
    await act(async () => {
      const loading = result.current.loadFiles();
      login.resolve({ status: 'ok', auth: updated });
      await pending;
      expect(list.mock.calls[1][2]?.aborted).toBe(false);
      expect(useNotificationStore.getState().notifications).toEqual([]);
      sorted.resolve({ files: [next] });
      await loading;
    });
    if (scenario === 'same') {
      expect(list).toHaveBeenCalledTimes(3);
      expect(list.mock.calls[2][0].sort).toBe('az');
      expect(result.current.files).toEqual([updated]);
      expect(useNotificationStore.getState().notifications).toMatchObject([{ type: 'success' }]);
    } else if (scenario === 'replacement') {
      expect(list).toHaveBeenCalledTimes(2);
      expect(result.current.files).toEqual([next]);
      expect(useNotificationStore.getState().notifications).toEqual([]);
    } else {
      expect(list).toHaveBeenCalledTimes(3);
      expect(result.current.error).toBe('background read failed');
      expect(useNotificationStore.getState().notifications).toEqual([]);
    }
  });

  it.each([false, true])('guards identity on readback with auth returned: %s', async (hasAuth) => {
    const file = { name: 'web.json', type: 'chatgpt-web', credential_uid: 'old' };
    const replacement = { ...file, credential_uid: 'new' };
    vi.spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file] })
      .mockResolvedValue({ files: [replacement] });
    vi.spyOn(chatGptWebApi, 'relogin').mockResolvedValue({
      status: 'ok',
      auth: hasAuth ? replacement : undefined,
    });
    const { result } = renderHook(() => usePage(1));
    await act(() => result.current.loadFiles());
    await act(() => result.current.handleChatGptWebRelogin(file));
    expect(result.current.files).toEqual([replacement]);
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it.each(['source', 'connection'])('ignores a relogin across a %s change', async (change) => {
    const file = { name: 'same.json', type: 'chatgpt-web' };
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [file] });
    const request = deferred<ChatGptWebReloginResponse>();
    vi.spyOn(chatGptWebApi, 'relogin').mockReturnValue(request.promise);
    const { result, rerender } = renderHook(
      (key: string) => {
        const source = change === 'source' && key !== 'first' ? 'file' : 'all';
        return usePage(1, source, change === 'connection' ? key : 'fixed');
      },
      { initialProps: 'first' }
    );
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleChatGptWebRelogin(file);
    });
    rerender('second');
    rerender('first');
    await act(() => result.current.loadFiles());
    await act(async () => {
      request.resolve({ status: 'ok', auth: { ...file, note: 'obsolete' } });
      await pending;
    });
    expect(result.current.files).toEqual([file]);
    expect(list).toHaveBeenCalledTimes(2);
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });
});

describe('file transfers and cooldowns', () => {
  function chooseFiles(...names: string[]) {
    const input = document.createElement('input');
    input.value = 'chosen';
    Object.defineProperty(input, 'files', {
      value: names.map((name) => new File(['{}'], name)),
    });
    return { target: input } as ChangeEvent<HTMLInputElement>;
  }

  it.each(['upload', 'disable'])('refreshes the original page on return after %s', async (op) => {
    const upload = deferred<Awaited<ReturnType<typeof authFilesApi.uploadFiles>>>();
    const disable = deferred<{ status: string; disabled: boolean }>();
    vi.spyOn(authFilesApi, 'uploadFiles').mockReturnValue(upload.promise);
    vi.spyOn(authFilesApi, 'setStatus').mockReturnValue(disable.promise);
    const file = { name: 'one.json', type: 'codex', disabled: false };
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file], total: 11 })
      .mockResolvedValueOnce({ files: [{ name: 'other.json' }], total: 11 })
      .mockResolvedValueOnce({ files: [{ ...file }], total: 11 })
      .mockResolvedValue(
        op === 'upload'
          ? { files: [{ name: 'new.json' }, file], total: 12 }
          : { files: [{ ...file, disabled: true }], total: 11 }
      );
    const { result, rerender } = renderHook((page: number) => usePage(page), { initialProps: 1 });
    await act(() => result.current.loadFiles());
    let write!: Promise<void>;
    act(() => {
      write =
        op === 'upload'
          ? result.current.handleFileChange(chooseFiles('new.json'))
          : result.current.handleStatusToggle(file, false);
    });
    rerender(2);
    await act(() => result.current.loadFiles());
    rerender(1);
    await act(() => result.current.loadFiles());
    await act(async () => {
      if (op === 'upload') {
        upload.resolve({ status: 'ok', uploaded: 1, files: ['new.json'], failed: [] });
      } else {
        disable.resolve({ status: 'ok', disabled: true });
      }
      await write;
    });
    expect(list.mock.calls.map(([q]) => q.page)).toEqual([1, 2, 1, 1]);
    expect(result.current.filesTotal).toBe(op === 'upload' ? 12 : 11);
    expect(result.current.files[0]).toMatchObject(
      op === 'upload' ? { name: 'new.json' } : { ...file, disabled: true }
    );
  });

  it.each([false, true])('protects an in-flight return query, leave again: %s', async (leave) => {
    const status = deferred<{ status: string; disabled: boolean }>();
    vi.spyOn(authFilesApi, 'setStatus').mockReturnValue(status.promise);
    const file = { name: 'one.json', type: 'codex', disabled: false };
    const reading = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [file] })
      .mockReturnValueOnce(reading.promise)
      .mockResolvedValue({ files: [{ ...file, disabled: true }] });
    const { result, rerender } = renderHook((page: number) => usePage(page), { initialProps: 1 });
    await act(() => result.current.loadFiles());
    let write!: Promise<void>;
    act(() => {
      write = result.current.handleStatusToggle(file, false);
    });
    rerender(2);
    rerender(1);
    let returning!: Promise<void>;
    act(() => {
      returning = result.current.loadFiles();
    });
    await act(async () => {
      status.resolve({ status: 'ok', disabled: true });
    });
    expect(list.mock.calls[1][2]?.aborted).toBe(false);
    if (leave) rerender(2);
    await act(async () => {
      reading.resolve({ files: [{ ...file }] });
      await Promise.all([write, returning]);
    });
    expect(list).toHaveBeenCalledTimes(leave ? 2 : 3);
    if (!leave) expect(result.current.files[0].disabled).toBe(true);
  });

  it('delivers the full archive and partial upload feedback across source changes exactly once', async () => {
    const archive = deferred<Awaited<ReturnType<typeof authFilesApi.downloadArchiveAll>>>();
    const upload = deferred<Awaited<ReturnType<typeof authFilesApi.uploadFiles>>>();
    const pack = vi.spyOn(authFilesApi, 'downloadArchiveAll').mockReturnValue(archive.promise);
    const send = vi.spyOn(authFilesApi, 'uploadFiles').mockReturnValue(upload.promise);
    const download = vi.spyOn(downloads, 'downloadBlob').mockImplementation(() => {});
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [] });
    const { result, rerender } = renderHook((source: 'all' | 'file') => usePage(1, source), {
      initialProps: 'all',
    });
    const event = chooseFiles('first.json', 'last.json');
    let pending!: Promise<void[]>;
    act(() => {
      pending = Promise.all([
        result.current.downloadAllArchive(),
        result.current.downloadAllArchive(),
        result.current.handleFileChange(event),
        result.current.handleFileChange(event),
      ]);
    });
    rerender('file');
    expect(result.current).toMatchObject({ uploading: true, archiveDownloadingAll: true });
    expect(pack).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
    const output = { filename: 'all.zip', blob: new Blob(['fixture']) };
    await act(async () => {
      archive.resolve(output);
      upload.resolve({
        status: 'partial',
        uploaded: 1,
        files: ['first.json'],
        failed: [{ name: 'last.json', error: 'busy' }],
      });
      await pending;
    });
    expect(download).toHaveBeenCalledExactlyOnceWith(output);
    expect(useNotificationStore.getState().notifications.map((item) => item.type)).toEqual([
      'success',
      'warning',
      'error',
    ]);
    expect(event.target.value).toBe('');
    expect(result.current).toMatchObject({ uploading: false, archiveDownloadingAll: false });
    expect(list).not.toHaveBeenCalled();
  });

  it('reports a failed upload even if the source filter changes while awaiting the server', async () => {
    const request = deferred<never>();
    vi.spyOn(authFilesApi, 'uploadFiles').mockReturnValue(request.promise);
    const { result, rerender } = renderHook((source: 'all' | 'file') => usePage(1, source), {
      initialProps: 'all',
    });
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handleFileChange(chooseFiles('sample.json'));
    });
    rerender('file');
    await act(async () => {
      request.reject(new Error('fixture failure'));
      await pending;
    });
    expect(useNotificationStore.getState().notifications).toMatchObject([
      { type: 'error', message: expect.stringContaining('fixture failure') },
    ]);
  });

  it('isolates replacement transfers from old server replies and ignores results after unmount', async () => {
    const oldArchive = deferred<Awaited<ReturnType<typeof authFilesApi.downloadArchiveAll>>>();
    const newArchive = deferred<Awaited<ReturnType<typeof authFilesApi.downloadArchiveAll>>>();
    const oldUpload = deferred<never>();
    const newUpload = deferred<Awaited<ReturnType<typeof authFilesApi.uploadFiles>>>();
    const pack = vi
      .spyOn(authFilesApi, 'downloadArchiveAll')
      .mockReturnValueOnce(oldArchive.promise)
      .mockReturnValue(newArchive.promise);
    const send = vi
      .spyOn(authFilesApi, 'uploadFiles')
      .mockReturnValueOnce(oldUpload.promise)
      .mockReturnValue(newUpload.promise);
    const download = vi.spyOn(downloads, 'downloadBlob').mockImplementation(() => {});
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [] });
    const { result, rerender, unmount } = renderHook(
      (connectionGenerationKey: string) =>
        useAuthFilesData({
          connectionGenerationKey,
          active: false,
          refreshKeyStats,
          listParams: { page: 1, pageSize: 10 },
        }),
      { initialProps: 'first' }
    );
    const start = () =>
      Promise.all([
        result.current.downloadAllArchive(),
        result.current.handleFileChange(chooseFiles('sample.json')),
      ]);
    let previous!: Promise<void[]>;
    let next!: Promise<void[]>;
    act(() => {
      previous = start();
    });
    rerender('second');
    rerender('first');
    expect(result.current).toMatchObject({ uploading: false, archiveDownloadingAll: false });
    act(() => {
      next = start();
    });
    await act(async () => {
      oldArchive.resolve({ filename: 'old.zip', blob: new Blob() });
      oldUpload.reject(new Error('obsolete'));
      await previous;
    });
    expect(pack).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ uploading: true, archiveDownloadingAll: true });
    unmount();
    newArchive.resolve({ filename: 'new.zip', blob: new Blob() });
    newUpload.resolve({ status: 'ok', uploaded: 1, files: ['sample.json'], failed: [] });
    await next;
    expect(download).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });

  it('uploads only JSON files, reloads on partial success and clears the input', async () => {
    const first = new File(['{}'], 'first.json');
    const last = new File(['{}'], 'last.json');
    const input = document.createElement('input');
    input.value = 'chosen';
    Object.defineProperty(input, 'files', {
      value: [first, new File(['text'], 'ignored.txt'), last],
    });
    const upload = vi.spyOn(authFilesApi, 'uploadFiles').mockResolvedValue({
      status: 'partial',
      uploaded: 1,
      files: [first.name],
      failed: [{ name: last.name, error: 'busy' }],
    });
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValue({ files: [{ name: first.name }] });
    const { result } = renderHook(() => usePage(1));
    await act(() =>
      result.current.handleFileChange({ target: input } as ChangeEvent<HTMLInputElement>)
    );
    expect(upload).toHaveBeenCalledExactlyOnceWith([first, last]);
    expect(list).toHaveBeenCalledOnce();
    expect(input.value).toBe('');
    expect(result.current.uploading).toBe(false);
    expect(useNotificationStore.getState().notifications.map((item) => item.type)).toEqual([
      'error',
      'warning',
      'error',
    ]);
  });

  it('excludes API entries from archives and suppresses late downloads on source change', async () => {
    const request = deferred<{ filename: string; blob: Blob }>();
    const archive = vi
      .spyOn(authFilesApi, 'downloadArchiveByNames')
      .mockReturnValue(request.promise);
    const download = vi.spyOn(downloads, 'downloadBlob').mockImplementation(() => {});
    vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({
      files: [
        { name: 'api', config_ref: { id: 'id', kind: 'codex', revision: 'v1' } },
        { name: 'local.json' },
      ],
    });
    const { result, rerender } = renderHook((source: 'all' | 'file') => usePage(1, source), {
      initialProps: 'all',
    });
    await act(() => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.batchArchiveDownload(['api', ' local.json ', 'local.json']);
    });
    expect(archive).toHaveBeenCalledExactlyOnceWith(['local.json']);
    expect(result.current.archiveDownloadingSelected).toBe(true);
    rerender('file');
    await act(async () => {
      request.resolve({ filename: 'files.zip', blob: new Blob() });
      await pending;
    });
    expect(download).not.toHaveBeenCalled();
    expect(result.current.archiveDownloadingSelected).toBe(false);
  });

  it('keeps a late cooldown confirmation from changing the new selection', async () => {
    const clear = vi.spyOn(authFilesApi, 'clearSelectedCooldowns').mockResolvedValue({
      status: 'ok',
      matched: 1,
      updated: 1,
      missing: [],
    });
    const { result, rerender } = renderHook((source: 'all' | 'file') => usePage(1, source), {
      initialProps: 'all',
    });
    act(() => result.current.clearSelectedCooldowns(['old.json']));
    const confirm = useNotificationStore.getState().confirmation.options;
    expect(confirm).toBeTruthy();
    rerender('file');
    act(() => result.current.toggleSelect('new.json'));
    await act(async () => {
      await confirm?.onConfirm();
    });
    expect(clear).not.toHaveBeenCalled();
    expect(refreshKeyStats).not.toHaveBeenCalled();
    expect(result.current.selectedFiles).toEqual(new Set(['new.json']));
  });
});
