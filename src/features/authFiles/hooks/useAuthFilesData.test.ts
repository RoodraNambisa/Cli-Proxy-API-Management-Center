import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authFilesApi } from '@/services/api/authFiles';
import type { AuthFileItem, AuthFilesResponse } from '@/types';
import { useAuthFilesData } from './useAuthFilesData';

const sample = (name: string): AuthFileItem => ({ name, type: 'codex', disabled: false });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function usePage(page: number, connection = 'first') {
  return useAuthFilesData({
    active: false,
    connectionGenerationKey: connection,
    refreshKeyStats: async () => {},
    listParams: { page, pageSize: 20, source: 'all' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('credential list mutations', () => {
  it('ignores stale per-file replies across server changes and coalesces immediate clicks', async () => {
    const previous = deferred<Awaited<ReturnType<typeof authFilesApi.setStatus>>>();
    const file = sample('same.json');
    const list = vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [file] });
    const setStatus = vi.spyOn(authFilesApi, 'setStatus').mockReturnValue(previous.promise);
    const { result, rerender } = renderHook((server: string) => usePage(1, server), {
      initialProps: 'one',
    });
    await act(async () => result.current.loadFiles());
    act(() => {
      void result.current.handleStatusToggle(file, false);
      void result.current.handleStatusToggle(file, false);
    });
    expect(setStatus).toHaveBeenCalledTimes(1);
    rerender('two');
    await act(async () => result.current.loadFiles());
    await act(async () => previous.resolve({ status: 'ok', disabled: true }));
    expect(list).toHaveBeenCalledTimes(2);
    expect(result.current.files[0].disabled).toBe(false);
    expect(result.current.statusUpdating[file.name]).toBeUndefined();
  });

  it('never rolls back a replacement record or changes a blocked status in bulk', async () => {
    const first = { ...sample('a.json'), credential_uid: 'a1' };
    const replacement = { ...first, credential_uid: 'a2', disabled: true };
    const blocked: AuthFileItem[] = [
      { ...sample('blocked.json'), capabilities: { toggle: false } },
      { ...sample('no-ref'), entry_kind: 'api' as const },
      {
        ...sample('read-only'),
        config_ref: { kind: 'codex' as const, id: 'b', revision: '1' },
        capabilities: { edit: false },
      },
    ];
    const pending = deferred<void>();
    const update = vi.spyOn(authFilesApi, 'setStatus').mockImplementation(async () => {
      await pending.promise;
      throw new Error('rejected');
    });
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValue({ files: [first, ...blocked] });
    const { result } = renderHook(() => usePage(1));
    await act(async () => result.current.loadFiles());
    await act(async () =>
      result.current.batchSetStatus(
        blocked.map((f) => f.name),
        false
      )
    );
    expect(update).not.toHaveBeenCalled();
    let task!: Promise<void>;
    act(() => {
      task = result.current.handleStatusToggle(first, false);
    });
    list.mockResolvedValue({ files: [replacement] });
    await act(async () => result.current.loadFiles());
    await act(async () => {
      pending.resolve();
      await task;
    });
    expect(result.current.files).toEqual([replacement]);
  });

  it('does not let a previous page refresh abort the current request or leave the list loading', async () => {
    const status = deferred<Awaited<ReturnType<typeof authFilesApi.setStatus>>>();
    const next = deferred<AuthFilesResponse>();
    const first = sample('first.json');
    const second = sample('second.json');
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [first] })
      .mockReturnValueOnce(next.promise);
    vi.spyOn(authFilesApi, 'setStatus').mockReturnValue(status.promise);
    const { result, rerender } = renderHook((page: number) => usePage(page), { initialProps: 1 });
    await act(async () => result.current.loadFiles());
    act(() => result.current.toggleSelect(first.name));
    let mutation!: Promise<void>;
    act(() => {
      mutation = result.current.batchSetStatus([first.name], false);
    });
    rerender(2);
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.loadFiles();
    });
    expect(result.current.files).toEqual([]);
    expect(result.current.loading).toBe(true);
    act(() => result.current.toggleSelect(second.name));
    await act(async () => {
      status.resolve({ status: 'ok', disabled: true });
      await mutation;
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(list.mock.calls[1][2]?.aborted).toBe(false);
    expect(result.current.selectedFiles).toEqual(new Set([second.name]));
    await act(async () => {
      next.resolve({ files: [second] });
      await pending;
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.files).toEqual([second]);
  });

  it('checks identity and permission again when a queued batch item becomes runnable', async () => {
    const files = Array.from({ length: 7 }, (_, i) => ({
      ...sample(i + '.json'),
      disabled: true,
      auth_index: 'index' + i,
      credential_uid: 'old' + i,
    }));
    const gate = deferred<void>();
    const changed = files.map((file, index) =>
      index === 4
        ? { ...file, credential_uid: 'new' }
        : index === 5
          ? { ...file, capabilities: { toggle: false } }
          : { ...file }
    );
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files })
      .mockResolvedValue({ files: changed });
    const update = vi.spyOn(authFilesApi, 'setStatus').mockImplementation(async (_, disabled) => {
      await gate.promise;
      return { status: 'ok', disabled };
    });
    const { result } = renderHook(() => usePage(1));
    await act(async () => result.current.loadFiles());
    let task!: Promise<void>;
    act(() => {
      task = result.current.batchSetStatus(
        files.map((f) => f.name),
        true
      );
    });
    expect(update).toHaveBeenCalledTimes(4);
    await act(async () => result.current.loadFiles({ background: true }));
    await act(async () => {
      gate.resolve();
      await task;
    });
    expect(update.mock.calls.map(([name]) => name)).toEqual([
      '0.json',
      '1.json',
      '2.json',
      '3.json',
      '6.json',
    ]);
    expect(result.current.files[4]).toEqual(changed[4]);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('limits outstanding status requests, skips retained files and rolls back failures', async () => {
    const files = Array.from({ length: 22 }, (_, i) => sample(i + '.json'));
    const retained = { ...sample('retained.json'), retained_for_dependents: true };
    const gate = deferred<void>();
    const reload = deferred<AuthFilesResponse>();
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [...files, retained] })
      .mockReturnValueOnce(reload.promise);
    let outstanding = 0;
    let peak = 0;
    const status = vi
      .spyOn(authFilesApi, 'setStatus')
      .mockImplementation(async (name, disabled) => {
        outstanding++;
        peak = Math.max(outstanding, peak);
        await gate.promise;
        outstanding--;
        if (name === files[0].name) throw new Error('failed');
        return { status: 'ok', disabled };
      });
    const { result } = renderHook(() => usePage(1));
    await act(async () => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.batchSetStatus(
        [...files, files[0], retained].map((f) => f.name),
        false
      );
    });
    expect(status).toHaveBeenCalledTimes(4);
    expect(result.current.files[0].disabled).toBe(true);
    await act(async () => {
      gate.resolve();
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(peak).toBe(4);
    expect(status.mock.calls.map(([name]) => name)).toEqual(files.map((f) => f.name));
    expect(result.current.files[0].disabled).toBe(false);
    expect(result.current.files[1].disabled).toBe(true);
    expect(result.current.files[files.length].disabled).toBe(false);
    await act(async () => {
      reload.resolve({ files });
      await pending;
    });
    expect(result.current.batchStatusUpdating).toBe(false);
    expect(result.current.statusUpdating).toEqual({});
  });

  it('does not start queued status operations on a different connection', async () => {
    const gate = deferred<void>();
    const files = Array.from({ length: 12 }, (_, i) => sample(i + '.json'));
    vi.spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files })
      .mockResolvedValueOnce({ files: [sample('0.json')] });
    const status = vi.spyOn(authFilesApi, 'setStatus').mockImplementation(async () => {
      await gate.promise;
      return { status: 'ok', disabled: true };
    });
    const { result, rerender } = renderHook((connection: string) => usePage(1, connection), {
      initialProps: 'first',
    });
    await act(async () => result.current.loadFiles());
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.batchSetStatus(
        files.map((f) => f.name),
        false
      );
    });
    rerender('second');
    await act(async () => result.current.loadFiles());
    await act(async () => {
      gate.resolve();
      await pending;
    });
    expect(status).toHaveBeenCalledTimes(4);
    expect(result.current.files).toEqual([sample('0.json')]);
  });
});
