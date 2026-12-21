import { useCallback, type ChangeEvent, type RefObject } from 'react';
import type {
  AuthFileDependencyAction,
  AuthFilesListParams,
  XaiAuthFileField,
} from '@/services/api';
import type {
  AuthFileItem,
  AuthFilesFacets,
  AuthFilesPagination,
  CodexPlanTypeRefreshTask,
} from '@/types';
import { isRuntimeOnlyAuthFile } from '../constants';
import { captureAuthFileSnapshotOrder } from '../snapshotOrder';
import { confirmedDeletion, type DeletedBatch } from './confirmedDeletion';
import { useAuthFilesCooldowns } from './useAuthFilesCooldowns';
import {
  useAuthFilesDelete,
  type AuthFileDependencyDeleteState,
  type DeleteAllOptions,
} from './useAuthFilesDelete';
import { useAuthFilesFeedback } from './useAuthFilesFeedback';
import { useAuthFilesList, useAuthFilesScope, type LoadFilesOptions } from './useAuthFilesList';
import { useAuthFilesProviderActions } from './useAuthFilesProviderActions';
import { uniqueFileNames, useAuthFilesSelection } from './useAuthFilesSelection';
import { useAuthFilesStatus, useAuthFilesStatusQueue } from './useAuthFilesStatus';
import { useAuthFilesTransfers } from './useAuthFilesTransfers';
import { useCodexPlanRefresh } from './useCodexPlanRefresh';

export type { AuthFileDependencyDeleteState } from './useAuthFilesDelete';
export { canToggleCredential, isBatchSelectableAuthFile } from './useAuthFilesSelection';
export {
  isCodexPlanRefreshClearBlocked,
  shouldShowCodexPlanRefreshPanel,
} from './useCodexPlanRefresh';

export type UseAuthFilesDataResult = {
  files: AuthFileItem[];
  filesTotal: number;
  filesPagination: AuthFilesPagination | null;
  filesFacets: AuthFilesFacets | null;
  filesLoadedAtMs: number;
  filesSnapshotOrder: number;
  selectedFiles: Set<string>;
  selectionCount: number;
  loading: boolean;
  error: string;
  uploading: boolean;
  deleting: string | null;
  deletingAll: boolean;
  archiveDownloadingSelected: boolean;
  archiveDownloadingAll: boolean;
  clearingAllCooldowns: boolean;
  clearingSelectedCooldowns: boolean;
  codexPlanRefreshTask: CodexPlanTypeRefreshTask | null;
  codexPlanRefreshLoading: boolean;
  codexPlanRefreshStarting: boolean;
  codexPlanRefreshActionLoading: boolean;
  statusUpdating: Record<string, boolean>;
  xaiFieldsUpdating: Record<string, Partial<Record<XaiAuthFileField, boolean>>>;
  chatGptWebReloginUpdating: Record<string, boolean>;
  restoring: Record<string, boolean>;
  dependencyDelete: AuthFileDependencyDeleteState;
  batchStatusUpdating: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  loadFiles: (options?: LoadFilesOptions) => Promise<void>;
  handleUploadClick: () => void;
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDelete: (name: string) => void;
  handleDeleteAll: (options: DeleteAllOptions) => Promise<void>;
  handleDownload: (name: string) => Promise<void>;
  handleStatusToggle: (item: AuthFileItem, enabled: boolean) => Promise<void>;
  handleXaiFieldToggle: (
    item: AuthFileItem,
    field: XaiAuthFileField,
    value: boolean
  ) => Promise<void>;
  handleChatGptWebRelogin: (item: AuthFileItem) => Promise<void>;
  handleRestore: (item: AuthFileItem) => Promise<void>;
  toggleSelect: (name: string) => void;
  selectAllVisible: (visibleFiles: AuthFileItem[]) => void;
  invertVisibleSelection: (visibleFiles: AuthFileItem[]) => void;
  deselectAll: () => void;
  replaceSelection: (names: string[]) => void;
  batchDownload: (names: string[]) => Promise<void>;
  batchArchiveDownload: (names: string[]) => Promise<void>;
  downloadAllArchive: () => Promise<void>;
  clearAllCooldowns: () => void;
  clearSelectedCooldowns: (names: string[]) => void;
  refreshCodexPlanTypeRefreshStatus: () => Promise<void>;
  startCodexPlanTypeRefresh: () => Promise<void>;
  clearCodexPlanTypeRefresh: () => Promise<void>;
  pauseCodexPlanTypeRefresh: () => Promise<void>;
  resumeCodexPlanTypeRefresh: () => Promise<void>;
  retryFailedCodexPlanTypeRefresh: () => Promise<void>;
  batchSetStatus: (names: string[], enabled: boolean) => Promise<void>;
  batchDelete: (names: string[]) => void;
  closeDependencyDelete: () => void;
  confirmDependencyDelete: (action: AuthFileDependencyAction) => Promise<void>;
};

export type UseAuthFilesDataOptions = {
  refreshKeyStats: () => Promise<void>;
  active?: boolean;
  connectionGenerationKey?: string;
  listParams?: AuthFilesListParams;
  operationFiles?: AuthFileItem[];
  resolveFilteredFiles?: () => Promise<AuthFileItem[]>;
};

export function useAuthFilesData(options: UseAuthFilesDataOptions): UseAuthFilesDataResult {
  const {
    refreshKeyStats,
    active = true,
    connectionGenerationKey = '',
    listParams,
    operationFiles,
    resolveFilteredFiles,
  } = options;
  const feedback = useAuthFilesFeedback();
  const isCurrentConnection = useAuthFilesScope(connectionGenerationKey);
  const includeConfig = listParams?.includeConfig;
  const isCurrentScope = useAuthFilesScope(
    JSON.stringify([connectionGenerationKey, listParams?.source, includeConfig])
  );
  const { queuedStatus, reconcile, forget } = useAuthFilesStatusQueue(includeConfig);
  const {
    list,
    setFiles,
    isCurrentQuery,
    isCurrentSnapshot,
    currentPage,
    canReadBack,
    canReportWrite,
    reloadAfterWrite,
  } = useAuthFilesList(
    connectionGenerationKey,
    isCurrentConnection,
    listParams,
    reconcile,
    feedback.t
  );
  const { files } = list;
  const { selection, operationByName, removeSelected } = useAuthFilesSelection(
    files,
    operationFiles,
    isCurrentScope
  );
  const { deselectAll, selectedFiles } = selection;
  const writes = { setFiles, loadFiles: reloadAfterWrite, isCurrentScope, canReportWrite };

  const refresh = useCallback(async () => {
    await Promise.allSettled([reloadAfterWrite(), refreshKeyStats()]);
  }, [reloadAfterWrite, refreshKeyStats]);

  const applyDeletedFiles = useCallback(
    (names?: string[]) => {
      if (!names) {
        forget();
        setFiles((previous) => previous.filter(isRuntimeOnlyAuthFile));
        deselectAll();
        return;
      }
      const deleted = new Set(uniqueFileNames(names));
      if (!deleted.size) return;
      forget(deleted);
      setFiles((previous) => previous.filter((file) => !deleted.has(file.name)));
      removeSelected(deleted);
    },
    [deselectAll, forget, removeSelected, setFiles]
  );

  // Remove queued work as soon as the server confirms deletion. After a
  // query change, match only confirmed identities from the submitted batch.
  const finishDeletion = useCallback(
    async (batch?: DeletedBatch) => {
      if (isCurrentSnapshot()) {
        applyDeletedFiles(batch?.names);
        await reloadAfterWrite({ background: true });
        return;
      }
      const committed = captureAuthFileSnapshotOrder();
      const wasDeleted = confirmedDeletion(batch, operationByName);
      const removed = new Set<string>();
      if (isCurrentScope()) {
        const queue = queuedStatus.current;
        queue?.forEach((file, name) => {
          if (wasDeleted(file)) queue.delete(name);
        });
        for (const name of selectedFiles) {
          const original = operationByName.get(name);
          if (original && wasDeleted(original)) removed.add(name);
        }
      }
      await reloadAfterWrite({ background: true });
      // A different filter can still contain this credential. Never cancel
      // its read or reload it with the old query. Fold confirmed removals
      // into a pre-write snapshot only, and never across credential sources.
      if (batch?.names.length && canReportWrite() && !canReadBack()) {
        await currentPage().pending?.catch(() => undefined);
      }
      const page = currentPage();
      const sameSource = batch?.names.length && canReportWrite();
      if ((canReadBack() || sameSource) && (page.order ?? 0) < committed) {
        // No post-write snapshot was accepted. Retire only the stale rows.
        setFiles((rows) => rows.filter((row) => !wasDeleted(row)));
      }
      if (!isCurrentScope() || !removed.size) return;
      for (const row of page.files) {
        if (removed.has(row.name) && !wasDeleted(row)) removed.delete(row.name);
      }
      if (removed.size) removeSelected(removed);
    },
    [
      applyDeletedFiles,
      canReadBack,
      canReportWrite,
      currentPage,
      isCurrentSnapshot,
      isCurrentScope,
      operationByName,
      queuedStatus,
      reloadAfterWrite,
      removeSelected,
      selectedFiles,
      setFiles,
    ]
  );

  const status = useAuthFilesStatus(
    writes,
    feedback,
    { files, operationByName, includeConfig, removeSelected },
    queuedStatus
  );
  const deletion = useAuthFilesDelete(
    writes,
    {
      operationByName,
      resolveFilteredFiles,
      isCurrentQuery,
      canReadBack,
      finishDeletion,
    },
    feedback
  );
  const providerActions = useAuthFilesProviderActions(
    writes,
    feedback,
    isCurrentSnapshot,
    currentPage
  );
  const transfers = useAuthFilesTransfers(
    { loadFiles: reloadAfterWrite, isCurrentConnection, isCurrentScope },
    feedback,
    operationByName
  );
  const cooldowns = useAuthFilesCooldowns(refresh, deselectAll, writes, feedback, operationByName);
  const plan = useCodexPlanRefresh(
    { active, isCurrentConnection, isCurrentQuery, refresh },
    feedback
  );

  return {
    ...list,
    ...selection,
    ...status,
    ...deletion,
    ...providerActions,
    ...transfers,
    ...cooldowns,
    ...plan,
  };
}
