import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { authFilesApi, type AuthFileFieldsBatchResult } from '@/services/api/authFiles';
import { proxyIPApi } from '@/services/api/proxyIp';
import { proxyIPDefaults } from '@/features/proxyIp/settings';
import { useNotificationStore } from '@/stores';
import { useAuthFilesPrefixProxyEditor } from './useAuthFilesPrefixProxyEditor';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const file = { name: 'draft.json', type: 'codex' };
const another = { name: 'other.json', type: 'claude' };
const connection = { apiBase: 'fixture', managementKey: '', generation: 1, timeout: 100 };
const notify = vi.fn();
const loadFiles = vi.fn(async () => {});

function renderEditor() {
  return renderHook(() => useAuthFilesPrefixProxyEditor({ disableControls: false, loadFiles }));
}

beforeEach(() => {
  notify.mockClear();
  loadFiles.mockClear();
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(useNotificationStore.getState(), 'showNotification').mockImplementation(notify);
  vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue('{"priority":1,"extra":"original"}');
});

describe('editor draft ownership', () => {
  it('keeps only whitespace edits clean, resets touched fields on source edits and saves the same JSON as the preview', async () => {
    const replace = vi.spyOn(authFilesApi, 'replaceContent').mockResolvedValue({ status: 'ok' });
    const { result } = renderEditor();
    await act(() => result.current.openPrefixProxyEditor(file));
    const raw = '{ "priority": 1, "extra": "original" }\n';
    act(() => result.current.handlePrefixProxyChange('rawText', raw));
    expect(result.current.prefixProxyUpdatedText).toBe(raw);
    expect(result.current.prefixProxyDirty).toBe(false);
    act(() => {
      result.current.handlePrefixProxyChange('headersText', '{"X-Old":"ignored"}');
      result.current.handlePrefixProxyChange('rawText', '{"extra":"next","priority":9}');
      result.current.handlePrefixProxyChange('priority', '0');
    });
    const preview = JSON.parse(result.current.prefixProxyUpdatedText);
    expect(preview).toEqual({ extra: 'next', priority: 0 });
    expect(result.current.prefixProxyEditor?.touchedFields).toEqual(['priority']);
    await act(() => result.current.handlePrefixProxySave());
    expect(replace).toHaveBeenCalledExactlyOnceWith(
      file.name,
      JSON.parse(raw),
      preview,
      connection
    );
    expect(loadFiles).toHaveBeenCalledOnce();
  });

  it('ignores a failed download after switching files and a successful one after closing', async () => {
    let reject!: (reason: Error) => void;
    let resolve!: (value: string) => void;
    vi.mocked(authFilesApi.downloadText)
      .mockReturnValueOnce(
        new Promise((_, fail) => {
          reject = fail;
        })
      )
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        })
      );
    const { result } = renderEditor();
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.openPrefixProxyEditor(file);
    });
    act(() => {
      second = result.current.openPrefixProxyEditor(another);
    });
    await act(async () => {
      reject(new Error('old'));
      await first;
    });
    expect(result.current.prefixProxyEditor).toMatchObject({
      fileName: another.name,
      loading: true,
      error: null,
    });
    await act(() => result.current.openPrefixProxyEditor(another));
    await act(async () => {
      resolve('{"priority":5}');
      await second;
    });
    expect(result.current.prefixProxyEditor).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it.each(['close', 'unmount', 'switch'])(
    'does not write after %s during a region capability check',
    async (action) => {
      let release!: () => void;
      const gate = new Promise<void>((done) => {
        release = done;
      });
      const probe = vi.spyOn(proxyIPApi, 'get').mockImplementation(async () => {
        await gate;
        return {
          capabilities: { credential_region: true },
          legacy: false,
          config: proxyIPDefaults,
        };
      });
      const patch = vi
        .spyOn(authFilesApi, 'patchFieldsBatch')
        .mockRejectedValue(new Error('unexpected patch'));
      const { result, unmount } = renderEditor();
      await act(() => result.current.openPrefixProxyEditor(file));
      act(() => result.current.handlePrefixProxyChange('timeContextText', '{"mode":"proxy"}'));
      let saving!: Promise<void>;
      act(() => {
        saving = result.current.handlePrefixProxySave();
      });
      expect(probe).toHaveBeenCalledExactlyOnceWith(connection);
      expect(result.current.prefixProxyEditor?.saving).toBe(true);
      if (action === 'unmount') unmount();
      if (action === 'close') act(() => result.current.closePrefixProxyEditor());
      if (action === 'switch') await act(() => result.current.openPrefixProxyEditor(another));
      await act(async () => {
        release();
        await saving;
      });
      expect(patch).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
      expect(loadFiles).not.toHaveBeenCalled();
      if (action === 'switch')
        expect(result.current.prefixProxyEditor?.fileName).toBe(another.name);
    }
  );

  it('ends loading without displaying an old download when the connection changes', async () => {
    const { result } = renderEditor();
    await act(async () => {
      const opening = result.current.openPrefixProxyEditor(file);
      vi.mocked(apiClient.captureConnection).mockReturnValue({ ...connection, generation: 2 });
      await opening;
    });
    expect(result.current.prefixProxyEditor).toMatchObject({
      loading: false,
      json: null,
      rawText: '',
      error: 'auth_files.json_connection_changed',
    });
    expect(result.current.prefixProxyDirty).toBe(false);
  });

  it('rejects the old generation even when the endpoint is the same', async () => {
    const patch = vi
      .spyOn(authFilesApi, 'patchFieldsBatch')
      .mockRejectedValue(new Error('unexpected patch'));
    const { result } = renderEditor();
    await act(() => result.current.openPrefixProxyEditor(file));
    act(() => result.current.handlePrefixProxyChange('priority', '3'));
    vi.mocked(apiClient.captureConnection).mockReturnValue({ ...connection, generation: 3 });
    await act(() => result.current.handlePrefixProxySave());
    expect(notify).toHaveBeenCalledExactlyOnceWith('auth_files.json_connection_changed', 'error');
    expect(patch).not.toHaveBeenCalled();
    expect(result.current.prefixProxyDirty).toBe(true);
  });

  it('sends only one synchronous save and never closes a new editor with the old response', async () => {
    let finish!: (value: AuthFileFieldsBatchResult) => void;
    const patch = vi.spyOn(authFilesApi, 'patchFieldsBatch').mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const { result } = renderEditor();
    await act(() => result.current.openPrefixProxyEditor(file));
    act(() => result.current.handlePrefixProxyChange('priority', '2'));
    let saving!: Promise<void>;
    act(() => {
      saving = result.current.handlePrefixProxySave();
      void result.current.handlePrefixProxySave();
    });
    expect(patch).toHaveBeenCalledExactlyOnceWith([file.name], { priority: 2 });
    await act(() => result.current.openPrefixProxyEditor(another));
    await act(async () => {
      finish({ status: 'ok', matched: 1, updated: 1, failed: [], files: [file.name] });
      await saving;
    });
    expect(result.current.prefixProxyEditor).toMatchObject({
      fileName: another.name,
      saving: false,
      priority: '1',
    });
    expect(loadFiles).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
