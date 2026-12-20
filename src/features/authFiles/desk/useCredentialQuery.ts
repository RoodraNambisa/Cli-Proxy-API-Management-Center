import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { authFilesApi, type AuthFilesListParams } from '@/services/api';
import type { AuthFileItem } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import {
  isBatchSelectableAuthFile,
  useAuthFilesData,
  type UseAuthFilesDataResult,
} from '../hooks/useAuthFilesData';
import { useAuthFilesServerPageSync } from '../hooks/useAuthFilesServerPageSync';
import type { CredentialDesk } from '../hooks/useCredentialDesk';
import { useCredentialResults, type CredentialResults } from '../hooks/useCredentialResults';
import type { DeskFeedback, DeskSession } from './useDeskSession';

type QuerySession = Pick<DeskSession, 'connectionGenerationKey' | 'isCurrentLayer'>;
const emptySelection: AuthFileItem[] = [];

// Keep off-page selections, but always prefer the latest snapshot of a visible file.
function mergeFiles(current: AuthFileItem[], incoming: AuthFileItem[]) {
  const byName = new Map(current.map((file) => [file.name, file]));
  incoming.forEach((file) => byName.set(file.name, file));
  return Array.from(byName.values());
}

// A new page only changes the cache when it replaces one of the selected rows.
function selectedDetails(current: AuthFileItem[], files: AuthFileItem[], names: Set<string>) {
  if (!names.size) return emptySelection;
  const next = files.filter((file) => names.has(file.name));
  return current.length === next.length && current.every((file, i) => file === next[i])
    ? current
    : next;
}

type SelectionInput = {
  feedback: DeskFeedback;
  data: Pick<UseAuthFilesDataResult, 'selectedFiles' | 'selectAllVisible'>;
  results: Pick<CredentialResults, 'sorted' | 'pageItems'>;
  session: QuerySession;
  listParams: AuthFilesListParams;
  serverPagination: boolean;
  rememberFiles: (files: AuthFileItem[]) => void;
  isCurrentQuery: () => boolean;
};

function useFilteredSelection({
  feedback: { t, showNotification },
  data: { selectedFiles, selectAllVisible },
  results: { pageItems, sorted },
  session: { connectionGenerationKey, isCurrentLayer },
  listParams,
  serverPagination,
  rememberFiles,
  isCurrentQuery,
}: SelectionInput) {
  const [selectingFiltered, setSelectingFiltered] = useState(false);
  const request = useRef<AbortController | null>(null);

  // Committing a new query or a manual selection supersedes all pending results.
  useLayoutEffect(() => {
    if (request.current?.signal.aborted) {
      request.current = null;
      setSelectingFiltered(false);
    }
    return () => request.current?.abort();
  }, [connectionGenerationKey, isCurrentLayer, listParams, selectedFiles]);

  const selectablePageItems = useMemo(
    () => pageItems.filter(isBatchSelectableAuthFile),
    [pageItems]
  );
  const selectableFilteredItems = useMemo(() => sorted.filter(isBatchSelectableAuthFile), [sorted]);

  const selectFiltered = useCallback(async () => {
    if (!serverPagination) {
      selectAllVisible(selectableFilteredItems);
      return;
    }
    setSelectingFiltered(true);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await authFilesApi.listSelection(listParams, controller.signal);
      if (controller.signal.aborted || !isCurrentQuery()) return;
      rememberFiles(response.files);
      selectAllVisible(response.files);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : '';
      showNotification(`${t('notification.refresh_failed')}: ${message}`, 'error');
    } finally {
      if (request.current === controller && !controller.signal.aborted) {
        request.current = null;
        setSelectingFiltered(false);
      }
    }
  }, [
    isCurrentQuery,
    listParams,
    rememberFiles,
    selectableFilteredItems,
    selectAllVisible,
    serverPagination,
    showNotification,
    t,
  ]);

  return { selectablePageItems, selectableFilteredItems, selectingFiltered, selectFiltered };
}

export function useCredentialQuery(
  desk: CredentialDesk,
  session: QuerySession,
  refreshKeyStats: () => Promise<void>,
  feedback: DeskFeedback
) {
  const { t } = feedback;
  const { connectionGenerationKey, isCurrentLayer } = session;
  const { listParams, apiSupported, source, setPage } = desk;
  const [cache, setCache] = useState({
    connection: connectionGenerationKey,
    files: emptySelection,
  });
  const selectionDetails =
    cache.connection === connectionGenerationKey ? cache.files : emptySelection;
  const [legacyProbe, setLegacyProbe] = useState<{
    connection: string;
    params: AuthFilesListParams;
  } | null>(null);
  const serverPaginationRef = useRef(false);
  const legacyFilesRef = useRef<AuthFileItem[]>([]);
  const currentQuery = useRef<{ connection: string; params: AuthFilesListParams } | null>(null);

  useLayoutEffect(() => {
    currentQuery.current = { connection: connectionGenerationKey, params: listParams };
    return () => {
      currentQuery.current = null;
    };
  }, [connectionGenerationKey, listParams]);

  // A legacy endpoint returns the whole list. Subsequent filtering is local to that source.
  const legacy = legacyProbe?.connection === connectionGenerationKey ? legacyProbe.params : null;
  const legacyParams = useMemo(
    () => legacy && { ...legacy, includeConfig: apiSupported, source },
    [legacy, apiSupported, source]
  );
  const queryPending = !legacy && desk.filters.search.trim() !== listParams.search;
  const isCurrentQuery = useCallback(
    () =>
      currentQuery.current?.connection === connectionGenerationKey &&
      currentQuery.current.params === listParams,
    [connectionGenerationKey, listParams]
  );
  const resolveFilteredFiles = useCallback(async () => {
    if (!serverPaginationRef.current) return legacyFilesRef.current;
    const response = await authFilesApi.listSelection(listParams);
    if (!isCurrentQuery()) {
      throw new Error(t('notification.refresh_failed'));
    }
    return response.files;
  }, [isCurrentQuery, listParams, t]);

  const data = useAuthFilesData({
    refreshKeyStats,
    active: isCurrentLayer,
    connectionGenerationKey,
    listParams: legacyParams ?? listParams,
    operationFiles: selectionDetails,
    resolveFilteredFiles,
  });
  const { files, filesPagination, filesSnapshotOrder, filesLoadedAtMs, selectedFiles, loadFiles } =
    data;
  const serverPagination = filesPagination?.enabled === true;
  const results = useCredentialResults(desk, data, serverPagination);
  const { sorted } = results;
  const reload = useCallback(() => loadFiles({ background: true }), [loadFiles]);

  const operationFiles = useMemo(
    () => mergeFiles(selectionDetails, files),
    [selectionDetails, files]
  );
  const selected = useMemo(
    () => selectedDetails(selectionDetails, operationFiles, selectedFiles),
    [selectionDetails, operationFiles, selectedFiles]
  );
  if (cache.connection !== connectionGenerationKey || selected !== selectionDetails) {
    setCache({ connection: connectionGenerationKey, files: selected });
  }
  if (filesLoadedAtMs && serverPagination && legacy) setLegacyProbe(null);
  if (filesLoadedAtMs && !serverPagination && !legacy) {
    setLegacyProbe({ connection: connectionGenerationKey, params: listParams });
  }

  useLayoutEffect(() => {
    serverPaginationRef.current = serverPagination;
    legacyFilesRef.current = sorted;
  }, [sorted, serverPagination]);

  // The list only exposes a snapshot for the current query key.
  useAuthFilesServerPageSync(
    serverPagination && !queryPending ? listParams.page : undefined,
    filesPagination?.page,
    filesSnapshotOrder,
    setPage
  );

  const rememberFiles = useCallback((incoming: AuthFileItem[]) => {
    setCache((current) => ({
      connection: current.connection,
      files: mergeFiles(current.files, incoming),
    }));
  }, []);
  const selection = useFilteredSelection({
    feedback,
    data,
    results,
    session,
    listParams,
    serverPagination,
    rememberFiles,
    isCurrentQuery,
  });
  const selectedNames = useMemo(() => Array.from(selectedFiles), [selectedFiles]);
  const selectedIndex =
    selected.length === 1
      ? (normalizeAuthIndex(selected[0].auth_index ?? selected[0].authIndex) ?? undefined)
      : undefined;

  return {
    data,
    results,
    queryPending,
    serverPagination,
    reload,
    operationFiles,
    selection: { ...selection, selected, selectedIndex, selectedNames },
  };
}
