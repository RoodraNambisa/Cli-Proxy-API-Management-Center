import { isCurrentManagementConnection } from '@/services/api/connection';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { authFilesApi, type AuthFilesListParams } from '@/services/api';
import { apiClient } from '@/services/api/client';
import type {
  AuthFileItem,
  AuthFilesFacets,
  AuthFilesPagination,
  AuthFilesResponse,
} from '@/types';
import { captureAuthFileSnapshotOrder } from '../snapshotOrder';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';

export type LoadFilesOptions = {
  background?: boolean;
  // Keep a recovery result visible while its own retry control reports a failed refresh.
  reportErrorToCaller?: boolean;
};

export type AuthFileWrites = {
  loadFiles: (options?: LoadFilesOptions) => Promise<void>;
  setFiles: Dispatch<SetStateAction<AuthFileItem[]>>;
  isCurrentScope: () => boolean;
  canReportWrite: () => boolean;
};

export type CurrentFilePage = {
  files: AuthFileItem[];
  order: number | undefined;
  loadFiles: AuthFileWrites['loadFiles'];
  pending?: Promise<AuthFilesResponse>;
};

type ListSnapshot = {
  key: string;
  filesTotal: number;
  filesPagination: AuthFilesPagination | null;
  filesFacets: AuthFilesFacets | null;
  filesLoadedAtMs: number;
  filesSnapshotOrder: number;
};

const EMPTY_FILES: AuthFileItem[] = [];

// An earlier callback stays invalid even if the user later returns to the same key.
export function useAuthFilesScope(key: string) {
  const generation = useMemo(() => ({ key }), [key]);
  const current = useRef<typeof generation | null>(generation);
  useLayoutEffect(() => {
    current.current = generation;
    return () => {
      current.current = null;
    };
  }, [generation]);
  return useCallback(() => current.current === generation, [generation]);
}

// The desk is keyed by management connection. Deferred confirmations and
// follow-ups are valid only while that specific mount is still current.
export function useCredentialActionScope() {
  const mounted = useAuthFilesScope('credential-actions');
  const [owner] = useState(() => apiClient.captureConnection());
  return useCallback(() => mounted() && isCurrentManagementConnection(owner), [mounted, owner]);
}

export function useAuthFilesList(
  connectionGenerationKey: string,
  isCurrentConnection: () => boolean,
  listParams: AuthFilesListParams | undefined,
  onSnapshot: (files: AuthFileItem[]) => void,
  t: AuthFilesFeedback['t']
) {
  const queryKey = JSON.stringify([connectionGenerationKey, listParams ?? null]);
  const isCurrentQuery = useAuthFilesScope(queryKey);
  const params = useRef(listParams);
  const request = useRef<AbortController | null>(null);
  const pending = useRef<Promise<AuthFilesResponse> | undefined>(undefined);
  const visible = useRef(EMPTY_FILES);
  const [snapshot, setSnapshot] = useState<ListSnapshot>();
  const acceptedOrder = useRef<number | undefined>(undefined);
  const [loadedFiles, setFiles] = useState<AuthFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    params.current = listParams;
  }, [listParams]);

  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
      pending.current = undefined;
    },
    [isCurrentQuery]
  );

  const loadFiles = useCallback(
    async (options?: LoadFilesOptions) => {
      // A mutation started on an earlier page must not cancel the current page request.
      if (!isCurrentQuery()) return;
      const filesSnapshotOrder = captureAuthFileSnapshotOrder();
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      if (!options?.background) setLoading(true);
      setError('');
      try {
        const connection = apiClient.captureConnection();
        pending.current = params.current
          ? authFilesApi.listPaged(params.current, connection, controller.signal)
          : authFilesApi.list(connection, controller.signal);
        const data = await pending.current;
        if (request.current !== controller) return;

        const files = data?.files ?? [];
        // Invalidate stale row edits and queued targets before React commits this response.
        acceptedOrder.current = filesSnapshotOrder;
        visible.current = files;
        onSnapshot(files);
        setFiles(files);
        setSnapshot({
          key: queryKey,
          filesTotal:
            typeof data?.total === 'number' && Number.isFinite(data.total)
              ? data.total
              : files.length,
          filesPagination: data?.pagination ?? null,
          filesFacets: data?.facets ?? null,
          filesSnapshotOrder,
          filesLoadedAtMs: Date.now(),
        });
      } catch (err: unknown) {
        if (request.current !== controller || controller.signal.aborted) return;
        if (options?.reportErrorToCaller) throw err;
        setError((err instanceof Error && err.message) || t('notification.refresh_failed'));
      } finally {
        if (request.current === controller) {
          request.current = null;
          pending.current = undefined;
          setLoading(false);
        }
      }
    },
    [isCurrentQuery, onSnapshot, queryKey, t]
  );

  const current = snapshot?.key === queryKey ? snapshot : undefined;
  const files = current ? loadedFiles : EMPTY_FILES;
  const latestLoad = useRef({ key: queryKey, loadFiles });
  useLayoutEffect(() => {
    latestLoad.current = { key: queryKey, loadFiles };
  }, [loadFiles, queryKey]);
  useLayoutEffect(() => {
    visible.current = files;
  }, [files]);

  // Returning to a query permits a fresh read of a committed write, but
  // never revalidates the original confirmation, request or connection.
  const source = listParams?.source;
  const includeConfig = listParams?.includeConfig;
  const canReportWrite = useCallback(
    () =>
      isCurrentConnection() &&
      params.current?.source === source &&
      params.current?.includeConfig === includeConfig,
    [includeConfig, isCurrentConnection, source]
  );
  // Reload only the exact query. Other filters in the same source may
  // receive an outcome and reconcile confirmed deletions without a fetch.
  const canReadBack = useCallback(
    () => isCurrentConnection() && latestLoad.current.key === queryKey,
    [isCurrentConnection, queryKey]
  );

  // A successful write can outlive a trip to another page and back. Refresh
  // with the new page's loader, without reviving the old read callback.
  const reloadAfterWrite = useCallback(
    async (options?: LoadFilesOptions) => {
      const page = latestLoad.current;
      if (!canReadBack()) return;
      if (!isCurrentQuery() && pending.current) {
        // The returning page may have requested its data before the write
        // committed. Let that read finish and let a newer refresh take over.
        try {
          await pending.current;
        } catch {
          // The original loader handles errors and cancellation.
        }
        if (!isCurrentConnection() || latestLoad.current !== page || request.current) return;
      }
      await page.loadFiles(options);
    },
    [canReadBack, isCurrentConnection, isCurrentQuery]
  );

  // A login can outlive its query. Keep its readback tied to the visible page,
  // including a list response accepted just before React commits the new rows.
  const currentPage = useCallback(
    (): CurrentFilePage => ({
      files: visible.current,
      order: acceptedOrder.current,
      loadFiles: latestLoad.current.loadFiles,
      pending: pending.current,
    }),
    []
  );
  const isCurrentSnapshot = useCallback(
    () => isCurrentQuery() && acceptedOrder.current === current?.filesSnapshotOrder,
    [current?.filesSnapshotOrder, isCurrentQuery]
  );
  return {
    isCurrentQuery,
    isCurrentSnapshot,
    currentPage,
    canReadBack,
    canReportWrite,
    reloadAfterWrite,
    setFiles,
    list: {
      files,
      filesTotal: current?.filesTotal ?? 0,
      filesPagination: current?.filesPagination ?? null,
      filesFacets: current?.filesFacets ?? null,
      filesLoadedAtMs: current?.filesLoadedAtMs ?? 0,
      filesSnapshotOrder: current?.filesSnapshotOrder ?? 0,
      loading: loading || (!current && !error),
      error,
      loadFiles,
    },
  };
}
