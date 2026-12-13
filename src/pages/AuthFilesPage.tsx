import { ProviderCredentialCard } from '@/features/providerCredentials/ProviderCredentialCard';
import { ProviderCredentialEditor } from '@/features/providerCredentials/ProviderCredentialEditor';
import { useConfigStore } from '@/stores/useConfigStore';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import { CredentialDeskActions } from '@/features/authFiles/components/CredentialDeskActions';
import { CredentialDeskFilters } from '@/features/authFiles/components/CredentialDeskFilters';
import { CredentialList } from '@/features/authFiles/components/CredentialList';
import { CredentialBatchBar } from '@/features/authFiles/components/CredentialBatchBar';
import { useCredentialDesk } from '@/features/authFiles/hooks/useCredentialDesk';
import { useCredentialResults } from '@/features/authFiles/hooks/useCredentialResults';
import { FillOrderModal } from '@/features/authFiles/components/FillOrderModal';
import { useTrafficBatch } from '@/features/traffic/useTraffic';
import { hasCredentialConcurrencySummary } from '@/features/traffic/credentialSummary';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useInterval } from '@/hooks/useInterval';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { CODEX_CONFIG } from '@/components/quota';
import { EmptyState } from '@/components/ui/EmptyState';
import { copyToClipboard } from '@/utils/clipboard';
import {
  QUOTA_PROVIDER_TYPES,
  getTypeLabel,
  isChatGptWebAccountInfoRefreshable,
  isRuntimeOnlyAuthFile,
  normalizeProviderKey,
  resolveCodexAuthModeSummary,
  type QuotaProviderType,
  type ResolvedTheme,
} from '@/features/authFiles/constants';
import { CredentialTargetModal } from '@/features/authFiles/components/CredentialTargetModal';
import { AuthFileCard } from '@/features/authFiles/components/AuthFileCard';
import { CodexReauthorizationDialog } from '@/features/authFiles/components/CodexReauthorizationDialog';
import { codexTarget } from '@/features/authFiles/codexRenewal';
import { captureAuthFileSnapshotOrder } from '@/features/authFiles/snapshotOrder';
import { AuthFilesBatchSettingsModal } from '@/features/authFiles/components/AuthFilesBatchSettingsModal';
import { CodexAgentIdentityConversionModal } from '@/features/authFiles/components/CodexAgentIdentityConversionModal';
import { AuthFilesDependencyDeleteModal } from '@/features/authFiles/components/AuthFilesDependencyDeleteModal';
import { AuthFileModelsModal } from '@/features/authFiles/components/AuthFileModelsModal';
import { AuthFilesPrefixProxyEditorModal } from '@/features/authFiles/components/AuthFilesPrefixProxyEditorModal';
import { ChatGptWebRoutingCapacityCard } from '@/features/authFiles/components/ChatGptWebRoutingCapacityCard';
import { OAuthExcludedCard } from '@/features/authFiles/components/OAuthExcludedCard';
import { OAuthModelAliasCard } from '@/features/authFiles/components/OAuthModelAliasCard';
import { useAuthFilesBatchSettings } from '@/features/authFiles/hooks/useAuthFilesBatchSettings';
import { useCodexAgentIdentityConversion } from '@/features/authFiles/hooks/useCodexAgentIdentityConversion';
import {
  isBatchSelectableAuthFile,
  isCodexPlanRefreshClearBlocked,
  shouldShowCodexPlanRefreshPanel,
  useAuthFilesData,
} from '@/features/authFiles/hooks/useAuthFilesData';
import { useAuthFilesModels } from '@/features/authFiles/hooks/useAuthFilesModels';
import { useAuthFilesOauth } from '@/features/authFiles/hooks/useAuthFilesOauth';
import { useAuthFilesPrefixProxyEditor } from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import { useAuthFilesServerPageSync } from '@/features/authFiles/hooks/useAuthFilesServerPageSync';
import { useAuthFilesStats } from '@/features/authFiles/hooks/useAuthFilesStats';
import { useAuthFilesStatusBarCache } from '@/features/authFiles/hooks/useAuthFilesStatusBarCache';
import { useAuthFilesUsageSummary } from '@/features/authFiles/hooks/useAuthFilesUsageSummary';
import { useChatGptWebAccountInfoRefresh } from '@/features/authFiles/hooks/useChatGptWebAccountInfoRefresh';
import {
  useAuthStore,
  useFrontendFeatureStore,
  useNotificationStore,
  useQuotaStore,
  useThemeStore,
} from '@/stores';
import { authFilesApi, type AuthFilesListParams } from '@/services/api';
import type { AuthFileItem, CodexPlanTypeRefreshTask } from '@/types';
import { getStatusFromError } from '@/utils/quota';
import { normalizeAuthIndex } from '@/utils/usage';
import styles from './AuthFilesPage.module.scss';

const isCodexPlanRefreshRunning = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(task && (task.running || task.state === 'running'));

const isCodexPlanRefreshPaused = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(task && (task.paused || task.state === 'paused'));

const isCodexPlanRefreshPauseRequested = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(task?.pauseRequested);

const isCodexPlanRefreshActive = (task: CodexPlanTypeRefreshTask | null): boolean =>
  isCodexPlanRefreshRunning(task) ||
  isCodexPlanRefreshPaused(task) ||
  isCodexPlanRefreshPauseRequested(task);

const getCodexPlanRefreshDisplayState = (task: CodexPlanTypeRefreshTask): string => {
  if (isCodexPlanRefreshPauseRequested(task)) return 'pause_requested';
  if (isCodexPlanRefreshPaused(task)) return 'paused';
  return task.state;
};

const getCodexPlanRefreshStateLabel = (t: TFunction, state: string): string => {
  const key = `auth_files.codex_plan_refresh_state_${state}`;
  const translated = t(key);
  return translated === key ? state : translated;
};

const getCodexPlanRefreshResultStatusLabel = (t: TFunction, status: string): string => {
  const key = `auth_files.codex_plan_refresh_result_${status}`;
  const translated = t(key);
  return translated === key ? status : translated;
};

const getCodexPlanRefreshHint = (t: TFunction, task: CodexPlanTypeRefreshTask): string => {
  if (isCodexPlanRefreshPauseRequested(task)) {
    return task.currentName
      ? t('auth_files.codex_plan_refresh_running_hint', { name: task.currentName })
      : t('auth_files.codex_plan_refresh_state_pause_requested');
  }

  if (isCodexPlanRefreshPaused(task)) {
    return t('auth_files.codex_plan_refresh_state_paused');
  }

  if (task.state === 'running') {
    return task.currentName
      ? t('auth_files.codex_plan_refresh_running_hint', { name: task.currentName })
      : t('auth_files.codex_plan_refresh_running_hint_idle');
  }

  if (task.state === 'completed') {
    return t('auth_files.codex_plan_refresh_completed_hint', {
      processed: task.summary.processed,
      updated: task.summary.updated,
    });
  }

  if (task.state === 'completed_with_errors') {
    return t('auth_files.codex_plan_refresh_completed_with_errors_hint', {
      processed: task.summary.processed,
      updated: task.summary.updated,
      failed: task.summary.failed,
    });
  }

  if (task.state === 'failed') {
    const failedMessage =
      task.results.find((result) => result.status === 'failed' && result.error)?.error ?? '';
    return failedMessage
      ? t('auth_files.codex_plan_refresh_failed_hint', { message: failedMessage })
      : t('auth_files.codex_plan_refresh_failed_hint_fallback');
  }

  return t('auth_files.codex_plan_refresh_idle_hint');
};

type CodexPlanRefreshActionsProps = {
  task: CodexPlanTypeRefreshTask;
  disableControls: boolean;
  actionLoading: boolean;
  starting: boolean;
  loading: boolean;
  onPause: () => void;
  onResume: () => void;
  onRetryFailed: () => void;
  onClear: () => void;
};

export function CodexPlanRefreshActions({
  task,
  disableControls,
  actionLoading,
  starting,
  loading,
  onPause,
  onResume,
  onRetryFailed,
  onClear,
}: CodexPlanRefreshActionsProps) {
  const { t } = useTranslation();
  const running = isCodexPlanRefreshRunning(task);
  const paused = isCodexPlanRefreshPaused(task);
  const pauseRequested = isCodexPlanRefreshPauseRequested(task);
  const stablePaused = paused && !pauseRequested;
  const active = isCodexPlanRefreshActive(task);
  const canRetryFailed = task.state === 'completed_with_errors' && task.canRetryFailed;
  const clearBlocked = isCodexPlanRefreshClearBlocked(task);

  return (
    <div className={styles.codexPlanRefreshActions}>
      {running && !paused && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onPause}
          disabled={disableControls || actionLoading || pauseRequested}
        >
          {pauseRequested
            ? t('auth_files.codex_plan_refresh_state_pause_requested')
            : t('auth_files.codex_plan_refresh_pause')}
        </Button>
      )}
      {stablePaused && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onResume}
          disabled={disableControls || actionLoading}
        >
          {t('auth_files.codex_plan_refresh_resume')}
        </Button>
      )}
      {canRetryFailed && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onRetryFailed}
          disabled={disableControls || active || starting || loading}
          loading={starting}
        >
          {t('auth_files.codex_plan_refresh_retry_failed')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={onClear}
        disabled={disableControls || clearBlocked || actionLoading}
        title={clearBlocked ? t('auth_files.codex_plan_refresh_clear_unavailable') : undefined}
      >
        {t('auth_files.codex_plan_refresh_close_task')}
      </Button>
    </div>
  );
}

export function AuthFilesPage() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  // A build header may appear late or change without retiring an OAuth state.
  const connectionGenerationKey = useAuthStore((state) =>
    JSON.stringify([state.apiBase, state.managementAccessPath, state.connectionGeneration ?? 0])
  );
  const setCodexQuota = useQuotaStore((state) => state.setCodexQuota);
  const resolvedTheme: ResolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const codexAgentIdentityConversionVisible = useFrontendFeatureStore(
    (state) => state.visibility.codexAgentIdentityConversion
  );
  const pageTransitionLayer = usePageTransitionLayer();
  const isCurrentLayer = pageTransitionLayer ? pageTransitionLayer.status === 'current' : true;
  const navigate = useNavigate();
  const serverIdMismatch = useInlineServerMismatch(isCurrentLayer);
  const [renewalCheck, setRenewalCheck] = useState<{
    scope: string;
    order: number;
    names: Set<string>;
    retryFailed?: boolean;
  }>();
  const [reauthorization, setReauthorization] = useState<{ file: AuthFileItem; scope: string }>();
  const [targetCredential, setTargetCredential] = useState<AuthFileItem | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'list'>('list');
  const fillOrderCapability = useConfigStore((state) => state.config?.raw);
  const apiCredentialsSupported =
    fillOrderCapability?.['api-credential-management-supported'] === true;
  const [apiEditor, setApiEditor] = useState<{ id?: string } | null>(null);
  const apiEditorTrigger = useRef<HTMLButtonElement | null>(null);
  const fillOrderSupported = fillOrderCapability?.['fill-order-supported'] === true;
  const desk = useCredentialDesk(
    apiCredentialsSupported,
    fillOrderSupported,
    connectionGenerationKey
  );
  const { pageSize, setPage, listParams, update } = desk;
  const { filter, recoveryFilter, problemOnly, enabledOnly, disabledOnly } = desk.filters;
  const compactMode = desk.view === 'compact';
  const [reorderFile, setReorderFile] = useState<AuthFileItem | null>(null);
  const [codexUsageRefreshing, setCodexUsageRefreshing] = useState(false);
  const [codexResetCreditsRefreshing, setCodexResetCreditsRefreshing] = useState(false);
  const [selectionDetails, setSelectionDetails] = useState<AuthFileItem[]>([]);
  const [selectingFiltered, setSelectingFiltered] = useState(false);
  const [legacyProbe, setLegacyProbe] = useState<{
    connection: string;
    params: AuthFilesListParams;
  } | null>(null);
  const pageAuthIndexesRef = useRef<string[]>([]);
  const serverPaginationRef = useRef(false);
  const legacyFilesRef = useRef<AuthFileItem[]>([]);
  const connectionGenerationRef = useRef(connectionGenerationKey);
  const selectFilteredRequestRef = useRef<AbortController | null>(null);
  const currentQuery = useRef(listParams);
  currentQuery.current = listParams;
  connectionGenerationRef.current = connectionGenerationKey;

  const resolveFilteredFiles = useCallback(async (): Promise<AuthFileItem[]> => {
    if (!serverPaginationRef.current) return legacyFilesRef.current;
    const requestConnection = connectionGenerationKey;
    const response = await authFilesApi.listSelection(listParams);
    if (
      connectionGenerationRef.current !== requestConnection ||
      currentQuery.current !== listParams
    ) {
      throw new Error(t('notification.refresh_failed'));
    }
    return response.files;
  }, [connectionGenerationKey, listParams, t]);
  // A legacy endpoint returns the whole list. Subsequent filtering is local to that source.
  const legacy = legacyProbe?.connection === connectionGenerationKey ? legacyProbe.params : null;
  const requestedListParams = legacy
    ? { ...legacy, includeConfig: apiCredentialsSupported, source: desk.source }
    : listParams;
  const queryPending = !legacy && desk.filters.search.trim() !== listParams.search;

  const { keyStats, usageAuths, usageDetails, usageLoading, loadKeyStats, refreshKeyStats } =
    useAuthFilesStats();
  const refreshVisibleKeyStats = useCallback(async () => {
    await refreshKeyStats(pageAuthIndexesRef.current);
  }, [refreshKeyStats]);
  const data = useAuthFilesData({
    refreshKeyStats: refreshVisibleKeyStats,
    active: isCurrentLayer,
    connectionGenerationKey,
    listParams: requestedListParams,
    operationFiles: selectionDetails,
    resolveFilteredFiles,
  });
  const {
    files,
    filesTotal,
    filesPagination,
    filesLoadedAtMs,
    filesSnapshotOrder,
    selectedFiles,
    selectionCount,
    loading,
    error,
    deleting,
    codexPlanRefreshTask,
    codexPlanRefreshLoading,
    codexPlanRefreshStarting,
    codexPlanRefreshActionLoading,
    statusUpdating,
    xaiFieldsUpdating,
    chatGptWebReloginUpdating,
    restoring,
    dependencyDelete,
    loadFiles,
    handleDelete,
    handleDownload,
    handleStatusToggle,
    handleXaiFieldToggle,
    handleChatGptWebRelogin,
    handleRestore,
    toggleSelect,
    selectAllVisible,
    deselectAll,
    replaceSelection,
    refreshCodexPlanTypeRefreshStatus,
    clearCodexPlanTypeRefresh,
    pauseCodexPlanTypeRefresh,
    resumeCodexPlanTypeRefresh,
    retryFailedCodexPlanTypeRefresh,
    closeDependencyDelete,
    confirmDependencyDelete,
  } = data;

  useEffect(() => {
    setSelectionDetails((current) => {
      const byName = new Map(current.map((file) => [file.name, file]));
      files.forEach((file) => byName.set(file.name, file));
      return Array.from(byName.values()).filter((file) => selectedFiles.has(file.name));
    });
  }, [files, selectedFiles]);

  const operationContextFiles = useMemo(() => {
    const byName = new Map(selectionDetails.map((file) => [file.name, file]));
    files.forEach((file) => byName.set(file.name, file));
    return Array.from(byName.values());
  }, [files, selectionDetails]);

  const refreshFilesInBackground = useCallback(() => loadFiles({ background: true }), [loadFiles]);

  const disableControls = connectionStatus !== 'connected' || serverIdMismatch;
  const usageSummaryCache = useAuthFilesUsageSummary(usageAuths);

  const {
    excluded,
    excludedError,
    modelAlias,
    modelAliasError,
    allProviderModels,
    loadExcluded,
    loadModelAlias,
    deleteExcluded,
    deleteModelAlias,
    handleMappingUpdate,
    handleDeleteLink,
    handleToggleFork,
    handleRenameAlias,
    handleDeleteAlias,
  } = useAuthFilesOauth({ viewMode, files });

  const {
    modelsModalOpen,
    modelsLoading,
    modelsList,
    modelsLoadedAtMs,
    modelsSnapshotOrder,
    modelsFile,
    modelsFileName,
    modelsFileType,
    refreshGrokModels,
    modelsCatalogInfo,
    modelsError,
    showModels,
    closeModelsModal,
  } = useAuthFilesModels(files, connectionGenerationKey);

  const {
    prefixProxyEditor,
    prefixProxyUpdatedText,
    prefixProxyDirty,
    openPrefixProxyEditor,
    closePrefixProxyEditor,
    handlePrefixProxyChange,
    handlePrefixProxySave,
  } = useAuthFilesPrefixProxyEditor({
    disableControls,
    loadFiles: refreshFilesInBackground,
  });

  const {
    batchSettings,
    batchSettingsDirty,
    conversionTask,
    conversionRefreshing,
    conversionCanceling,
    openBatchSettings,
    closeBatchSettings,
    handleBatchSettingsChange,
    saveBatchSettings,
    refreshConversionTask,
    cancelConversionTask,
  } = useAuthFilesBatchSettings({
    files: operationContextFiles,
    disableControls,
    loadFiles: refreshFilesInBackground,
    deselectAll,
    replaceSelection,
  });

  const codexIdentityConversion = useCodexAgentIdentityConversion({
    loadFiles: refreshFilesInBackground,
    deselectAll,
    replaceSelection,
  });
  const codexIdentityConversionOpen = codexIdentityConversion.state.open;
  const codexIdentityConversionStarting = codexIdentityConversion.state.starting;
  const codexIdentityConversionActive = codexIdentityConversion.active;
  const closeCodexIdentityConversion = codexIdentityConversion.close;

  useEffect(() => {
    if (
      !codexAgentIdentityConversionVisible &&
      codexIdentityConversionOpen &&
      !codexIdentityConversionActive &&
      !codexIdentityConversionStarting
    ) {
      closeCodexIdentityConversion();
    }
  }, [
    closeCodexIdentityConversion,
    codexIdentityConversionActive,
    codexIdentityConversionOpen,
    codexIdentityConversionStarting,
    codexAgentIdentityConversionVisible,
  ]);

  const normalizedFilter = normalizeProviderKey(String(filter));
  const quotaFilterType: QuotaProviderType | null = QUOTA_PROVIDER_TYPES.has(
    normalizedFilter as QuotaProviderType
  )
    ? (normalizedFilter as QuotaProviderType)
    : null;
  const serverPagination = filesPagination?.enabled === true;

  const results = useCredentialResults(desk, data, serverPagination);
  const { sorted, pageItems, currentPage, totalPages } = results;
  const statusBarCache = useAuthFilesStatusBarCache(pageItems, usageDetails);

  useEffect(() => {
    if (!filesLoadedAtMs) return;
    if (serverPagination) {
      if (legacy) setLegacyProbe(null);
    } else if (!legacy) {
      setLegacyProbe({ connection: connectionGenerationKey, params: listParams });
    }
  }, [filesLoadedAtMs, serverPagination, connectionGenerationKey, legacy, listParams]);

  useEffect(() => {
    setSelectionDetails([]);
    setRenewalCheck(undefined);
    setReauthorization(undefined);
    setSelectingFiltered(false);
    setTargetCredential(null);
    setApiEditor(null);
    setReorderFile(null);
  }, [connectionGenerationKey]);

  useEffect(() => {
    if (!isCurrentLayer || serverIdMismatch) setReauthorization(undefined);
  }, [isCurrentLayer, serverIdMismatch]);

  useLayoutEffect(() => {
    serverPaginationRef.current = serverPagination;
    legacyFilesRef.current = sorted;
  }, [sorted, serverPagination]);

  useAuthFilesServerPageSync(serverPagination, filesPagination?.page, filesSnapshotOrder, setPage);

  const handleHeaderRefresh = useCallback(async () => {
    await Promise.all([
      loadFiles(),
      refreshVisibleKeyStats(),
      refreshCodexPlanTypeRefreshStatus(),
      loadExcluded(),
      loadModelAlias(),
    ]);
  }, [
    loadFiles,
    refreshVisibleKeyStats,
    refreshCodexPlanTypeRefreshStatus,
    loadExcluded,
    loadModelAlias,
  ]);

  useHeaderRefresh(handleHeaderRefresh);

  useEffect(() => {
    if (isCurrentLayer && !queryPending) void loadFiles();
  }, [isCurrentLayer, loadFiles, queryPending]);

  useEffect(() => {
    if (!isCurrentLayer) return;
    void loadExcluded();
    void loadModelAlias();
  }, [connectionGenerationKey, isCurrentLayer, loadExcluded, loadModelAlias]);

  useInterval(
    () => {
      void refreshVisibleKeyStats().catch(() => {});
    },
    isCurrentLayer ? 240_000 : null
  );

  const currentPageAuthIndexes = useMemo(
    () =>
      Array.from(
        new Set(
          pageItems
            .map((file) => normalizeAuthIndex(file['auth_index'] ?? file.authIndex))
            .filter((value): value is string => Boolean(value))
        )
      ),
    [pageItems]
  );
  const lastStatsKey = useRef('');
  const concurrencyFallbackIds = useMemo(
    () =>
      Array.from(
        new Set(
          pageItems
            .filter((file) => !hasCredentialConcurrencySummary(file))
            .map((file) => normalizeAuthIndex(file.auth_index ?? file.authIndex))
            .filter((value): value is string => Boolean(value))
        )
      ),
    [pageItems]
  );
  const traffic = useTrafficBatch('auth-files', currentPageAuthIndexes, isCurrentLayer, {
    ids: concurrencyFallbackIds,
    revision: pageItems,
  });

  useLayoutEffect(() => {
    pageAuthIndexesRef.current = currentPageAuthIndexes;
  }, [currentPageAuthIndexes]);

  useEffect(() => {
    if (!isCurrentLayer) {
      lastStatsKey.current = '';
      return;
    }
    if (!currentPageAuthIndexes.length) return;
    const key = JSON.stringify([connectionGenerationKey, [...currentPageAuthIndexes].sort()]);
    if (lastStatsKey.current === key) return;
    lastStatsKey.current = key;
    void loadKeyStats(currentPageAuthIndexes).catch(() => {
      if (lastStatsKey.current === key) lastStatsKey.current = '';
    });
  }, [connectionGenerationKey, currentPageAuthIndexes, isCurrentLayer, loadKeyStats]);

  // Every manual selection change supersedes an in-flight cross-page selection.
  useLayoutEffect(() => {
    if (selectFilteredRequestRef.current?.signal.aborted) {
      selectFilteredRequestRef.current = null;
      setSelectingFiltered(false);
    }
    return () => selectFilteredRequestRef.current?.abort();
  }, [connectionGenerationKey, isCurrentLayer, listParams, selectedFiles]);

  const selectablePageItems = useMemo(
    () => pageItems.filter(isBatchSelectableAuthFile),
    [pageItems]
  );
  const selectableFilteredItems = useMemo(() => sorted.filter(isBatchSelectableAuthFile), [sorted]);
  const handleSelectFiltered = useCallback(async () => {
    if (!serverPagination) {
      selectAllVisible(selectableFilteredItems);
      return;
    }
    setSelectingFiltered(true);
    selectFilteredRequestRef.current?.abort();
    const controller = new AbortController();
    selectFilteredRequestRef.current = controller;
    const requestConnection = connectionGenerationKey;
    try {
      const response = await authFilesApi.listSelection(listParams, controller.signal);
      if (
        controller.signal.aborted ||
        connectionGenerationRef.current !== requestConnection ||
        currentQuery.current !== listParams
      ) {
        return;
      }
      setSelectionDetails((current) => {
        const byName = new Map(current.map((file) => [file.name, file]));
        response.files.forEach((file) => byName.set(file.name, file));
        return Array.from(byName.values());
      });
      selectAllVisible(response.files);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : '';
      showNotification(`${t('notification.refresh_failed')}: ${message}`, 'error');
    } finally {
      if (selectFilteredRequestRef.current === controller) {
        selectFilteredRequestRef.current = null;
        setSelectingFiltered(false);
      }
    }
  }, [
    connectionGenerationKey,
    listParams,
    selectableFilteredItems,
    selectAllVisible,
    serverPagination,
    showNotification,
    t,
  ]);
  const currentPageCodexUsageTargets = useMemo(
    () => pageItems.filter((file) => CODEX_CONFIG.filterFn(file) && !isRuntimeOnlyAuthFile(file)),
    [pageItems]
  );
  const selectedNames = useMemo(() => Array.from(selectedFiles), [selectedFiles]);
  const selectedContextFiles = useMemo(
    () => operationContextFiles.filter((file) => selectedFiles.has(file.name)),
    [operationContextFiles, selectedFiles]
  );
  const selectedChatGptWebNames = useMemo(
    () =>
      selectedContextFiles
        .filter((file) => isChatGptWebAccountInfoRefreshable(file))
        .map((file) => file.name),
    [selectedContextFiles]
  );
  const accountRefresh = useChatGptWebAccountInfoRefresh({
    active: isCurrentLayer && !loading,
    disabled: disableControls,
    connectionGenerationKey,
    selectedNames: selectedChatGptWebNames,
    reloadFiles: refreshFilesInBackground,
  });
  const {
    manualRefreshing: chatGptWebAccountInfoRefreshing,
    manualRefreshingNames: chatGptWebAccountInfoRefreshingNames,
    manualLiveMessage: chatGptWebAccountInfoLiveMessage,
    unsupported: chatGptWebAccountInfoUnsupported,
    refreshNames: refreshChatGptWebAccountInfoNames,
  } = accountRefresh;
  const chatGptWebAccountInfoRefreshingNameSet = useMemo(
    () => new Set(chatGptWebAccountInfoRefreshingNames),
    [chatGptWebAccountInfoRefreshingNames]
  );
  const selectedCodexIdentityTargets = useMemo(() => {
    const toAgentIdentity: string[] = [];
    const toOauth: string[] = [];
    if (!codexAgentIdentityConversionVisible) {
      return { toAgentIdentity, toOauth };
    }
    selectedContextFiles.forEach((file) => {
      const summary = resolveCodexAuthModeSummary(file);
      if (!summary) return;
      if (summary.canConvertToAgentIdentity) toAgentIdentity.push(file.name);
      if (summary.canConvertToOauth) toOauth.push(file.name);
    });
    return { toAgentIdentity, toOauth };
  }, [codexAgentIdentityConversionVisible, selectedContextFiles]);
  const codexPlanRefreshActive = isCodexPlanRefreshActive(codexPlanRefreshTask);
  const showCodexPlanRefreshPanel = shouldShowCodexPlanRefreshPanel(
    codexPlanRefreshTask,
    codexPlanRefreshLoading
  );
  const codexPlanRefreshSummaryItems = useMemo(
    () =>
      codexPlanRefreshTask
        ? [
            { key: 'eligible', value: codexPlanRefreshTask.summary.eligible },
            { key: 'processed', value: codexPlanRefreshTask.summary.processed },
            { key: 'updated', value: codexPlanRefreshTask.summary.updated },
            { key: 'unchanged', value: codexPlanRefreshTask.summary.unchanged },
            { key: 'skipped', value: codexPlanRefreshTask.summary.skipped },
            { key: 'failed', value: codexPlanRefreshTask.summary.failed },
          ]
        : [],
    [codexPlanRefreshTask]
  );
  const codexPlanRefreshFailedResults = useMemo(
    () =>
      codexPlanRefreshTask?.results.filter((result) => result.status === 'failed').slice(0, 3) ??
      [],
    [codexPlanRefreshTask]
  );
  const codexPlanRefreshDisplayState = codexPlanRefreshTask
    ? getCodexPlanRefreshDisplayState(codexPlanRefreshTask)
    : 'idle';
  const codexPlanRefreshStateLabel = codexPlanRefreshTask
    ? getCodexPlanRefreshStateLabel(t, codexPlanRefreshDisplayState)
    : '';
  const codexPlanRefreshHintText = codexPlanRefreshTask
    ? getCodexPlanRefreshHint(t, codexPlanRefreshTask)
    : '';
  const codexPlanRefreshStateBadgeClass = codexPlanRefreshTask
    ? codexPlanRefreshDisplayState === 'completed'
      ? styles.codexPlanRefreshStateCompleted
      : codexPlanRefreshDisplayState === 'completed_with_errors'
        ? styles.codexPlanRefreshStateWarning
        : codexPlanRefreshDisplayState === 'failed'
          ? styles.codexPlanRefreshStateFailed
          : codexPlanRefreshDisplayState === 'running'
            ? styles.codexPlanRefreshStateRunning
            : codexPlanRefreshDisplayState === 'pause_requested'
              ? styles.codexPlanRefreshStateWarning
              : codexPlanRefreshDisplayState === 'paused'
                ? styles.codexPlanRefreshStatePaused
                : styles.codexPlanRefreshStateIdle
    : styles.codexPlanRefreshStateIdle;
  const usageRefreshLoading = usageLoading || codexUsageRefreshing;

  const refreshCurrentPageCodexUsage = useCallback(async () => {
    const targets = currentPageCodexUsageTargets;
    if (targets.length === 0) {
      return { success: 0, failed: 0 };
    }

    setCodexQuota((prev) => {
      const next = { ...prev };
      targets.forEach((file) => {
        next[file.name] = CODEX_CONFIG.buildLoadingState();
      });
      return next;
    });

    const results = await Promise.all(
      targets.map(async (file) => {
        try {
          const data = await CODEX_CONFIG.fetchQuota(file, t);
          return { file, status: 'success' as const, data };
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : t('common.unknown_error');
          return {
            file,
            status: 'error' as const,
            error: message,
            errorStatus: getStatusFromError(err),
          };
        }
      })
    );

    setCodexQuota((prev) => {
      const next = { ...prev };
      results.forEach((result) => {
        next[result.file.name] =
          result.status === 'success'
            ? CODEX_CONFIG.buildSuccessState(result.data, prev[result.file.name])
            : CODEX_CONFIG.buildErrorState(result.error, result.errorStatus);
      });
      return next;
    });

    return {
      success: results.filter((result) => result.status === 'success').length,
      failed: results.filter((result) => result.status === 'error').length,
    };
  }, [currentPageCodexUsageTargets, setCodexQuota, t]);

  const refreshCurrentPageCodexResetCredits = useCallback(async () => {
    const fetchResetCredits = CODEX_CONFIG.fetchResetCredits;
    const buildResetCreditsSuccessState = CODEX_CONFIG.buildResetCreditsSuccessState;
    if (!fetchResetCredits || !buildResetCreditsSuccessState) {
      return { success: 0, failed: 0 };
    }

    const targets = currentPageCodexUsageTargets;
    if (targets.length === 0) {
      return { success: 0, failed: 0 };
    }

    const results = await Promise.all(
      targets.map(async (file) => {
        try {
          const data = await fetchResetCredits(file, t);
          const refreshError = CODEX_CONFIG.getResetCreditsRefreshError?.(data) ?? '';
          return {
            file,
            status: refreshError ? ('error' as const) : ('success' as const),
            data,
            error: refreshError,
          };
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : t('common.unknown_error');
          return { file, status: 'error' as const, error: message };
        }
      })
    );

    setCodexQuota((prev) => {
      const next = { ...prev };
      results.forEach((result) => {
        if (!result.data) return;
        next[result.file.name] = buildResetCreditsSuccessState(result.data, prev[result.file.name]);
      });
      return next;
    });

    return {
      success: results.filter((result) => result.status === 'success').length,
      failed: results.filter((result) => result.status === 'error').length,
    };
  }, [currentPageCodexUsageTargets, setCodexQuota, t]);

  const handleRefreshPageUsageStats = useCallback(async () => {
    if (usageRefreshLoading) return;
    setCodexUsageRefreshing(true);
    try {
      const [, codexResult] = await Promise.all([
        refreshVisibleKeyStats(),
        refreshCurrentPageCodexUsage(),
      ]);
      if (codexResult.failed > 0) {
        showNotification(
          t('auth_files.usage_stats_refresh_partial', {
            success: codexResult.success,
            failed: codexResult.failed,
          }),
          'warning'
        );
        return;
      }
      showNotification(
        t('auth_files.usage_stats_refresh_success', { count: codexResult.success }),
        'success'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t('common.unknown_error');
      showNotification(t('auth_files.usage_stats_refresh_failed', { message }), 'error');
    } finally {
      setCodexUsageRefreshing(false);
    }
  }, [
    refreshCurrentPageCodexUsage,
    refreshVisibleKeyStats,
    showNotification,
    t,
    usageRefreshLoading,
  ]);

  const handleRefreshPageResetCredits = useCallback(async () => {
    if (codexResetCreditsRefreshing) return;
    setCodexResetCreditsRefreshing(true);
    try {
      const result = await refreshCurrentPageCodexResetCredits();
      if (result.failed > 0) {
        showNotification(
          t('auth_files.reset_credits_refresh_partial', {
            success: result.success,
            failed: result.failed,
          }),
          'warning'
        );
        return;
      }
      showNotification(
        t('auth_files.reset_credits_refresh_page_success', { count: result.success }),
        'success'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t('common.unknown_error');
      showNotification(t('auth_files.reset_credits_refresh_page_failed', { message }), 'error');
    } finally {
      setCodexResetCreditsRefreshing(false);
    }
  }, [codexResetCreditsRefreshing, refreshCurrentPageCodexResetCredits, showNotification, t]);

  const copyTextWithNotification = useCallback(
    async (text: string) => {
      const copied = await copyToClipboard(text);
      showNotification(
        copied
          ? t('notification.link_copied', { defaultValue: 'Copied to clipboard' })
          : t('notification.copy_failed', { defaultValue: 'Copy failed' }),
        copied ? 'success' : 'error'
      );
    },
    [showNotification, t]
  );

  const openExcludedEditor = useCallback(
    (provider?: string) => {
      const providerValue = (provider || (filter !== 'all' ? String(filter) : '')).trim();
      const params = new URLSearchParams();
      if (providerValue) {
        params.set('provider', providerValue);
      }
      const nextSearch = params.toString();
      navigate(`/auth-files/oauth-excluded${nextSearch ? `?${nextSearch}` : ''}`, {
        state: { fromAuthFiles: true },
      });
    },
    [filter, navigate]
  );

  const openModelAliasEditor = useCallback(
    (provider?: string) => {
      const providerValue = (provider || (filter !== 'all' ? String(filter) : '')).trim();
      const params = new URLSearchParams();
      if (providerValue) {
        params.set('provider', providerValue);
      }
      const nextSearch = params.toString();
      navigate(`/auth-files/oauth-model-alias${nextSearch ? `?${nextSearch}` : ''}`, {
        state: { fromAuthFiles: true },
      });
    },
    [filter, navigate]
  );

  const openApiEditor = (id?: string) => {
    const focused = document.activeElement;
    apiEditorTrigger.current = focused instanceof HTMLButtonElement ? focused : null;
    setApiEditor({ id });
  };

  // The API editor unmounts on close, before its modal can restore focus.
  useLayoutEffect(() => {
    if (apiEditor) return;
    apiEditorTrigger.current?.focus({ preventScroll: true });
    apiEditorTrigger.current = null;
  }, [apiEditor]);

  const apiActionsDisabled = (file: AuthFileItem) =>
    disableControls || Boolean(statusUpdating[file.name]);

  const getEditAction = (file: AuthFileItem) => {
    if (!isBatchSelectableAuthFile(file) || file.capabilities?.edit === false) return;
    if (file.config_ref) {
      const { id } = file.config_ref;
      if (!apiCredentialsSupported || !id?.trim()) return;
      return { disabled: apiActionsDisabled(file), open: () => openApiEditor(id) };
    }
    if (file.entry_kind === 'api') return;
    return { disabled: disableControls, open: () => void openPrefixProxyEditor(file) };
  };

  const refreshRenewal = () => loadFiles({ background: true, reportErrorToCaller: true });
  // Only a list request started after the latest OAuth update can confirm it.
  // A saved-but-verifying response may already have replaced the opening list.
  const staleRenewals =
    renewalCheck?.scope === connectionGenerationKey && renewalCheck.order >= filesSnapshotOrder
      ? renewalCheck.names
      : undefined;
  const refreshAfterAuthorization = () => {
    if (reauthorization) {
      const name = reauthorization.file.name;
      const order = captureAuthFileSnapshotOrder();
      setRenewalCheck((previous) => {
        const names =
          previous?.scope === connectionGenerationKey && previous.order >= filesSnapshotOrder
            ? new Set(previous.names)
            : new Set<string>();
        names.add(name);
        return { scope: connectionGenerationKey, order, names };
      });
    }
    return refreshRenewal();
  };
  const retryRenewalCheck = async () => {
    try {
      await loadFiles({ reportErrorToCaller: true });
    } catch {
      setRenewalCheck((current) =>
        current && current === renewalCheck ? { ...current, retryFailed: true } : current
      );
    }
  };

  const getCodexRenewalActions = (file: AuthFileItem) => {
    const disabled =
      disableControls ||
      !isCurrentLayer ||
      loading ||
      queryPending ||
      !!error ||
      !!staleRenewals?.has(file.name) ||
      deleting === file.name ||
      !!statusUpdating[file.name] ||
      codexIdentityConversion.active ||
      codexIdentityConversion.state.starting;
    return {
      disabled,
      refresh: refreshRenewal,
      open: (target: AuthFileItem) => {
        if (!disabled && target === file && codexTarget(file) && !reauthorization)
          setReauthorization({ file, scope: connectionGenerationKey });
      },
    };
  };
  const currentTarget =
    reauthorization &&
    files.find(
      (file) =>
        file.name === reauthorization.file.name &&
        normalizeAuthIndex(file.auth_index ?? file.authIndex) ===
          normalizeAuthIndex(reauthorization.file.auth_index ?? reauthorization.file.authIndex)
    );

  const renderCard = (file: AuthFileItem) =>
    file.config_ref ? (
      <ProviderCredentialCard
        key={file.name}
        file={file}
        selected={selectedFiles.has(file.name)}
        compact={compactMode}
        disabled={apiActionsDisabled(file)}
        traffic={traffic.items[normalizeAuthIndex(file.auth_index ?? file.authIndex) ?? '']}
        trafficStale={traffic.stale}
        trafficVisible={traffic.visible}
        trafficUnsupported={traffic.unsupported}
        resolvedTheme={resolvedTheme}
        usageSummary={usageSummaryCache.get(
          normalizeAuthIndex(file.auth_index ?? file.authIndex) ?? ''
        )}
        usageLoading={usageLoading}
        onSelect={toggleSelect}
        onEdit={openApiEditor}
        onDelete={handleDelete}
        onToggle={handleStatusToggle}
        onReorder={fillOrderSupported ? setReorderFile : undefined}
      />
    ) : (
      <AuthFileCard
        onReorder={fillOrderSupported ? setReorderFile : undefined}
        traffic={traffic.items[normalizeAuthIndex(file.auth_index ?? file.authIndex) ?? '']}
        trafficStale={traffic.stale}
        trafficUnsupported={traffic.unsupported}
        trafficVisible={traffic.visible}
        key={file.name}
        file={file}
        cooldownAsOfMs={filesLoadedAtMs}
        compact={compactMode}
        selected={selectedFiles.has(file.name)}
        resolvedTheme={resolvedTheme}
        disableControls={disableControls}
        deleting={deleting}
        statusUpdating={statusUpdating}
        xaiFieldsUpdating={xaiFieldsUpdating}
        chatGptWebReloginUpdating={chatGptWebReloginUpdating}
        chatGptWebAccountInfoRefreshing={chatGptWebAccountInfoRefreshingNameSet.has(file.name)}
        chatGptWebAccountInfoRefreshBusy={chatGptWebAccountInfoRefreshing}
        chatGptWebAccountInfoRefreshUnsupported={chatGptWebAccountInfoUnsupported}
        restoring={restoring}
        codexRenewalActions={getCodexRenewalActions(file)}
        codexIdentityConversionVisible={codexAgentIdentityConversionVisible}
        codexIdentityConverting={
          codexIdentityConversion.active || codexIdentityConversion.state.starting
        }
        quotaFilterType={quotaFilterType}
        keyStats={keyStats}
        statusBarCache={statusBarCache}
        usageSummaryCache={usageSummaryCache}
        usageLoading={usageLoading}
        onShowModels={showModels}
        onTargetCredential={setTargetCredential}
        onDownload={handleDownload}
        onOpenPrefixProxyEditor={openPrefixProxyEditor}
        onDelete={handleDelete}
        onToggleStatus={handleStatusToggle}
        onToggleXaiField={handleXaiFieldToggle}
        onChatGptWebRelogin={handleChatGptWebRelogin}
        onChatGptWebAccountInfoRefresh={(target) =>
          void refreshChatGptWebAccountInfoNames([target.name])
        }
        onRestore={handleRestore}
        onConvertCodexAuthMode={
          codexAgentIdentityConversionVisible
            ? (target, targetMode) => codexIdentityConversion.openNames([target.name], targetMode)
            : undefined
        }
        onToggleSelect={toggleSelect}
      />
    );
  const filteredResult =
    desk.source !== 'all' ||
    desk.filters.priorityFilter !== 'all' ||
    desk.filters.planFilter !== 'all' ||
    Boolean(desk.filters.search.trim());
  const deleteAllButtonLabel = (() => {
    if (filteredResult || problemOnly || enabledOnly || disabledOnly || recoveryFilter !== 'all') {
      return t('auth_files.delete_filtered_result_button');
    }
    return filter === 'all'
      ? t('auth_files.delete_all_button')
      : `${t('common.delete')} ${getTypeLabel(t, filter)}`;
  })();

  const oauthCards = (
    <>
      <OAuthExcludedCard
        disableControls={disableControls}
        excludedError={excludedError}
        excluded={excluded}
        onAdd={() => openExcludedEditor()}
        onEdit={openExcludedEditor}
        onDelete={deleteExcluded}
      />

      <OAuthModelAliasCard
        disableControls={disableControls}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onAdd={() => openModelAliasEditor()}
        onEditProvider={openModelAliasEditor}
        onDeleteProvider={deleteModelAlias}
        modelAliasError={modelAliasError}
        modelAlias={modelAlias}
        allProviderModels={allProviderModels}
        onUpdate={handleMappingUpdate}
        onDeleteLink={handleDeleteLink}
        onToggleFork={handleToggleFork}
        onRenameAlias={handleRenameAlias}
        onDeleteAlias={handleDeleteAlias}
      />
    </>
  );

  return (
    <div className={styles.container}>
      {serverIdMismatch && isCurrentLayer && (
        <div className={styles.instanceWarning} role="alert">
          {t('server_identity.changed')}
        </div>
      )}
      {apiEditor && (
        <ProviderCredentialEditor
          workModesSupported={fillOrderCapability?.['codex-work-modes-supported'] === true}
          key={apiEditor.id ?? 'new'}
          id={apiEditor.id}
          onClose={() => setApiEditor(null)}
          onSaved={() => void refreshFilesInBackground()}
        />
      )}
      {reorderFile && (
        <FillOrderModal
          key={reorderFile.fill_order?.record_id}
          file={reorderFile}
          onClose={() => setReorderFile(null)}
          onSaved={() => void refreshFilesInBackground()}
        />
      )}
      <span className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
        {chatGptWebAccountInfoLiveMessage}
      </span>
      <Card
        className={styles.credentialListCard}
        title={
          <h1 className={styles.pageTitle} title={t('auth_files.title')}>
            {t('console_find.credentials')}
            {filesLoadedAtMs > 0 && !queryPending && (
              <span className={styles.countBadge}>{results.count}</span>
            )}
          </h1>
        }
        extra={
          <CredentialDeskActions
            key={connectionGenerationKey}
            data={data}
            disabled={disableControls}
            sessionBindings={fillOrderCapability?.['session-affinity-rebind-supported'] === true}
            selectedIndex={
              selectedContextFiles.length === 1
                ? (normalizeAuthIndex(
                    selectedContextFiles[0].auth_index ?? selectedContextFiles[0].authIndex
                  ) ?? undefined)
                : undefined
            }
            onAddApi={apiCredentialsSupported ? () => openApiEditor() : undefined}
            onConvertTokens={
              codexAgentIdentityConversionVisible
                ? codexIdentityConversion.openAccessTokens
                : undefined
            }
            converting={codexIdentityConversionOpen}
            planActive={codexPlanRefreshActive}
            usageBusy={usageRefreshLoading}
            resetBusy={codexResetCreditsRefreshing}
            hasCodex={currentPageCodexUsageTargets.length > 0}
            refresh={handleHeaderRefresh}
            refreshUsage={handleRefreshPageUsageStats}
            refreshCredits={handleRefreshPageResetCredits}
            deleteLabel={deleteAllButtonLabel}
            deleteBusy={queryPending || !!error || (desk.hasFilters && results.count === 0)}
            onDeleteAll={() =>
              void data.handleDeleteAll({
                filter,
                recoveryState: recoveryFilter,
                problemOnly,
                enabledOnly,
                disabledOnly,
                filteredResult,
                onResetFilterToAll: () => update({ filter: 'all' }),
                onResetRecoveryState: () => update({ recoveryFilter: 'all' }),
                onResetProblemOnly: () => update({ problemOnly: false }),
                onResetEnabledOnly: () => update({ enabledOnly: false }),
                onResetDisabledOnly: () => update({ disabledOnly: false }),
              })
            }
          />
        }
      >
        {error && !serverIdMismatch && <div className={styles.errorBox}>{error}</div>}
        {!serverIdMismatch &&
          !reauthorization &&
          staleRenewals &&
          files.some((file) => staleRenewals.has(file.name)) && (
            <div role="alert" className={styles.renewalWarning}>
              <span>
                {renewalCheck?.retryFailed
                  ? t('codex_renewal.refresh_failed')
                  : t('codex_renewal.stale', {
                      defaultValue:
                        'Refresh the credential list to confirm the authorization result.',
                    })}
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={loading}
                disabled={disableControls || loading || queryPending}
                onClick={() => void retryRenewalCheck()}
              >
                {t('codex_renewal.refresh')}
              </Button>
            </div>
          )}

        {showCodexPlanRefreshPanel && codexPlanRefreshTask && (
          <div className={styles.codexPlanRefreshPanel}>
            <div className={styles.codexPlanRefreshHeader}>
              <div className={styles.codexPlanRefreshHeaderText}>
                <div className={styles.codexPlanRefreshEyebrow}>
                  {t('auth_files.codex_plan_refresh_title')}
                </div>
                <div className={styles.codexPlanRefreshTitleRow}>
                  <span className={styles.codexPlanRefreshTitle}>
                    {t('auth_files.codex_plan_refresh_panel_title')}
                  </span>
                  <span
                    className={`${styles.codexPlanRefreshStateBadge} ${codexPlanRefreshStateBadgeClass}`}
                  >
                    {codexPlanRefreshStateLabel}
                  </span>
                </div>
                <p className={styles.codexPlanRefreshHint}>{codexPlanRefreshHintText}</p>
              </div>

              <div className={styles.codexPlanRefreshSide}>
                <CodexPlanRefreshActions
                  task={codexPlanRefreshTask}
                  disableControls={disableControls}
                  actionLoading={codexPlanRefreshActionLoading}
                  starting={codexPlanRefreshStarting}
                  loading={codexPlanRefreshLoading}
                  onPause={() => void pauseCodexPlanTypeRefresh()}
                  onResume={() => void resumeCodexPlanTypeRefresh()}
                  onRetryFailed={() => void retryFailedCodexPlanTypeRefresh()}
                  onClear={() => void clearCodexPlanTypeRefresh()}
                />

                {codexPlanRefreshTask.currentName && (
                  <div className={styles.codexPlanRefreshCurrent}>
                    <span className={styles.codexPlanRefreshCurrentLabel}>
                      {t('auth_files.codex_plan_refresh_current')}
                    </span>
                    <span className={styles.codexPlanRefreshCurrentValue}>
                      {codexPlanRefreshTask.currentName}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className={styles.codexPlanRefreshSummaryGrid}>
              {codexPlanRefreshSummaryItems.map((item) => (
                <div key={item.key} className={styles.codexPlanRefreshSummaryItem}>
                  <span className={styles.codexPlanRefreshSummaryLabel}>
                    {t(`auth_files.codex_plan_refresh_summary_${item.key}`)}
                  </span>
                  <span className={styles.codexPlanRefreshSummaryValue}>{item.value}</span>
                </div>
              ))}
            </div>

            {codexPlanRefreshFailedResults.length > 0 && (
              <div className={styles.codexPlanRefreshFailures}>
                <span className={styles.codexPlanRefreshFailuresLabel}>
                  {t('auth_files.codex_plan_refresh_failures_label')}
                </span>
                <div className={styles.codexPlanRefreshFailureList}>
                  {codexPlanRefreshFailedResults.map((result) => (
                    <div
                      key={`${result.name}-${result.authId ?? result.error ?? result.status}`}
                      className={styles.codexPlanRefreshFailureItem}
                    >
                      <span className={styles.codexPlanRefreshFailureName}>{result.name}</span>
                      <span className={styles.codexPlanRefreshFailureMeta}>
                        {getCodexPlanRefreshResultStatusLabel(t, result.status)}
                        {result.error ? ` · ${result.error}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className={styles.filterSection}>
          <CredentialDeskFilters desk={desk} results={results} theme={resolvedTheme} />

          {normalizedFilter === 'chatgpt-web' ? (
            <ChatGptWebRoutingCapacityCard
              key={connectionGenerationKey}
              active={isCurrentLayer && !disableControls}
            />
          ) : null}

          <div className={styles.filterContent}>
            {loading || queryPending ? (
              <div className={styles.hint}>{t('common.loading')}</div>
            ) : error && !filesLoadedAtMs ? (
              <Button variant="secondary" size="sm" onClick={() => void loadFiles()}>
                {t('credential_desk.refresh')}
              </Button>
            ) : desk.sourceUnavailable ? (
              <EmptyState
                title={t('api_credentials.source_api')}
                description={t('common.quota_update_required')}
              />
            ) : pageItems.length === 0 ? (
              <EmptyState
                title={t('auth_files.search_empty_title')}
                description={t('auth_files.search_empty_desc')}
              />
            ) : desk.view === 'list' ? (
              <CredentialList
                key={connectionGenerationKey}
                files={pageItems}
                selectable={selectablePageItems}
                selected={selectedFiles}
                theme={resolvedTheme}
                asOf={filesLoadedAtMs}
                traffic={traffic}
                onToggle={toggleSelect}
                onSelectPage={(checked) =>
                  checked
                    ? selectAllVisible(selectablePageItems)
                    : data.invertVisibleSelection(selectablePageItems)
                }
                getEditAction={getEditAction}
                getCodexRenewalActions={getCodexRenewalActions}
                renderCard={renderCard}
              />
            ) : (
              <div
                className={`${styles.fileGrid} ${quotaFilterType ? styles.fileGridQuotaManaged : ''} ${compactMode ? styles.fileGridCompact : ''}`}
              >
                {pageItems.map(renderCard)}
              </div>
            )}

            {!loading &&
              !queryPending &&
              !desk.sourceUnavailable &&
              (serverPagination ? totalPages > 1 : sorted.length > pageSize) && (
                <div className={styles.pagination}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage <= 1}
                  >
                    {t('auth_files.pagination_prev')}
                  </Button>
                  <div className={styles.pageInfo}>
                    {t('auth_files.pagination_info', {
                      current: currentPage,
                      total: totalPages,
                      count: serverPagination ? filesTotal : sorted.length,
                    })}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage >= totalPages}
                  >
                    {t('auth_files.pagination_next')}
                  </Button>
                </div>
              )}
          </div>
        </div>
      </Card>

      {desk.source === 'api' ? (
        <Card
          className={styles.apiOAuth}
          title={t('credential_actions.oauth_rules')}
          collapsible
          defaultOpen={false}
        >
          {oauthCards}
        </Card>
      ) : (
        oauthCards
      )}

      {reauthorization?.scope === connectionGenerationKey &&
        isCurrentLayer &&
        !serverIdMismatch && (
          <CodexReauthorizationDialog
            key={connectionGenerationKey}
            file={reauthorization.file}
            available={
              !!currentTarget &&
              !!codexTarget(currentTarget) &&
              !!currentTarget.disabled === !!reauthorization.file.disabled &&
              !getCodexRenewalActions(currentTarget).disabled
            }
            onRefresh={refreshAfterAuthorization}
            onClose={() => setReauthorization(undefined)}
          />
        )}
      {targetCredential && (
        <CredentialTargetModal
          key={`${targetCredential.name}:${connectionGenerationKey}`}
          file={targetCredential}
          onClose={() => setTargetCredential(null)}
          onSaved={refreshFilesInBackground}
        />
      )}
      <AuthFileModelsModal
        connectionGenerationKey={connectionGenerationKey}
        onRefreshGrok={refreshGrokModels}
        catalogInfo={modelsCatalogInfo}
        open={modelsModalOpen}
        fileName={modelsFileName}
        fileType={modelsFileType}
        loading={modelsLoading}
        error={modelsError}
        models={modelsList}
        loadedAtMs={modelsLoadedAtMs}
        snapshotOrder={modelsSnapshotOrder}
        fileLoadedAtMs={filesLoadedAtMs}
        fileSnapshotOrder={filesSnapshotOrder}
        file={modelsFile}
        excluded={excluded}
        onClose={closeModelsModal}
        onCopyText={copyTextWithNotification}
      />

      <AuthFilesPrefixProxyEditorModal
        disableControls={disableControls}
        editor={prefixProxyEditor}
        updatedText={prefixProxyUpdatedText}
        dirty={prefixProxyDirty}
        onClose={closePrefixProxyEditor}
        onCopyText={copyTextWithNotification}
        onSave={handlePrefixProxySave}
        onChange={handlePrefixProxyChange}
      />

      <AuthFilesBatchSettingsModal
        disableControls={disableControls}
        state={batchSettings}
        dirty={batchSettingsDirty}
        conversionTask={conversionTask}
        conversionRefreshing={conversionRefreshing}
        conversionCanceling={conversionCanceling}
        onClose={closeBatchSettings}
        onSave={saveBatchSettings}
        onChange={handleBatchSettingsChange}
        onRefreshConversionTask={() => void refreshConversionTask()}
        onCancelConversionTask={() => void cancelConversionTask()}
      />

      {codexAgentIdentityConversionVisible ? (
        <CodexAgentIdentityConversionModal
          state={codexIdentityConversion.state}
          active={codexIdentityConversion.active}
          accessTokenCount={codexIdentityConversion.accessTokenCount}
          onClose={codexIdentityConversion.close}
          onAccessTokenTextChange={codexIdentityConversion.setAccessTokenText}
          onStart={() => void codexIdentityConversion.start()}
          onRefresh={() => void codexIdentityConversion.refresh()}
          onCancel={() => void codexIdentityConversion.cancel()}
        />
      ) : null}

      <AuthFilesDependencyDeleteModal
        state={dependencyDelete}
        onClose={closeDependencyDelete}
        onConfirm={confirmDependencyDelete}
      />

      {isCurrentLayer && selectionCount > 0 && (
        <CredentialBatchBar
          key={connectionGenerationKey}
          data={data}
          disabled={disableControls || selectingFiltered || queryPending || Boolean(error)}
          selectable={selectablePageItems}
          hasFiltered={
            !desk.sourceUnavailable &&
            !queryPending &&
            !loading &&
            !error &&
            (serverPagination ? filesTotal > 0 : selectableFilteredItems.length > 0)
          }
          selecting={selectingFiltered}
          onSelectFiltered={handleSelectFiltered}
          onDeselect={deselectAll}
          names={selectedNames}
          downloadable={selectedContextFiles.some((file) => !file.config_ref)}
          settingsSaving={batchSettings.saving}
          openSettings={openBatchSettings}
          accountCount={selectedChatGptWebNames.length}
          account={accountRefresh}
          identity={codexIdentityConversion}
          targets={selectedCodexIdentityTargets}
          recovery={fillOrderCapability?.['credential-recovery-supported'] === true}
          reload={refreshFilesInBackground}
        />
      )}
    </div>
  );
}
