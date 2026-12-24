import { useCredentialTask } from './useCredentialTask';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { apiClient } from '@/services/api/client';
import { authFilesApi, chatGptWebApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import {
  deleteCredentialEntries,
  patchCredentialEntries,
} from '@/features/providerCredentials/operations';
import type { AuthFileItem } from '@/types';
import { useAuthFilesBatchSettings } from './useAuthFilesBatchSettings';
import { useAuthFilesOauth } from './useAuthFilesOauth';

const file = { name: 'file.json', type: 'codex' };
const other: AuthFileItem = {
  name: 'channel',
  config_ref: { id: 'ref', kind: 'codex', revision: 'r1' },
};
const session = (generation: number) => ({
  apiBase: 'https://fixture.invalid',
  managementKey: 'test',
  generation,
  timeout: 1000,
});
let generation = 1;
beforeEach(() => {
  generation = 1;
  vi.spyOn(apiClient, 'captureConnection').mockImplementation(() => session(generation));
});
afterEach(() => {
  vi.restoreAllMocks();
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.getState().clearAll();
});

it('a changed connection stops the API credential part of a mixed delete or patch', async () => {
  const remove = vi.spyOn(providerCredentialsApi, 'remove').mockResolvedValue({});
  const save = vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  vi.spyOn(authFilesApi, 'deleteFiles').mockImplementation(async () => {
    generation++;
    return {
      status: 'ok',
      files: [file.name],
      deleted: 1,
      retained: 0,
      retainedFiles: [],
      failed: [],
    };
  });
  vi.spyOn(authFilesApi, 'patchFieldsBatch').mockImplementation(async () => {
    generation++;
    return { status: 'ok', files: [file.name], matched: 1, updated: 1, failed: [] };
  });
  const names = [file.name, other.name];
  await expect(deleteCredentialEntries(names, [file, other])).rejects.toMatchObject({
    name: 'AbortError',
  });
  await expect(patchCredentialEntries(names, [file, other], { priority: 5 })).rejects.toMatchObject(
    { name: 'AbortError' }
  );
  expect(remove).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('batch click reuse and unmount cannot dispatch a second write or a followup', async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockImplementation(async () => {
    await pending;
    return { status: 'ok', files: [file.name], matched: 1, updated: 1, failed: [] };
  });
  const next = vi
    .spyOn(chatGptWebApi, 'startConversionTask')
    .mockRejectedValue(new Error('unexpected'));
  const actions = {
    files: [file],
    loadFiles: vi.fn().mockResolvedValue(undefined),
    replaceSelection: vi.fn(),
    deselectAll: vi.fn(),
    disableControls: false,
  };
  const { result, unmount } = renderHook(() => useAuthFilesBatchSettings(actions));
  act(() => result.current.openBatchSettings([file.name]));
  act(() => result.current.handleBatchSettingsChange('priority', '1'));
  act(() => result.current.handleBatchSettingsChange('createChatGptWebCopy', 'true'));
  let save!: Promise<unknown>;
  act(() => {
    save = Promise.all([result.current.saveBatchSettings(), result.current.saveBatchSettings()]);
  });
  unmount();
  finish();
  await save;
  expect(next).not.toHaveBeenCalled();
  expect(patch).toHaveBeenCalledOnce();
  expect(actions.loadFiles).not.toHaveBeenCalled();
});

it('a confirmation held across a connection change cannot delete a mapping', async () => {
  const remove = vi.spyOn(authFilesApi, 'deleteOauthModelAlias').mockResolvedValue(undefined);
  vi.spyOn(authFilesApi, 'getOauthModelAlias').mockResolvedValue({});
  const { result } = renderHook(() => useAuthFilesOauth({ viewMode: 'list', files: [] }));
  act(() => result.current.deleteModelAlias('codex'));
  const dialog = useNotificationStore.getState().confirmation.options!;
  generation++;
  await act(async () => dialog.onConfirm());
  expect(remove).not.toHaveBeenCalled();
});
it('a stale OAuth list cannot override newer data', async () => {
  let done!: (data: Record<string, string[]>) => void;
  vi.spyOn(authFilesApi, 'getOauthExcludedModels')
    .mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      })
    )
    .mockResolvedValueOnce({ codex: ['new'] });
  const { result } = renderHook(() => useAuthFilesOauth({ viewMode: 'list', files: [] }));
  await act(async () => {
    const first = result.current.loadExcluded();
    await result.current.loadExcluded();
    done({ codex: ['old'] });
    await first;
  });
  expect(result.current.excluded).toEqual({ codex: ['new'] });
});

it.each([403, 409, 429, 500])('does not replace all exclusions on status %i', async (status) => {
  const remove = vi.spyOn(authFilesApi, 'deleteOauthExcludedEntry').mockRejectedValue({ status });
  const get = vi
    .spyOn(authFilesApi, 'getOauthExcludedModels')
    .mockResolvedValue({ codex: ['a'], gemini: ['keep'] });
  const replace = vi.spyOn(authFilesApi, 'replaceOauthExcludedModels').mockResolvedValue({});
  const { result } = renderHook(() => useAuthFilesOauth({ viewMode: 'list', files: [] }));
  act(() => result.current.deleteExcluded('codex'));
  await act(async () => useNotificationStore.getState().confirmation.options!.onConfirm());
  expect(remove).toHaveBeenCalledExactlyOnceWith('codex');
  expect(get).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});
it('keeps the legacy exclusion fallback on its original connection', async () => {
  vi.spyOn(authFilesApi, 'deleteOauthExcludedEntry').mockRejectedValue({ status: 405 });
  vi.spyOn(authFilesApi, 'getOauthExcludedModels').mockResolvedValue({
    codex: ['a'],
    gemini: ['keep'],
  });
  const replace = vi.spyOn(authFilesApi, 'replaceOauthExcludedModels').mockResolvedValue({});
  const { result } = renderHook(() => useAuthFilesOauth({ viewMode: 'list', files: [] }));
  act(() => result.current.deleteExcluded('codex'));
  await act(async () => useNotificationStore.getState().confirmation.options!.onConfirm());
  expect(replace).toHaveBeenCalledExactlyOnceWith({ gemini: ['keep'] });
});

it('a cancellation retires the in-flight read and a second cancel does not submit again', async () => {
  const task = { id: 'sample', state: 'running' };
  let finish!: (v: typeof task) => void;
  const read = vi.fn(
    (_id: string, _signal: AbortSignal) =>
      new Promise<typeof task>((resolve) => {
        finish = resolve;
      })
  );
  const canceled = { ...task, state: 'canceled' };
  const requestCancel = vi.fn().mockResolvedValue(canceled);
  const onTask = vi.fn();
  const { result } = renderHook(() =>
    useCredentialTask({
      task,
      terminal: false,
      cancelRequested: false,
      prefix: 'auth_files.chatgpt_web_conversion',
      read,
      requestCancel,
      onTask,
      onUnavailable: vi.fn(),
      isCurrent: () => true,
    })
  );
  let refresh!: Promise<void>;
  act(() => {
    refresh = result.current.refresh();
  });
  await act(async () => {
    await Promise.all([result.current.cancel(), result.current.cancel()]);
  });
  await act(async () => {
    finish(task);
    await refresh;
  });
  expect(read.mock.calls[0][1].aborted).toBe(true);
  expect(requestCancel).toHaveBeenCalledOnce();
  expect(onTask).toHaveBeenCalledExactlyOnceWith(canceled);
  expect(result.current.refreshing || result.current.canceling).toBe(false);
});

it('polls through rerenders but never overlaps reads or updates an old task', async () => {
  vi.useFakeTimers();
  try {
    const read = vi.fn((id: string) => Promise.resolve({ id }));
    const onTask = vi.fn();
    let finish!: (v: { id: string }) => void;
    read.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      })
    );
    const { rerender, unmount } = renderHook(
      (id: string) =>
        useCredentialTask({
          task: { id },
          terminal: false,
          cancelRequested: false,
          prefix: 'auth_files.chatgpt_web_conversion',
          read: (taskId) => read(taskId),
          requestCancel: vi.fn(),
          onTask,
          onUnavailable: vi.fn(),
          isCurrent: () => true,
        }),
      { initialProps: 'first' }
    );
    await act(async () => vi.advanceTimersByTimeAsync(1200).then(() => {}));
    rerender('first');
    await act(async () => vi.advanceTimersByTimeAsync(300).then(() => {}));
    expect(read).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(9000).then(() => {}));
    expect(read).toHaveBeenCalledOnce();
    rerender('second');
    await act(async () => finish({ id: 'first' }));
    expect(onTask).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1500).then(() => {}));
    expect(onTask).toHaveBeenCalledExactlyOnceWith({ id: 'second' });
    unmount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('blocks a legacy DELETE fallback if switching servers during the initial PATCH', async () => {
  const patch = vi.spyOn(apiClient, 'patch').mockImplementation(async () => {
    generation++;
    throw Object.assign(new Error('legacy'), { status: 405 });
  });
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({});
  await expect(authFilesApi.deleteOauthModelAlias('codex')).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(patch).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
});

it.each(['auth_files.chatgpt_web_conversion', 'auth_files.codex_identity'] as const)(
  'stops watching a retired %s task after a transient error',
  async (prefix) => {
    const missing = vi.fn();
    const read = vi
      .fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockRejectedValueOnce({ status: 404 });
    const onTask = vi.fn();
    const view = renderHook(() =>
      useCredentialTask({
        task: { id: 'fixture' },
        terminal: false,
        cancelRequested: false,
        prefix,
        read,
        requestCancel: vi.fn(),
        onTask,
        onUnavailable: missing,
        isCurrent: () => true,
      })
    );
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(missing).not.toHaveBeenCalled();
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(missing).toHaveBeenCalledOnce();
    expect(onTask).not.toHaveBeenCalled();
    view.unmount();
  }
);
