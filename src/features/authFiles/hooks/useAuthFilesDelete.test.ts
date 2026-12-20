import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { providerCredentialsApi } from '@/features/providerCredentials/api';
import { authFilesApi, type AuthFileBatchDeleteResult } from '@/services/api/authFiles';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { useAuthFilesData } from './useAuthFilesData';

const source: AuthFileItem = {
  name: 'parent.json',
  type: 'codex',
  dependent_count: 2,
  dependent_names: ['z.json', 'a.json', 'z.json'],
};
const child = { name: 'a.json', type: 'chatgpt-web' };
const refreshKeyStats = async () => {};
const filters = () => ({
  filter: 'all',
  recoveryState: 'all',
  enabledOnly: false,
  disabledOnly: false,
  problemOnly: false,
  onResetFilterToAll: vi.fn(),
  onResetRecoveryState: vi.fn(),
  onResetEnabledOnly: vi.fn(),
  onResetDisabledOnly: vi.fn(),
  onResetProblemOnly: vi.fn(),
});

function confirmation() {
  const options = useNotificationStore.getState().confirmation.options;
  if (!options) throw new Error('Expected confirmation');
  return options.onConfirm;
}

beforeEach(() => {
  useNotificationStore.getState().clearAll();
  useNotificationStore.getState().hideConfirmation();
});

describe('credential deletion', () => {
  it('counts unselected dependents, locks the dialog during submission, and removes only confirmed names', async () => {
    let finish!: (result: AuthFileBatchDeleteResult) => void;
    const deletion = new Promise<AuthFileBatchDeleteResult>((resolve) => {
      finish = resolve;
    });
    const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockReturnValue(deletion);
    vi.spyOn(authFilesApi, 'list')
      .mockResolvedValueOnce({ files: [source, child] })
      .mockRejectedValue(new Error('reload failed'));
    const { result } = renderHook(() => useAuthFilesData({ active: false, refreshKeyStats }));
    await act(() => result.current.loadFiles());
    act(() => {
      result.current.replaceSelection([source.name, child.name, 'other-page.json']);
      result.current.batchDelete([source.name, ' a.json ', child.name, '']);
    });
    expect(result.current.dependencyDelete).toMatchObject({
      open: true,
      names: [source.name, child.name],
      sourceCount: 1,
      dependentCount: 2,
      dependentNames: ['a.json', 'z.json'],
      retainedCount: 1,
      unselectedDependents: 1,
    });

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.confirmDependencyDelete('retain');
      void result.current.confirmDependencyDelete('cascade');
      result.current.closeDependencyDelete();
    });
    expect(result.current.dependencyDelete).toMatchObject({ open: true, submitting: true });
    expect(remove).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith([source.name, child.name], 'retain');
    await act(async () => {
      finish({
        status: 'partial',
        deleted: 1,
        files: [child.name],
        retained: 0,
        retainedFiles: [],
        failed: [{ name: source.name, error: 'busy' }],
      });
      await pending;
    });
    expect(result.current.files).toEqual([source]);
    expect(result.current.selectedFiles).toEqual(new Set([source.name, 'other-page.json']));
    expect(result.current.dependencyDelete.open).toBe(false);
    expect(result.current.error).toBe('reload failed');
  });

  it('keeps a failed dependency request retryable and discards the dialog after a scope change', async () => {
    const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockRejectedValue(new Error('busy'));
    const { result, rerender } = renderHook(
      (connectionGenerationKey: string) =>
        useAuthFilesData({
          active: false,
          refreshKeyStats,
          operationFiles: [source],
          connectionGenerationKey,
        }),
      { initialProps: 'one' }
    );
    act(() => result.current.handleDelete(source.name));
    await act(() => result.current.confirmDependencyDelete('cascade'));
    expect(result.current.dependencyDelete).toMatchObject({ open: true, submitting: false });
    expect(result.current.deleting).toBeNull();
    const retry = result.current.confirmDependencyDelete;
    rerender('two');
    expect(result.current.dependencyDelete).toMatchObject({ open: false, names: [] });
    await act(() => retry('cascade'));
    expect(remove).toHaveBeenCalledOnce();
  });

  it('never applies a confirmation from a previous query, even after switching back', async () => {
    const removeAll = vi.spyOn(authFilesApi, 'deleteAll').mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      (page: number) =>
        useAuthFilesData({
          active: false,
          refreshKeyStats,
          listParams: { page, pageSize: 10 },
        }),
      { initialProps: 1 }
    );
    await act(() => result.current.handleDeleteAll(filters()));
    const confirm = confirmation();
    rerender(2);
    rerender(1);
    await act(async () => {
      await confirm();
    });
    expect(removeAll).not.toHaveBeenCalled();
  });

  it('reads back an already confirmed deletion after a page round trip', async () => {
    let complete!: () => void;
    const remove = vi.spyOn(authFilesApi, 'deleteAll').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        })
    );
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [child] })
      .mockResolvedValueOnce({ files: [{ ...child }] })
      .mockResolvedValue({ files: [] });
    const { result, rerender } = renderHook(
      (page: number) =>
        useAuthFilesData({ active: false, refreshKeyStats, listParams: { page, pageSize: 10 } }),
      { initialProps: 1 }
    );
    await act(() => result.current.loadFiles());
    act(() => result.current.toggleSelect(child.name));
    await act(() => result.current.handleDeleteAll(filters()));
    let done: void | Promise<void>;
    act(() => {
      done = confirmation()();
    });
    rerender(2);
    rerender(1);
    await act(() => result.current.loadFiles());
    await act(async () => {
      complete();
      await done;
    });
    expect(list).toHaveBeenCalledTimes(3);
    expect(remove).toHaveBeenCalledOnce();
    expect(result.current.files).toEqual([]);
    expect(result.current.selectionCount).toBe(0);
  });

  it.each([
    { replaced: false, failure: false },
    { replaced: true, failure: false },
    { replaced: false, failure: true },
    { replaced: true, failure: true },
  ])(
    'reconciles partial deletion on return, replacement $replaced, readback failure $failure',
    async ({ replaced, failure }) => {
      const picked = { name: 'one.json', type: 'codex', credential_uid: 'initial' };
      const survivor = { name: 'keep.json', type: 'codex' };
      const replacement = { ...picked, credential_uid: 'new' };
      let complete!: (result: AuthFileBatchDeleteResult) => void;
      const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockImplementation(
        () =>
          new Promise<AuthFileBatchDeleteResult>((resolve) => {
            complete = resolve;
          })
      );
      const list = vi
        .spyOn(authFilesApi, 'listPaged')
        .mockResolvedValue({ files: [picked, survivor] });
      const { result, rerender } = renderHook(
        (page: number) =>
          useAuthFilesData({ active: false, refreshKeyStats, listParams: { page, pageSize: 10 } }),
        { initialProps: 1 }
      );
      await act(() => result.current.loadFiles());
      act(() => result.current.selectAllVisible(result.current.files));
      const options = { ...filters(), filter: 'codex' };
      await act(() => result.current.handleDeleteAll(options));
      let done: void | Promise<void>;
      act(() => {
        done = confirmation()();
      });
      rerender(2);
      act(() => result.current.toggleSelect('later.json'));
      rerender(1);
      if (failure && replaced) list.mockResolvedValueOnce({ files: [survivor, replacement] });
      await act(() => result.current.loadFiles());
      const files = replaced ? [survivor, replacement] : [survivor];
      if (failure) list.mockRejectedValueOnce(new Error('readback failed'));
      else list.mockResolvedValue({ files });
      await act(async () => {
        complete({
          status: 'partial',
          deleted: 1,
          files: [picked.name],
          retained: 0,
          retainedFiles: [],
          failed: [{ name: survivor.name, error: 'refused' }],
        });
        await done;
      });
      expect(remove).toHaveBeenCalledOnce();
      expect(result.current.files).toEqual(files);
      expect(result.current.error).toBe(failure ? 'readback failed' : '');
      expect(result.current.selectedFiles).toEqual(
        new Set([...files.map((f) => f.name), 'later.json'])
      );
      expect(useNotificationStore.getState().notifications.map((n) => n.type)).toEqual(['warning']);
      expect(options.onResetFilterToAll).not.toHaveBeenCalled();
    }
  );

  it.each(['success', 'conflict', 'replacement'])(
    'matches an off-page API target by revision after a failed readback: %s',
    async (mode) => {
      const targets = Array.from(
        { length: 21 },
        (_, i): AuthFileItem => ({
          name: 'api-' + i,
          type: 'codex',
          entry_kind: 'api',
          config_ref: { kind: 'codex', id: 'channel-' + i, revision: 'initial' },
        })
      );
      const last = targets[20];
      const current = {
        ...last,
        id: last.name,
        auth_index: 'index-21',
        config_ref: {
          ...last.config_ref!,
          revision: mode === 'replacement' ? 'new' : 'initial',
        },
      };
      let complete!: () => void;
      const waiting = new Promise<void>((resolve) => {
        complete = resolve;
      });
      const remove = vi.spyOn(providerCredentialsApi, 'remove').mockImplementation(async (ref) => {
        if (ref.id === last.config_ref!.id) {
          await waiting;
          if (mode === 'conflict') throw new Error('conflict');
        }
        return {};
      });
      vi.spyOn(authFilesApi, 'listPaged')
        .mockResolvedValueOnce({ files: targets.slice(0, 20), total: targets.length })
        .mockResolvedValueOnce({ files: [current], total: 1 })
        .mockRejectedValueOnce(new Error('readback failed'));
      const { result, rerender } = renderHook(
        (page: number) =>
          useAuthFilesData({
            active: false,
            refreshKeyStats,
            listParams: { page, pageSize: 20, source: 'api', includeConfig: true },
            resolveFilteredFiles: async () => targets,
          }),
        { initialProps: 1 }
      );
      await act(() => result.current.loadFiles());
      await act(() => result.current.handleDeleteAll({ ...filters(), filteredResult: true }));
      let done: void | Promise<void>;
      await act(async () => {
        done = confirmation()();
      });
      expect(remove).toHaveBeenCalledTimes(21);
      rerender(2);
      rerender(1);
      await act(() => result.current.loadFiles());
      await act(async () => {
        complete();
        await done;
      });
      expect(result.current.files).toEqual(mode === 'success' ? [] : [current]);
      expect(result.current.error).toBe('readback failed');
    }
  );

  it('invalidates a queued status target immediately when deletion succeeds but reloading fails', async () => {
    const files = Array.from({ length: 5 }, (_, index) => ({
      name: index + '.json',
      type: 'codex',
    }));
    const last = files[4].name;
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const toggle = vi.spyOn(authFilesApi, 'setStatus').mockImplementation(async () => {
      await wait;
      return { status: 'ok', disabled: true };
    });
    vi.spyOn(authFilesApi, 'deleteFiles').mockResolvedValue({
      status: 'ok',
      deleted: 1,
      files: [last],
      retained: 0,
      retainedFiles: [],
      failed: [],
    });
    vi.spyOn(authFilesApi, 'list')
      .mockResolvedValueOnce({ files })
      .mockRejectedValue(new Error('refresh failed'));
    const { result } = renderHook(() => useAuthFilesData({ active: false, refreshKeyStats }));
    await act(() => result.current.loadFiles());
    let batch!: Promise<void>;
    act(() => {
      batch = result.current.batchSetStatus(
        files.map((file) => file.name),
        false
      );
      result.current.handleDelete(last);
    });
    expect(toggle).toHaveBeenCalledTimes(4);
    await act(async () => {
      await confirmation()();
    });
    await act(async () => {
      release();
      await batch;
    });
    expect(toggle).toHaveBeenCalledTimes(4);
    expect(result.current.files.map((file) => file.name)).not.toContain(last);
    expect(result.current.statusUpdating).toEqual({});
  });

  it.each(['all', 'partial', 'cascade'])(
    'keeps the server-confirmed %s result on read failure',
    async (mode) => {
      const initial = { name: 'initial.json', type: 'codex' };
      const offPage = { name: 'off-page.json', type: 'codex' };
      const survivor = { name: 'keep.json', type: 'codex' };
      const runtime = { name: 'memory', type: 'codex', runtime_only: true };
      const partial = mode === 'partial';
      const response: AuthFileBatchDeleteResult = {
        status: partial ? 'partial' : 'ok',
        deleted: 2,
        files: [initial.name, offPage.name],
        retained: 0,
        retainedFiles: [],
        failed: partial ? [{ name: survivor.name, error: 'refused' }] : [],
      };
      let complete!: () => void;
      const pending = new Promise<void>((resolve) => {
        complete = resolve;
      });
      const api =
        mode === 'cascade'
          ? vi.spyOn(authFilesApi, 'deleteFiles').mockImplementation(async () => {
              await pending;
              return response;
            })
          : vi.spyOn(authFilesApi, 'deleteAll').mockImplementation(async () => {
              await pending;
              return response;
            });
      const remaining = partial ? [survivor, runtime] : [runtime];
      vi.spyOn(authFilesApi, 'listPaged')
        .mockResolvedValueOnce({ files: [initial] })
        .mockResolvedValueOnce({ files: [offPage, ...remaining] })
        .mockRejectedValueOnce(new Error('unavailable'));
      const { result, rerender } = renderHook(
        (page: number) =>
          useAuthFilesData({ active: false, refreshKeyStats, listParams: { page, pageSize: 10 } }),
        { initialProps: 1 }
      );
      await act(() => result.current.loadFiles());
      if (mode === 'cascade') act(() => result.current.handleDelete(initial.name));
      else await act(() => result.current.handleDeleteAll(filters()));
      let done: void | Promise<void>;
      act(() => {
        done = confirmation()();
      });
      rerender(2);
      rerender(1);
      await act(() => result.current.loadFiles());
      await act(async () => {
        complete();
        await done;
      });
      expect(api).toHaveBeenCalledOnce();
      expect(result.current.files).toEqual(remaining);
      expect(result.current.error).toBe('unavailable');
      expect(useNotificationStore.getState().notifications.map((n) => n.type)).toEqual([
        partial ? 'warning' : 'success',
      ]);
    }
  );

  it.each([
    'same',
    'pending',
    'replacement',
    'otherSource',
    'viaSource',
    'viaSourcePending',
    'viaServer',
    'includeConfig',
  ] as const)('reconciles one confirmed deletion on another filter: %s', async (mode) => {
    const first = { name: 'first.json', type: 'codex', credential_uid: 'one' };
    const current = mode === 'replacement' ? { ...first, credential_uid: 'new' } : { ...first };
    let deleted!: () => void;
    let loaded!: () => void;
    const writing = new Promise<void>((resolve) => {
      deleted = resolve;
    });
    const reading = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockImplementation(async () => {
      await writing;
      return {
        status: 'ok',
        files: [first.name],
        deleted: 1,
        retained: 0,
        retainedFiles: [],
        failed: [],
      };
    });
    const list = vi
      .spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({ files: [first, child] })
      .mockImplementationOnce(async () => {
        await reading;
        return { files: [current] };
      });
    const { result, rerender } = renderHook(
      (step: number) =>
        useAuthFilesData({
          active: false,
          refreshKeyStats,
          connectionGenerationKey: step === 1 && mode === 'viaServer' ? 'B' : 'A',
          listParams: {
            page: 1,
            pageSize: 20,
            provider: step === 2 ? 'codex' : 'all',
            includeConfig: step === 2 && mode === 'includeConfig',
            source: step === 1 || (step === 2 && mode === 'otherSource') ? 'all' : 'file',
          },
        }),
      { initialProps: 0 }
    );
    await act(() => result.current.loadFiles());
    act(() => result.current.handleDelete(first.name));
    let done: void | Promise<void>;
    act(() => {
      done = confirmation()();
    });
    if (mode.startsWith('via')) rerender(1);
    rerender(2);
    let currentRead!: Promise<void>;
    act(() => {
      currentRead = result.current.loadFiles();
    });
    const waitForRead = mode === 'pending' || mode === 'viaSourcePending';
    if (waitForRead) await act(async () => deleted());
    await act(async () => {
      loaded();
      await currentRead;
      if (!waitForRead) deleted();
      await done;
    });
    expect(remove).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(2);
    expect(list.mock.calls[1][2]?.aborted).toBe(false);
    const isolated = mode === 'otherSource' || mode === 'viaServer' || mode === 'includeConfig';
    const keep = mode === 'replacement' || isolated;
    expect(result.current.files).toEqual(keep ? [current] : []);
    expect(useNotificationStore.getState().notifications.map((n) => n.type)).toEqual(
      isolated ? [] : ['success']
    );
  });

  it('retains runtime rows after unfiltered deletion until a subsequent successful reload', async () => {
    const runtime = { name: 'in-memory', runtimeOnly: true };
    vi.spyOn(authFilesApi, 'list')
      .mockResolvedValueOnce({ files: [runtime, child] })
      .mockRejectedValue(new Error('offline'));
    vi.spyOn(authFilesApi, 'deleteAll').mockResolvedValue(undefined);
    const { result } = renderHook(() => useAuthFilesData({ active: false, refreshKeyStats }));
    await act(() => result.current.loadFiles());
    act(() => result.current.toggleSelect(child.name));
    await act(() => result.current.handleDeleteAll(filters()));
    await act(async () => {
      await confirmation()();
    });
    expect(result.current.files).toEqual([runtime]);
    expect(result.current.selectionCount).toBe(0);
    expect(result.current.deletingAll).toBe(false);
  });
});
