import { useLayoutEffect, useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { authFilesApi, type AuthFilesListParams } from '@/services/api/authFiles';
import { useAuthFilesData } from '@/features/authFiles/hooks/useAuthFilesData';
import { useAuthFilesServerPageSync } from '@/features/authFiles/hooks/useAuthFilesServerPageSync';
import { useNotificationStore } from '@/stores';

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const params = (page: number): AuthFilesListParams => ({
  page,
  pageSize: 9,
  provider: 'chatgpt-web',
  plan: 'free',
  priority: '0',
  recoveryState: 'manual_recovery_required',
  problemOnly: false,
  enabledOnly: true,
  disabledOnly: false,
  search: 'account*',
  sort: 'priority',
});

describe('auth files server-side pagination', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useNotificationStore.getState().clearAll();
  });

  test('sends all pagination filters and preserves backend order and total', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({
      files: [
        { name: 'z.json', type: 'chatgpt-web' },
        { name: 'a.json', type: 'chatgpt-web' },
      ],
      total: 100,
      pagination: { enabled: true, page: 2, page_size: 9, total_pages: 12 },
      facets: { providers: [], priorities: [], plans: [] },
    });

    const response = await authFilesApi.listPaged(params(2));

    expect(get).toHaveBeenCalledWith(
      '/auth-files',
      expect.objectContaining({
        params: {
          paged: true,
          page: 2,
          page_size: 9,
          provider: 'chatgpt-web',
          plan: 'free',
          priority: '0',
          account_info_recovery_state: 'manual_recovery_required',
          problem_only: false,
          enabled_only: true,
          disabled_only: false,
          search: 'account*',
          sort: 'priority',
        },
      })
    );
    expect(response.files.map((file) => file.name)).toEqual(['z.json', 'a.json']);
    expect(response.total).toBe(100);
    expect(response.pagination?.enabled).toBe(true);
  });

  test('uses filtered batch deletion when only a recovery-state filter is active', async () => {
    const manualRecoveryFile = {
      name: 'manual.json',
      type: 'chatgpt-web',
      account_info_recovery_state: 'manual_recovery_required',
    };
    const healthyFile = {
      name: 'healthy.json',
      type: 'chatgpt-web',
      account_info_recovery_state: 'idle',
    };
    const deleteAll = vi.spyOn(authFilesApi, 'deleteAll').mockResolvedValue(undefined);
    const deleteFiles = vi.spyOn(authFilesApi, 'deleteFiles').mockResolvedValue({
      status: 'ok',
      deleted: 1,
      files: ['manual.json'],
      retained: 0,
      retainedFiles: [],
      failed: [],
    });
    vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({
      files: [healthyFile],
      total: 1,
    });
    const resetRecoveryState = vi.fn();
    const { result } = renderHook(() =>
      useAuthFilesData({
        refreshKeyStats: vi.fn().mockResolvedValue(undefined),
        active: false,
        operationFiles: [manualRecoveryFile, healthyFile],
        resolveFilteredFiles: vi.fn().mockResolvedValue([manualRecoveryFile]),
      })
    );

    await act(async () => {
      await result.current.handleDeleteAll({
        filter: 'all',
        recoveryState: 'manual_recovery_required',
        problemOnly: false,
        enabledOnly: false,
        disabledOnly: false,
        onResetFilterToAll: vi.fn(),
        onResetRecoveryState: resetRecoveryState,
        onResetProblemOnly: vi.fn(),
        onResetEnabledOnly: vi.fn(),
        onResetDisabledOnly: vi.fn(),
      });
    });
    const confirmation = useNotificationStore.getState().confirmation.options;
    expect(confirmation?.message).toBe('auth_files.delete_filtered_result_confirm');

    await act(async () => {
      await confirmation?.onConfirm();
    });

    expect(deleteAll).not.toHaveBeenCalled();
    expect(deleteFiles).toHaveBeenCalledWith(['manual.json']);
    expect(resetRecoveryState).toHaveBeenCalledOnce();
  });

  test.each(['0', '__unset__'])('merges legacy zero filtering without changing connection or cancellation, priority=%s', async (priority) => {
    const connection = apiClient.captureConnection();
    const signal = new AbortController().signal;
    const get = vi.spyOn(apiClient, 'getAtConnection')
      .mockResolvedValueOnce({
        files: [{ name: 'explicit.json', type: 'codex', priority: 0 }], total: 1,
        pagination: { enabled: true, page: 1, page_size: 9, total_pages: 1 },
        facets: { priorities: [{ value: '__unset__', count: 1 }, { value: '0', count: 1 }], providers: [], plans: [] },
      })
      .mockResolvedValueOnce({ files: [
        { name: 'default.json', type: 'codex' }, { name: 'explicit.json', type: 'codex', priority: 0 },
      ] });
    const result = await authFilesApi.listPaged({ ...params(1), priority }, connection, signal);
    expect(get).toHaveBeenNthCalledWith(1, connection, '/auth-files', expect.objectContaining({ signal, params: expect.objectContaining({ priority: '0' }) }));
    expect(get).toHaveBeenNthCalledWith(2, connection, '/auth-files', { signal });
    expect(result.pagination).toBeUndefined();
    expect(result.files.map((file) => file.name)).toEqual(['default.json', 'explicit.json']);
  });

  test('keeps server pagination for a backend whose zero facet already includes defaults', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({
      files: [{ name: 'default.json', type: 'codex' }], total: 2,
      pagination: { enabled: true, page: 1, page_size: 1, total_pages: 2 },
      facets: { priorities: [{ value: '0', count: 2 }], providers: [], plans: [] },
    });
    const result = await authFilesApi.listPaged({ ...params(1), pageSize: 1 });
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.pagination?.enabled).toBe(true);
    expect(result.total).toBe(2);
  });

  test('falls back to a legacy full response when pagination metadata is absent', async () => {
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      files: [
        { name: 'z.json', type: 'codex' },
        { name: 'a.json', type: 'codex' },
      ],
    });

    const response = await authFilesApi.listPaged(params(1));

    expect(response.pagination).toBeUndefined();
    expect(response.total).toBe(2);
    expect(response.files.map((file) => file.name)).toEqual(['a.json', 'z.json']);
  });

  test('keeps cross-page selection when a new page replaces the visible files', async () => {
    vi.spyOn(authFilesApi, 'listPaged')
      .mockResolvedValueOnce({
        files: [{ name: 'page-one.json', type: 'codex' }],
        total: 2,
        pagination: { enabled: true, page: 1, page_size: 1, total_pages: 2 },
      })
      .mockResolvedValueOnce({
        files: [{ name: 'page-two.json', type: 'chatgpt-web' }],
        total: 2,
        pagination: { enabled: true, page: 2, page_size: 1, total_pages: 2 },
      });
    const refreshKeyStats = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ page }) =>
        useAuthFilesData({
          refreshKeyStats,
          active: false,
          connectionGenerationKey: 'connection',
          listParams: { ...params(page), pageSize: 1 },
        }),
      { initialProps: { page: 1 } }
    );

    await act(async () => result.current.loadFiles());
    act(() => result.current.toggleSelect('page-one.json'));
    rerender({ page: 2 });
    await act(async () => result.current.loadFiles());

    expect(result.current.files.map((file) => file.name)).toEqual(['page-two.json']);
    expect(Array.from(result.current.selectedFiles)).toEqual(['page-one.json']);
  });

  test('does not restore the previous response page while requesting the next page', () => {
    const { result, rerender } = renderHook(
      ({ requestedPage, responsePage, responseVersion }) => {
        const [page, setPage] = useState(1);
        useAuthFilesServerPageSync(requestedPage, responsePage, responseVersion, setPage);
        return { page, setPage };
      },
      { initialProps: { requestedPage: 1, responsePage: 1, responseVersion: 1 } }
    );

    act(() => result.current.setPage(2));
    expect(result.current.page).toBe(2);

    rerender({ requestedPage: 2, responsePage: 2, responseVersion: 2 });
    expect(result.current.page).toBe(2);
  });

  test.each([
    [1, 1],
    [9, 2],
  ])('preserves navigation queued while loading page %i resolved to %i', (requested, reply) => {
    const { result } = renderHook(() => {
      const [page, setPage] = useState(requested);
      useAuthFilesServerPageSync(requested, reply, 1, setPage);
      // A visible result can receive input before passive effects have run.
      useLayoutEffect(() => setPage(3), []);
      return page;
    });
    expect(result.current).toBe(3);
  });

  test('does not enqueue redundant, invalid or inactive page corrections', () => {
    const setPage = vi.fn();
    const { rerender } = renderHook(
      ({ request, reply, version }: { request?: number; reply: number; version: number }) =>
        useAuthFilesServerPageSync(request, reply, version, setPage),
      { initialProps: { request: 2, reply: 2, version: 1 } }
    );
    rerender({ request: 2, reply: 1.5, version: 2 });
    rerender({ request: 2, reply: 1, version: 0 });
    rerender({ request: undefined, reply: 1, version: 3 });
    expect(setPage).not.toHaveBeenCalled();
  });

  test('accepts a clamped page from a newly completed backend response', () => {
    const { result, rerender } = renderHook(
      ({ responsePage, responseVersion }) => {
        const [page, setPage] = useState(99);
        useAuthFilesServerPageSync(99, responsePage, responseVersion, setPage);
        return page;
      },
      { initialProps: { responsePage: 99, responseVersion: 1 } }
    );

    rerender({ responsePage: 93, responseVersion: 2 });
    expect(result.current).toBe(93);
  });

  test('clears cross-page selection when the management connection changes', async () => {
    vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({
      files: [{ name: 'selected.json', type: 'codex' }],
      total: 1,
      pagination: { enabled: true, page: 1, page_size: 1, total_pages: 1 },
    });
    const refreshKeyStats = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ connection }) =>
        useAuthFilesData({
          refreshKeyStats,
          active: false,
          connectionGenerationKey: connection,
          listParams: { ...params(1), pageSize: 1 },
        }),
      { initialProps: { connection: 'first' } }
    );

    await act(async () => result.current.loadFiles());
    act(() => result.current.toggleSelect('selected.json'));
    expect(Array.from(result.current.selectedFiles)).toEqual(['selected.json']);

    rerender({ connection: 'second' });
    expect(Array.from(result.current.selectedFiles)).toEqual([]);
  });

  test('ignores a stale page response after the query changes', async () => {
    let resolveFirst: ((value: Awaited<ReturnType<typeof authFilesApi.listPaged>>) => void) | null =
      null;
    let resolveSecond:
      | ((value: Awaited<ReturnType<typeof authFilesApi.listPaged>>) => void)
      | null = null;
    vi.spyOn(authFilesApi, 'listPaged')
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveSecond = resolve)));
    const refreshKeyStats = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ page }) =>
        useAuthFilesData({
          refreshKeyStats,
          active: false,
          connectionGenerationKey: 'connection',
          listParams: { ...params(page), pageSize: 1 },
        }),
      { initialProps: { page: 1 } }
    );

    let firstRequest: Promise<void>;
    await act(async () => {
      firstRequest = result.current.loadFiles();
    });
    rerender({ page: 2 });
    let secondRequest: Promise<void>;
    await act(async () => {
      secondRequest = result.current.loadFiles();
      resolveSecond?.({
        files: [{ name: 'current.json', type: 'codex' }],
        total: 2,
        pagination: { enabled: true, page: 2, page_size: 1, total_pages: 2 },
      });
      await secondRequest;
    });
    await act(async () => {
      resolveFirst?.({
        files: [{ name: 'stale.json', type: 'codex' }],
        total: 2,
        pagination: { enabled: true, page: 1, page_size: 1, total_pages: 2 },
      });
      await firstRequest;
    });

    expect(result.current.files.map((file) => file.name)).toEqual(['current.json']);
    expect(result.current.filesPagination?.page).toBe(2);
  });

  test('selection endpoint omits page controls while retaining filters', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({
      files: [{ name: 'selected.json', type: 'codex' }],
      total: 1,
    });

    await authFilesApi.listSelection(params(3));

    const request = get.mock.calls[0]?.[1] as { params?: Record<string, unknown> };
    expect(request.params?.paged).toBeUndefined();
    expect(request.params?.page).toBeUndefined();
    expect(request.params?.page_size).toBeUndefined();
    expect(request.params?.provider).toBe('chatgpt-web');
    expect(request.params?.search).toBe('account*');
  });
});
