import { proxyIPApi } from '@/services/api/proxyIp';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { ConfigWriteVersion, isConfigConflict } from '@/services/api/configVersion';
import { Suspense, lazy, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { resolveConfigSection } from '@/components/config/configCatalog';
import { useNavigate, useLocation } from 'react-router-dom';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { parse as parseYaml, parseDocument } from 'yaml';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconRefreshCw,
  IconSearch,
} from '@/components/ui/icons';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import {
  RequestBodyAuditCard,
  type RequestBodyAuditCardHandle,
} from '@/components/config/RequestBodyAuditCard';
import {
  RequestBodyReleaseCard,
  type RequestBodyReleaseCardHandle,
} from '@/components/config/RequestBodyReleaseCard';
import {
  ChatGptWebAccountInfoPanel,
  type ChatGptWebAccountInfoPanelHandle,
} from '@/features/chatgptWeb/components/ChatGptWebAccountInfoPanel';
import {
  ChatGptWebImportPanel,
  type ChatGptWebImportPanelHandle,
} from '@/features/chatgptWeb/components/ChatGptWebImportPanel';
import {
  ChatGptWebSentinelPanel,
  type ChatGptWebSentinelPanelHandle,
} from '@/features/chatgptWeb/components/ChatGptWebSentinelPanel';
import {
  ChatGptWebLoginProxyPanel,
  type ChatGptWebLoginProxyPanelHandle,
} from '@/features/chatgptWeb/components/ChatGptWebLoginProxyPanel';
import {
  ChatGptWebBrowserRegionPanel,
  type ChatGptWebBrowserRegionPanelHandle,
} from '@/features/chatgptWeb/components/ChatGptWebBrowserRegionPanel';
import {
  ChatGptWebUsageCachePanel,
  type ChatGptWebUsageCachePanelHandle,
} from '@/features/chatgptWeb/components/ChatGptWebUsageCachePanel';
import { DiffModal } from '@/components/config/DiffModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { readVisualDocument } from '@/features/config/document/read';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useNotificationStore, useAuthStore, useThemeStore, useConfigStore } from '@/stores';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores/useStartupStatusStore';
import { configFileApi } from '@/services/api/configFile';
import { apiKeysApi } from '@/services/api/apiKeys';
import styles from './ConfigPage.module.scss';

type ConfigEditorTab = 'visual' | 'source';

// A source preview only becomes the form's backing document after an edit.
type ConfigDraft = {
  saved: string;
  base: string;
  preview?: string;
  edit?: string;
};
type ConfigSidecarPanelId =
  | 'request-body-release'
  | 'request-body-audit'
  | 'config-chatgpt-web-import'
  | 'config-chatgpt-web-account-info'
  | 'config-chatgpt-web-login-proxy'
  | 'config-chatgpt-web-browser-region'
  | 'config-chatgpt-web-sentinel'
  | 'config-chatgpt-web-usage-cache';

type ConfigSidecarDirtySnapshot = {
  release: boolean;
  audit: boolean;
  importSettings: boolean;
  accountInfo: boolean;
  loginProxy: boolean;
  browserRegion: boolean;
  sentinel: boolean;
  usageCache: boolean;
};

type ConfigSidecarSaveResult = {
  succeeded: ConfigSidecarPanelId[];
  failed: ConfigSidecarPanelId[];
};

const LazyConfigSourceEditor = lazy(() => import('@/components/config/ConfigSourceEditor'));

function readCommercialModeFromYaml(yamlContent: string): boolean {
  try {
    const parsed = parseYaml(yamlContent);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    return Boolean((parsed as Record<string, unknown>)['commercial-mode']);
  } catch {
    return false;
  }
}

async function readConfigDocument(connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
  let tag: string | undefined;
  const yaml = await configFileApi.fetchConfigYaml(connection, signal, (value) => {
    tag = value;
  });
  return { yaml, tag };
}

export function ConfigPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pageTransitionLayer = usePageTransitionLayer();
  const isCurrentLayer = pageTransitionLayer ? pageTransitionLayer.isCurrentLayer : true;
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const connectionGenerationKey = useAuthStore((state) =>
    JSON.stringify([
      state.apiBase,
      state.managementAccessPath,
      state.connectionStatus,
      state.serverVersion,
      state.serverCommit,
      state.serverBuildDate,
      state.connectionGeneration ?? 0,
    ])
  );
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const startup = useStartupStatusStore((state) => state.snapshot);
  const isMobile = useMediaQuery('(max-width: 768px)');

  const {
    visualValues,
    baselineValues,
    visualDirty,
    visualDirtyFields,
    visualParseError,
    clearVisualParseError,
    visualValidationErrors,
    visualCodexCustomModelValidationErrors,
    visualHasCodexCustomModelValidationErrors,
    visualHasPayloadValidationErrors,
    loadVisualValuesFromYaml,
    applyVisualChangesToYaml,
    setVisualValues,
  } = useVisualConfig();

  const { search } = useLocation();
  const section = resolveConfigSection(new URLSearchParams(search).get('section'));
  const [activeTab, setActiveTab] = useState<ConfigEditorTab>(() => {
    if (section?.targetId) return 'visual';
    const saved = localStorage.getItem('config-management:tab');
    if (saved === 'visual' || saved === 'source') return saved;
    return 'visual';
  });

  const requestBodyActive =
    isCurrentLayer && activeTab === 'visual' && section?.pageId === 'global-request';
  const [draft, setDraft] = useState<ConfigDraft>({ saved: '', base: '' });
  const content = draft.edit ?? draft.preview ?? draft.base;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [requestBodyReleaseDirty, setRequestBodyReleaseDirty] = useState(false);
  const [requestBodyAuditDirty, setRequestBodyAuditDirty] = useState(false);
  const [chatGptWebImportDirty, setChatGptWebImportDirty] = useState(false);
  const [chatGptWebAccountInfoDirty, setChatGptWebAccountInfoDirty] = useState(false);
  const [chatGptWebLoginProxyDirty, setChatGptWebLoginProxyDirty] = useState(false);
  const [chatGptWebBrowserRegionDirty, setChatGptWebBrowserRegionDirty] = useState(false);
  const [chatGptWebSentinelDirty, setChatGptWebSentinelDirty] = useState(false);
  const [chatGptWebUsageCacheDirty, setChatGptWebUsageCacheDirty] = useState(false);
  const [requestBodyReleaseErrorCount, setRequestBodyReleaseErrorCount] = useState(0);
  const [requestBodyAuditErrorCount, setRequestBodyAuditErrorCount] = useState(0);
  const [chatGptWebImportErrorCount, setChatGptWebImportErrorCount] = useState(0);
  const [chatGptWebAccountInfoErrorCount, setChatGptWebAccountInfoErrorCount] = useState(0);
  const [chatGptWebLoginProxyErrorCount, setChatGptWebLoginProxyErrorCount] = useState(0);
  const [chatGptWebBrowserRegionErrorCount, setChatGptWebBrowserRegionErrorCount] = useState(0);
  const [chatGptWebSentinelErrorCount, setChatGptWebSentinelErrorCount] = useState(0);
  const [chatGptWebUsageCacheErrorCount, setChatGptWebUsageCacheErrorCount] = useState(0);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [serverYaml, setServerYaml] = useState('');
  const [mergedYaml, setMergedYaml] = useState('');
  const currentConnectionKey = useRef(connectionGenerationKey);
  currentConnectionKey.current = connectionGenerationKey;
  const loadedTag = useRef<string | undefined>(undefined);
  const diffTag = useRef<string | undefined>(undefined);
  const diffBase = useRef('');
  const [versionConflict, setVersionConflict] = useState(false);
  const loadedConnectionKey = useRef('');
  const diffConnectionKey = useRef('');
  const configLoadAbort = useRef<AbortController | null>(null);
  const configSaveAbort = useRef<AbortController | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');
  const editorRef = useRef<ReactCodeMirrorRef | null>(null);
  const requestBodyReleaseRef = useRef<RequestBodyReleaseCardHandle | null>(null);
  const requestBodyAuditRef = useRef<RequestBodyAuditCardHandle | null>(null);
  const chatGptWebImportRef = useRef<ChatGptWebImportPanelHandle | null>(null);
  const chatGptWebAccountInfoRef = useRef<ChatGptWebAccountInfoPanelHandle | null>(null);
  const chatGptWebLoginProxyRef = useRef<ChatGptWebLoginProxyPanelHandle | null>(null);
  const chatGptWebBrowserRegionRef = useRef<ChatGptWebBrowserRegionPanelHandle | null>(null);
  const chatGptWebSentinelRef = useRef<ChatGptWebSentinelPanelHandle | null>(null);
  const chatGptWebUsageCacheRef = useRef<ChatGptWebUsageCachePanelHandle | null>(null);

  const startupWriteBlocked = startupMutationsBlocked(startup);
  const disableControls =
    connectionStatus !== 'connected' ||
    startupWriteBlocked ||
    loadedConnectionKey.current !== connectionGenerationKey;
  const hasSourceDraft = draft.base !== draft.saved;
  const yamlDirty =
    draft.edit !== undefined ? draft.edit !== draft.saved : hasSourceDraft || visualDirty;
  const isDirty =
    yamlDirty ||
    requestBodyReleaseDirty ||
    requestBodyAuditDirty ||
    chatGptWebImportDirty ||
    chatGptWebAccountInfoDirty ||
    chatGptWebLoginProxyDirty ||
    chatGptWebBrowserRegionDirty ||
    chatGptWebSentinelDirty ||
    chatGptWebUsageCacheDirty;
  const hasVisualModeError = activeTab === 'visual' && !!visualParseError;
  const hasVisualValidationErrors =
    activeTab === 'visual' &&
    (Object.values(visualValidationErrors).some(Boolean) ||
      visualHasCodexCustomModelValidationErrors ||
      visualHasPayloadValidationErrors);

  const reportConflict = () => {
    setVersionConflict(true);
    setDiffModalOpen(false);
    showNotification(t('config_management.version_conflict'), 'warning');
  };

  const applyYamlSnapshot = useCallback(
    (nextContent: string) => {
      setDraft({ saved: nextContent, base: nextContent });
      setServerYaml(nextContent);
      setMergedYaml(nextContent);
      loadVisualValuesFromYaml(nextContent);
    },
    [loadVisualValuesFromYaml]
  );

  const loadConfig = useCallback(async () => {
    configLoadAbort.current?.abort();
    const controller = new AbortController();
    configLoadAbort.current = controller;
    const connection = apiClient.captureConnection();
    const key = connectionGenerationKey;
    setLoading(true);
    setError('');
    try {
      const { yaml: data, tag } = await readConfigDocument(connection, controller.signal);
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      loadedConnectionKey.current = key;
      loadedTag.current = tag;
      setVersionConflict(false);
      setDiffModalOpen(false);
      applyYamlSnapshot(data);
    } catch (err: unknown) {
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      const message = err instanceof Error ? err.message : t('notification.refresh_failed');
      setError(message);
    } finally {
      if (!controller.signal.aborted && key === currentConnectionKey.current) setLoading(false);
    }
  }, [connectionGenerationKey, applyYamlSnapshot, t]);

  const loadForConnection = useEffectEvent(() => void loadConfig());
  useEffect(() => {
    setSaving(false);
    loadForConnection();
    return () => {
      configLoadAbort.current?.abort();
      configSaveAbort.current?.abort();
    };
  }, [connectionGenerationKey]);

  useEffect(() => {
    if (activeTab !== 'visual' || !visualParseError) return;

    setActiveTab('source');
    localStorage.setItem('config-management:tab', 'source');
    showNotification(
      t('config_management.visual_mode_unavailable_detail', { message: visualParseError }),
      'error'
    );
  }, [activeTab, showNotification, t, visualParseError]);

  const handleChange = useCallback(
    (value: string) => {
      if (visualParseError) clearVisualParseError();
      setDraft((previous) => ({
        ...previous,
        edit: value === (previous.preview ?? previous.base) ? undefined : value,
      }));
    },
    [clearVisualParseError, visualParseError]
  );

  const handleTabChange = useCallback(
    (tab: ConfigEditorTab) => {
      if (tab === activeTab) return true;
      if (loading || saving || diffModalOpen) return false;

      if (tab === 'source') {
        if (visualDirty) {
          try {
            const preview = applyVisualChangesToYaml(draft.base, { strict: true });
            setDraft({ ...draft, preview });
          } catch (reason) {
            showNotification(
              reason instanceof Error ? reason.message : t('notification.save_failed'),
              'error'
            );
            return false;
          }
        }
      } else {
        // Preserve field-level edits when the user only inspected the generated source.
        if (draft.edit !== undefined || visualParseError || draft.preview === undefined) {
          const result = loadVisualValuesFromYaml(content);
          if (!result.ok) {
            showNotification(
              t('config_management.visual_mode_unavailable_detail', { message: result.error }),
              'error'
            );
            return false;
          }
        }
        setDraft({ saved: draft.saved, base: draft.edit ?? draft.base });
      }

      setActiveTab(tab);
      localStorage.setItem('config-management:tab', tab);
      return true;
    },
    [
      activeTab,
      applyVisualChangesToYaml,
      content,
      diffModalOpen,
      draft,
      loadVisualValuesFromYaml,
      loading,
      saving,
      showNotification,
      t,
      visualDirty,
      visualParseError,
    ]
  );

  const validateDirtySidecars = useCallback(() => {
    const releaseValid =
      !requestBodyReleaseDirty || requestBodyReleaseRef.current?.validate() !== false;
    const auditValid = !requestBodyAuditDirty || requestBodyAuditRef.current?.validate() !== false;
    const importValid = !chatGptWebImportDirty || chatGptWebImportRef.current?.validate() !== false;
    const accountInfoValid =
      !chatGptWebAccountInfoDirty || chatGptWebAccountInfoRef.current?.validate() !== false;
    const loginProxyValid =
      !chatGptWebLoginProxyDirty || chatGptWebLoginProxyRef.current?.validate() !== false;
    const browserRegionValid =
      !chatGptWebBrowserRegionDirty || chatGptWebBrowserRegionRef.current?.validate() !== false;
    const sentinelValid =
      !chatGptWebSentinelDirty || chatGptWebSentinelRef.current?.validate() !== false;
    const usageCacheValid =
      !chatGptWebUsageCacheDirty || chatGptWebUsageCacheRef.current?.validate() !== false;
    if (
      releaseValid &&
      auditValid &&
      importValid &&
      accountInfoValid &&
      loginProxyValid &&
      browserRegionValid &&
      sentinelValid &&
      usageCacheValid
    )
      return true;
    if (!handleTabChange('visual')) return false;
    const invalidSection = !releaseValid
      ? 'request-body-release'
      : !auditValid
        ? 'request-body-audit'
        : !importValid
          ? 'config-chatgpt-web-import'
          : !accountInfoValid
            ? 'config-chatgpt-web-account-info'
            : !loginProxyValid
              ? 'config-chatgpt-web-login-proxy'
              : !browserRegionValid
                ? 'config-chatgpt-web-browser-region'
                : !sentinelValid
                  ? 'config-chatgpt-web-sentinel'
                  : 'config-chatgpt-web-usage-cache';
    navigate(`/config?section=${invalidSection}`, { replace: true });
    showNotification(t('config_management.settings_center.sidecar_validation_failed'), 'error');
    return false;
  }, [
    chatGptWebAccountInfoDirty,
    chatGptWebImportDirty,
    chatGptWebLoginProxyDirty,
    chatGptWebBrowserRegionDirty,
    chatGptWebSentinelDirty,
    chatGptWebUsageCacheDirty,
    navigate,
    requestBodyAuditDirty,
    requestBodyReleaseDirty,
    handleTabChange,
    showNotification,
    t,
  ]);

  const refreshSavedSnapshots = useCallback(
    async (
      version: ConfigWriteVersion | undefined,
      {
        reloadRelease = false,
        reloadAudit = false,
        reloadImport = false,
        reloadAccountInfo = false,
        reloadLoginProxy = false,
        reloadBrowserRegion = false,
        reloadSentinel = false,
        reloadUsageCache = false,
      } = {}
    ) => {
      const key = connectionGenerationKey;
      if (key !== currentConnectionKey.current) return false;
      const connection = apiClient.captureConnection();
      configLoadAbort.current?.abort();
      const controller = new AbortController();
      configLoadAbort.current = controller;
      try {
        const [latestContent] = await Promise.all([
          readConfigDocument(connection, controller.signal),
          reloadRelease
            ? (requestBodyReleaseRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadAudit
            ? (requestBodyAuditRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadImport
            ? (chatGptWebImportRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadAccountInfo
            ? (chatGptWebAccountInfoRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadLoginProxy
            ? (chatGptWebLoginProxyRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadBrowserRegion
            ? (chatGptWebBrowserRegionRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadSentinel
            ? (chatGptWebSentinelRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
          reloadUsageCache
            ? (chatGptWebUsageCacheRef.current?.reload() ?? Promise.resolve())
            : Promise.resolve(),
        ]);
        if (controller.signal.aborted || key !== currentConnectionKey.current) return false;
        if (version && !version.matchesSnapshot(latestContent.tag)) {
          throw Object.assign(new Error('config_changed'), { status: 412 });
        }
        loadedTag.current = latestContent.tag;
        applyYamlSnapshot(latestContent.yaml);
        return true;
      } catch (refreshError: unknown) {
        if (controller.signal.aborted || key !== currentConnectionKey.current) return false;
        if (isConfigConflict(refreshError)) throw refreshError;
        const message =
          refreshError instanceof Error
            ? refreshError.message
            : typeof refreshError === 'string'
              ? refreshError
              : '';
        showNotification(
          `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
          'error'
        );
        return false;
      }
    },
    [connectionGenerationKey, applyYamlSnapshot, showNotification, t]
  );

  const refreshSharedConfig = useCallback(async () => {
    try {
      useConfigStore.getState().clearCache();
      await useConfigStore.getState().fetchConfig(undefined, true);
    } catch (refreshError: unknown) {
      const message =
        refreshError instanceof Error
          ? refreshError.message
          : typeof refreshError === 'string'
            ? refreshError
            : '';
      showNotification(
        `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    }
  }, [showNotification, t]);

  const saveDirtySidecars = useCallback(
    async (
      snapshot: ConfigSidecarDirtySnapshot,
      version?: ConfigWriteVersion
    ): Promise<ConfigSidecarSaveResult> => {
      const savePanel = async (
        panel: { save: (version?: ConfigWriteVersion) => Promise<boolean> } | null
      ) => {
        if (!panel) return false;
        const saved = version ? await panel.save(version) : await panel.save();
        if (version?.conflict) throw Object.assign(new Error('config_changed'), { status: 412 });
        return saved;
      };
      const results: Array<{ id: ConfigSidecarPanelId; success: boolean }> = [];
      if (snapshot.release) {
        const panel = requestBodyReleaseRef.current;
        results.push({
          id: 'request-body-release',
          success: await savePanel(panel),
        });
      }
      if (snapshot.audit) {
        const panel = requestBodyAuditRef.current;
        results.push({
          id: 'request-body-audit',
          success: await savePanel(panel),
        });
      }
      if (snapshot.importSettings) {
        const panel = chatGptWebImportRef.current;
        results.push({
          id: 'config-chatgpt-web-import',
          success: await savePanel(panel),
        });
      }
      if (snapshot.accountInfo) {
        const panel = chatGptWebAccountInfoRef.current;
        results.push({
          id: 'config-chatgpt-web-account-info',
          success: await savePanel(panel),
        });
      }
      if (snapshot.loginProxy) {
        const panel = chatGptWebLoginProxyRef.current;
        results.push({
          id: 'config-chatgpt-web-login-proxy',
          success: await savePanel(panel),
        });
      }
      if (snapshot.browserRegion) {
        const panel = chatGptWebBrowserRegionRef.current;
        results.push({
          id: 'config-chatgpt-web-browser-region',
          success: await savePanel(panel),
        });
      }
      if (snapshot.sentinel) {
        const panel = chatGptWebSentinelRef.current;
        results.push({
          id: 'config-chatgpt-web-sentinel',
          success: await savePanel(panel),
        });
      }
      if (snapshot.usageCache) {
        const panel = chatGptWebUsageCacheRef.current;
        results.push({
          id: 'config-chatgpt-web-usage-cache',
          success: await savePanel(panel),
        });
      }

      const failedResult = results.find((result) => !result.success);
      if (failedResult) {
        setActiveTab('visual');
        localStorage.setItem('config-management:tab', 'visual');
        navigate(`/config?section=${failedResult.id}`, { replace: true });
      }

      return {
        succeeded: results.filter((result) => result.success).map((result) => result.id),
        failed: results.filter((result) => !result.success).map((result) => result.id),
      };
    },
    [navigate]
  );

  const showSidecarSaveSummary = useCallback(
    (result: ConfigSidecarSaveResult, yamlSaved: boolean) => {
      if (result.failed.length === 0) return;
      if (yamlSaved) {
        showNotification(t('config_management.settings_center.partial_save'), 'warning');
      } else if (result.succeeded.length > 0) {
        showNotification(t('config_management.settings_center.sidecar_partial_save'), 'warning');
      }
    },
    [showNotification, t]
  );

  const saveSidecarsWithoutYaml = useCallback(
    async (snapshot: ConfigSidecarDirtySnapshot, version?: ConfigWriteVersion) => {
      const result = await saveDirtySidecars(snapshot, version);
      if (result.succeeded.length > 0) {
        await refreshSavedSnapshots(version);
      }
      showSidecarSaveSummary(result, false);
      return result;
    },
    [refreshSavedSnapshots, saveDirtySidecars, showSidecarSaveSummary]
  );

  const handleConfirmSave = async () => {
    const key = connectionGenerationKey;
    if (diffConnectionKey.current !== key || loadedConnectionKey.current !== key) {
      showNotification(t('chatgpt_web.tls_trust_anchors.connection_changed'), 'error');
      return;
    }
    const connection = apiClient.captureConnection();
    configSaveAbort.current?.abort();
    const controller = new AbortController();
    configSaveAbort.current = controller;
    if (startupWriteBlocked) {
      showNotification(t('config_management.startup_read_only'), 'warning');
      return;
    }
    if (!validateDirtySidecars()) return;
    const sidecarSnapshot: ConfigSidecarDirtySnapshot = {
      release: requestBodyReleaseDirty,
      audit: requestBodyAuditDirty,
      importSettings: chatGptWebImportDirty,
      accountInfo: chatGptWebAccountInfoDirty,
      loginProxy: chatGptWebLoginProxyDirty,
      browserRegion: chatGptWebBrowserRegionDirty,
      sentinel: chatGptWebSentinelDirty,
      usageCache: chatGptWebUsageCacheDirty,
    };
    setSaving(true);
    try {
      const previousCommercialMode = readCommercialModeFromYaml(serverYaml);
      const nextCommercialMode = readCommercialModeFromYaml(mergedYaml);
      const commercialModeChanged = previousCommercialMode !== nextCommercialMode;

      const version = diffTag.current
        ? new ConfigWriteVersion(connection, diffTag.current, controller.signal)
        : undefined;
      await configFileApi.saveConfigYaml(mergedYaml, {
        previousContent: serverYaml,
        expectedContent: version ? undefined : diffBase.current,
        connection,
        signal: controller.signal,
        version,
      });
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      setDiffModalOpen(false);
      applyYamlSnapshot(mergedYaml);

      const sidecarResult = await saveDirtySidecars(sidecarSnapshot, version);
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      await refreshSavedSnapshots(version, {
        reloadRelease: !sidecarSnapshot.release,
        reloadAudit: !sidecarSnapshot.audit,
        reloadImport: !sidecarSnapshot.importSettings,
        reloadAccountInfo: !sidecarSnapshot.accountInfo,
        reloadLoginProxy: !sidecarSnapshot.loginProxy,
        reloadBrowserRegion: !sidecarSnapshot.browserRegion,
        reloadSentinel: !sidecarSnapshot.sentinel,
        reloadUsageCache: !sidecarSnapshot.usageCache,
      });
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      await refreshSharedConfig();
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;

      if (commercialModeChanged) {
        showNotification(t('notification.commercial_mode_restart_required'), 'warning');
      }

      if (sidecarResult.failed.length > 0) {
        showSidecarSaveSummary(sidecarResult, true);
      } else {
        showNotification(t('config_management.save_success'), 'success');
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      if (isConfigConflict(err)) {
        reportConflict();
        return;
      }
      const message = err instanceof Error ? err.message : '';
      showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
    } finally {
      if (key === currentConnectionKey.current) setSaving(false);
    }
  };

  const handleSave = async () => {
    const key = connectionGenerationKey;
    if (versionConflict || loadedConnectionKey.current !== key) return;
    const connection = apiClient.captureConnection();
    configSaveAbort.current?.abort();
    const controller = new AbortController();
    configSaveAbort.current = controller;
    if (startupWriteBlocked) {
      showNotification(t('config_management.startup_read_only'), 'warning');
      return;
    }
    if (!validateDirtySidecars()) return;
    const version = loadedTag.current
      ? new ConfigWriteVersion(connection, loadedTag.current, controller.signal)
      : undefined;

    if (
      !yamlDirty &&
      (requestBodyReleaseDirty ||
        requestBodyAuditDirty ||
        chatGptWebImportDirty ||
        chatGptWebAccountInfoDirty ||
        chatGptWebLoginProxyDirty ||
        chatGptWebBrowserRegionDirty ||
        chatGptWebSentinelDirty ||
        chatGptWebUsageCacheDirty)
    ) {
      const sidecarSnapshot: ConfigSidecarDirtySnapshot = {
        release: requestBodyReleaseDirty,
        audit: requestBodyAuditDirty,
        importSettings: chatGptWebImportDirty,
        accountInfo: chatGptWebAccountInfoDirty,
        loginProxy: chatGptWebLoginProxyDirty,
        browserRegion: chatGptWebBrowserRegionDirty,
        sentinel: chatGptWebSentinelDirty,
        usageCache: chatGptWebUsageCacheDirty,
      };
      setSaving(true);
      try {
        await saveSidecarsWithoutYaml(sidecarSnapshot, version);
      } catch (err) {
        if (controller.signal.aborted || key !== currentConnectionKey.current) return;
        if (isConfigConflict(err)) reportConflict();
        else showNotification(t('notification.save_failed'), 'error');
      } finally {
        if (key === currentConnectionKey.current) setSaving(false);
      }
      return;
    }

    if (yamlDirty && activeTab === 'visual' && visualParseError) {
      showNotification(t('config_management.visual_mode_save_blocked'), 'error');
      return;
    }

    setSaving(true);
    try {
      await apiKeysApi.waitForGroupUpdates();
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      const { yaml: latestServerYaml, tag } = await readConfigDocument(
        connection,
        controller.signal
      );
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      // The pre-diff refresh must not silently rebase stale form or source edits.
      const writesSource = activeTab === 'source' || hasSourceDraft;
      if (tag !== loadedTag.current || (writesSource && !tag && latestServerYaml !== draft.saved)) {
        reportConflict();
        return;
      }

      const latestDocument = parseDocument(latestServerYaml, { intAsBigInt: true });
      if (!writesSource && latestDocument.errors.length) {
        showNotification(
          t('config_management.visual_mode_latest_yaml_invalid', {
            message:
              latestDocument.errors[0]?.message ?? t('config_management.visual_mode_save_blocked'),
          }),
          'error'
        );
        return;
      }

      if (
        !tag &&
        !writesSource &&
        visualDirtyFields.length > 0 &&
        latestServerYaml !== draft.saved
      ) {
        // Older servers have no conditional writes. Rebase independent edits
        // (including immediately saved access rules) but never replace a
        // collection that another editor has changed since the form loaded.
        const latest = readVisualDocument(latestServerYaml);
        const changed = getNextDirtyFields(new Set(), latest, latest, baselineValues);
        if (visualDirtyFields.some((field) => changed.has(field))) {
          reportConflict();
          return;
        }
      }

      // Keep source-only keys and comments when applying subsequent form edits.
      const base = hasSourceDraft ? draft.base : latestServerYaml;
      const nextMergedYaml =
        activeTab === 'source'
          ? content
          : visualDirty
            ? applyVisualChangesToYaml(base, { strict: true })
            : base;
      const timeContext = (source: string) =>
        (parseYaml(source, { merge: true }) as { codex?: Record<string, unknown> } | null)?.codex?.[
          'time-context'
        ];
      if (
        (writesSource || visualDirtyFields.includes('codexTimeContext')) &&
        JSON.stringify(latestDocument.errors.length ? undefined : timeContext(latestServerYaml)) !==
          JSON.stringify(timeContext(nextMergedYaml))
      ) {
        try {
          const capability = await proxyIPApi.timeContext(apiClient.captureConnection());
          if (!capability.capabilities.codex_time_context) throw new Error();
        } catch {
          showNotification(t('proxy_ip.upgrade'), 'error');
          return;
        }
      }
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      // Only normalize a purely visual diff. Formatting and comments are edits in source mode.
      let diffOriginal = latestServerYaml;
      if (!writesSource) {
        try {
          diffOriginal = latestDocument.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
        } catch {
          /* keep raw on parse failure */
        }
      }

      if (diffOriginal === nextMergedYaml) {
        applyYamlSnapshot(latestServerYaml);
        if (
          requestBodyReleaseDirty ||
          requestBodyAuditDirty ||
          chatGptWebImportDirty ||
          chatGptWebAccountInfoDirty ||
          chatGptWebLoginProxyDirty ||
          chatGptWebBrowserRegionDirty ||
          chatGptWebSentinelDirty ||
          chatGptWebUsageCacheDirty
        ) {
          await saveSidecarsWithoutYaml(
            {
              release: requestBodyReleaseDirty,
              audit: requestBodyAuditDirty,
              importSettings: chatGptWebImportDirty,
              accountInfo: chatGptWebAccountInfoDirty,
              loginProxy: chatGptWebLoginProxyDirty,
              browserRegion: chatGptWebBrowserRegionDirty,
              sentinel: chatGptWebSentinelDirty,
              usageCache: chatGptWebUsageCacheDirty,
            },
            version
          );
          return;
        }
        showNotification(t('config_management.diff.no_changes'), 'info');
        return;
      }

      if (key !== currentConnectionKey.current) return;
      diffTag.current = tag;
      diffBase.current = latestServerYaml;
      diffConnectionKey.current = key;
      setServerYaml(diffOriginal);
      setMergedYaml(nextMergedYaml);
      setDiffModalOpen(true);
    } catch (err: unknown) {
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      if (isConfigConflict(err)) {
        reportConflict();
        return;
      }
      const message = err instanceof Error ? err.message : '';
      showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
    } finally {
      if (key === currentConnectionKey.current) setSaving(false);
    }
  };

  // Search functionality
  const performSearch = useCallback((query: string, direction: 'next' | 'prev' = 'next') => {
    if (!query || !editorRef.current?.view) return;

    const view = editorRef.current.view;
    const doc = view.state.doc.toString();
    const matches: number[] = [];
    const lowerQuery = query.toLowerCase();
    const lowerDoc = doc.toLowerCase();

    let pos = 0;
    while (pos < lowerDoc.length) {
      const index = lowerDoc.indexOf(lowerQuery, pos);
      if (index === -1) break;
      matches.push(index);
      pos = index + 1;
    }

    if (matches.length === 0) {
      setSearchResults({ current: 0, total: 0 });
      return;
    }

    // Find current match based on cursor position
    const selection = view.state.selection.main;
    const cursorPos = direction === 'prev' ? selection.from : selection.to;
    let currentIndex = 0;

    if (direction === 'next') {
      // Find next match after cursor
      for (let i = 0; i < matches.length; i++) {
        if (matches[i] > cursorPos) {
          currentIndex = i;
          break;
        }
        // If no match after cursor, wrap to first
        if (i === matches.length - 1) {
          currentIndex = 0;
        }
      }
    } else {
      // Find previous match before cursor
      for (let i = matches.length - 1; i >= 0; i--) {
        if (matches[i] < cursorPos) {
          currentIndex = i;
          break;
        }
        // If no match before cursor, wrap to last
        if (i === 0) {
          currentIndex = matches.length - 1;
        }
      }
    }

    const matchPos = matches[currentIndex];
    setSearchResults({ current: currentIndex + 1, total: matches.length });

    // Scroll to and select the match
    view.dispatch({
      selection: { anchor: matchPos, head: matchPos + query.length },
      scrollIntoView: true,
    });
    view.focus();
  }, []);

  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    // Do not auto-search on each keystroke. Clear previous results when query changes.
    if (!value) {
      setSearchResults({ current: 0, total: 0 });
      setLastSearchedQuery('');
    } else {
      setSearchResults({ current: 0, total: 0 });
    }
  }, []);

  const executeSearch = useCallback(
    (direction: 'next' | 'prev' = 'next') => {
      if (!searchQuery) return;
      setLastSearchedQuery(searchQuery);
      performSearch(searchQuery, direction);
    },
    [searchQuery, performSearch]
  );

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        executeSearch(e.shiftKey ? 'prev' : 'next');
      }
    },
    [executeSearch]
  );

  const handlePrevMatch = useCallback(() => {
    if (!lastSearchedQuery) return;
    performSearch(lastSearchedQuery, 'prev');
  }, [lastSearchedQuery, performSearch]);

  const handleNextMatch = useCallback(() => {
    if (!lastSearchedQuery) return;
    performSearch(lastSearchedQuery, 'next');
  }, [lastSearchedQuery, performSearch]);

  // Status text
  const statusText = (() => {
    const status = (full: string, short: string) => t(isMobile ? short : full);
    if (startupWriteBlocked)
      return status(
        'config_management.status_startup_read_only',
        'config_management.status_startup_read_only_short'
      );
    if (loading)
      return status('config_management.status_loading', 'config_management.status_loading_short');
    if (versionConflict) return t('config_management.version_conflict_short');
    if (error)
      return status(
        'config_management.status_load_failed',
        'config_management.status_load_failed_short'
      );
    if (disableControls)
      return status(
        'config_management.status_disconnected',
        'config_management.status_disconnected_short'
      );
    if (hasVisualModeError) return t('config_management.visual_mode_unavailable_short');
    if (hasVisualValidationErrors) return t('config_management.visual.validation_blocked_short');
    if (saving) return t('config_management.status_saving_short');
    if (isDirty) return t('config_management.status_dirty_short');
    return '';
  })();

  const handleReload = useCallback(() => {
    if (!isDirty) {
      void Promise.all([
        loadConfig(),
        requestBodyReleaseRef.current?.reload(),
        requestBodyAuditRef.current?.reload(),
        chatGptWebImportRef.current?.reload(),
        chatGptWebAccountInfoRef.current?.reload(),
        chatGptWebLoginProxyRef.current?.reload(),
        chatGptWebBrowserRegionRef.current?.reload(),
        chatGptWebSentinelRef.current?.reload(),
        chatGptWebUsageCacheRef.current?.reload(),
      ]);
      return;
    }

    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('config_management.reload_confirm_message'),
      confirmText: t('config_management.reload'),
      cancelText: t('common.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        await Promise.all([
          loadConfig(),
          requestBodyReleaseRef.current?.reload(),
          requestBodyAuditRef.current?.reload(),
          chatGptWebImportRef.current?.reload(),
          chatGptWebAccountInfoRef.current?.reload(),
          chatGptWebLoginProxyRef.current?.reload(),
          chatGptWebBrowserRegionRef.current?.reload(),
          chatGptWebSentinelRef.current?.reload(),
          chatGptWebUsageCacheRef.current?.reload(),
        ]);
      },
    });
  }, [isDirty, loadConfig, showConfirmation, t]);

  const blocked = versionConflict || error || hasVisualModeError || hasVisualValidationErrors;
  const saveDisabled =
    disableControls ||
    loading ||
    saving ||
    !isDirty ||
    versionConflict ||
    diffModalOpen ||
    (yamlDirty && (hasVisualModeError || hasVisualValidationErrors));
  return (
    <div className={styles.container}>
      {pageTransitionLayer && isCurrentLayer && isDirty && <ConfigDraftGuard />}
      <div className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{t('config_management.title')}</h1>
        <div className={styles.tabBar}>
          <button
            type="button"
            className={`${styles.tabItem} ${activeTab === 'visual' ? styles.tabActive : ''}`}
            aria-pressed={activeTab === 'visual'}
            onClick={() => handleTabChange('visual')}
            disabled={saving || loading}
          >
            {t('config_management.tabs.visual', { defaultValue: '可视化编辑' })}
          </button>
          <button
            type="button"
            className={`${styles.tabItem} ${activeTab === 'source' ? styles.tabActive : ''}`}
            aria-pressed={activeTab === 'source'}
            onClick={() => handleTabChange('source')}
            disabled={saving || loading}
          >
            {t('config_management.tabs.source', { defaultValue: '源代码编辑' })}
          </button>
        </div>
        {isCurrentLayer && (
          <div className={styles.toolbarActions}>
            {statusText && (
              <span role="status" className={styles.status} data-blocked={!!blocked}>
                {statusText}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReload}
              disabled={loading || saving}
              title={t('config_management.reload')}
              aria-label={t('config_management.reload')}
            >
              <IconRefreshCw size={16} />
            </Button>
            <Button
              type="button"
              size="sm"
              variant={isDirty ? 'primary' : 'secondary'}
              disabled={saveDisabled}
              onClick={handleSave}
              aria-label={t('config_management.save')}
            >
              <IconCheck size={15} /> {t('config_management.save')}
            </Button>
          </div>
        )}
      </div>
      <div className={styles.workspaceShell}>
        <div className={styles.content}>
          {versionConflict && (
            <div className="error-box" role="alert">
              {t('config_management.version_conflict')}
            </div>
          )}
          {error && <div className="error-box">{error}</div>}
          {!error && visualParseError && (
            <div className="error-box">
              {t('config_management.visual_mode_unavailable_detail', { message: visualParseError })}
            </div>
          )}

          <div hidden={activeTab !== 'visual'}>
            <VisualConfigEditor
              currentLayer={isCurrentLayer}
              visualActive={activeTab === 'visual'}
              openVisual={() => handleTabChange('visual')}
              sourceYaml={content}
              values={visualValues}
              baselineValues={baselineValues}
              validationErrors={visualValidationErrors}
              codexCustomModelValidationErrors={visualCodexCustomModelValidationErrors}
              hasPayloadValidationErrors={visualHasPayloadValidationErrors}
              disabled={disableControls || loading || saving || diffModalOpen}
              dirtyFields={visualDirtyFields}
              requestBodyDirty={requestBodyReleaseDirty || requestBodyAuditDirty}
              requestBodyErrorCount={requestBodyReleaseErrorCount + requestBodyAuditErrorCount}
              chatGptWebSentinelDirty={
                chatGptWebImportDirty ||
                chatGptWebAccountInfoDirty ||
                chatGptWebLoginProxyDirty ||
                chatGptWebBrowserRegionDirty ||
                chatGptWebSentinelDirty ||
                chatGptWebUsageCacheDirty
              }
              chatGptWebSentinelErrorCount={
                (chatGptWebImportDirty ? chatGptWebImportErrorCount : 0) +
                (chatGptWebAccountInfoDirty ? chatGptWebAccountInfoErrorCount : 0) +
                (chatGptWebLoginProxyDirty ? chatGptWebLoginProxyErrorCount : 0) +
                (chatGptWebBrowserRegionDirty ? chatGptWebBrowserRegionErrorCount : 0) +
                (chatGptWebSentinelDirty ? chatGptWebSentinelErrorCount : 0) +
                (chatGptWebUsageCacheDirty ? chatGptWebUsageCacheErrorCount : 0)
              }
              chatGptWebConnectionGenerationKey={connectionGenerationKey}
              renderRequestBodyPanels={({ focusTarget }) => (
                <>
                  <RequestBodyReleaseCard
                    key={'Release-' + connectionGenerationKey}
                    active={requestBodyActive}
                    ref={requestBodyReleaseRef}
                    disabled={disableControls}
                    externalSaving={saving}
                    embedded
                    focusTarget={focusTarget}
                    onDirtyChange={setRequestBodyReleaseDirty}
                    onErrorCountChange={setRequestBodyReleaseErrorCount}
                  />
                  <RequestBodyAuditCard
                    key={'Audit-' + connectionGenerationKey}
                    active={requestBodyActive}
                    ref={requestBodyAuditRef}
                    disabled={disableControls}
                    externalSaving={saving}
                    embedded
                    focusTarget={focusTarget}
                    onDirtyChange={setRequestBodyAuditDirty}
                    onErrorCountChange={setRequestBodyAuditErrorCount}
                  />
                </>
              )}
              renderChatGptWebSentinel={({ active, focusTarget }) => (
                <>
                  <ChatGptWebImportPanel
                    ref={chatGptWebImportRef}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                    onDirtyChange={setChatGptWebImportDirty}
                    onErrorCountChange={setChatGptWebImportErrorCount}
                  />
                  <ChatGptWebAccountInfoPanel
                    ref={chatGptWebAccountInfoRef}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                    onDirtyChange={setChatGptWebAccountInfoDirty}
                    onErrorCountChange={setChatGptWebAccountInfoErrorCount}
                  />
                  <ChatGptWebLoginProxyPanel
                    ref={chatGptWebLoginProxyRef}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                    onDirtyChange={setChatGptWebLoginProxyDirty}
                    onErrorCountChange={setChatGptWebLoginProxyErrorCount}
                  />
                  <ChatGptWebBrowserRegionPanel
                    ref={chatGptWebBrowserRegionRef}
                    active={active}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                    onDirtyChange={setChatGptWebBrowserRegionDirty}
                    onErrorCountChange={setChatGptWebBrowserRegionErrorCount}
                  />
                  <ChatGptWebUsageCachePanel
                    imageProfiles={{
                      mode: visualValues.chatgptWebImageUsageProfile,
                      overrides: visualValues.chatgptWebImageUsageModelProfiles,
                      models: visualValues.chatgptWebImageModels,
                      legacyModel: visualValues.images.imageModel,
                      dirty:
                        visualDirtyFields.includes('chatgptWebImageUsageProfile') ||
                        visualDirtyFields.includes('chatgptWebImageUsageModelProfiles'),
                      onChange: setVisualValues,
                    }}
                    ref={chatGptWebUsageCacheRef}
                    active={active}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                    onDirtyChange={setChatGptWebUsageCacheDirty}
                    onErrorCountChange={setChatGptWebUsageCacheErrorCount}
                  />
                  <ChatGptWebSentinelPanel
                    ref={chatGptWebSentinelRef}
                    active={active}
                    disabled={disableControls}
                    externalSaving={saving}
                    embedded
                    focusTarget={focusTarget}
                    onDirtyChange={setChatGptWebSentinelDirty}
                    onErrorCountChange={setChatGptWebSentinelErrorCount}
                  />
                </>
              )}
              onChange={setVisualValues}
            />
          </div>
          {activeTab === 'source' ? (
            <div className={styles.sourceWorkspace}>
              <div className={styles.sourceToolbar}>
                <div className={styles.searchInputWrapper}>
                  <Input
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={t('config_management.search_placeholder', {
                      defaultValue: '搜索配置内容...',
                    })}
                    disabled={disableControls || loading}
                    className={styles.searchInput}
                    rightElement={
                      <div className={styles.searchRight}>
                        {searchQuery && lastSearchedQuery === searchQuery && (
                          <span className={styles.searchCount}>
                            {searchResults.total > 0
                              ? `${searchResults.current} / ${searchResults.total}`
                              : t('config_management.search_no_results', {
                                  defaultValue: '无结果',
                                })}
                          </span>
                        )}
                        <button
                          type="button"
                          className={styles.searchButton}
                          onClick={() => executeSearch('next')}
                          disabled={!searchQuery || disableControls || loading}
                          title={t('config_management.search_button', { defaultValue: '搜索' })}
                        >
                          <IconSearch size={16} />
                        </button>
                      </div>
                    }
                  />
                </div>

                <div className={styles.searchActions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handlePrevMatch}
                    disabled={
                      !searchQuery || lastSearchedQuery !== searchQuery || searchResults.total === 0
                    }
                    title={t('config_management.search_prev', { defaultValue: '上一个' })}
                  >
                    <IconChevronUp size={16} />
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleNextMatch}
                    disabled={
                      !searchQuery || lastSearchedQuery !== searchQuery || searchResults.total === 0
                    }
                    title={t('config_management.search_next', { defaultValue: '下一个' })}
                  >
                    <IconChevronDown size={16} />
                  </Button>
                </div>
              </div>

              <div className={styles.editorWrapper}>
                <Suspense fallback={null}>
                  <LazyConfigSourceEditor
                    editorRef={editorRef}
                    value={content}
                    onChange={handleChange}
                    theme={resolvedTheme}
                    editable={!disableControls && !loading && !saving && !diffModalOpen}
                    placeholder={t('config_management.editor_placeholder')}
                  />
                </Suspense>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <DiffModal
        open={diffModalOpen}
        original={serverYaml}
        modified={mergedYaml}
        onConfirm={handleConfirmSave}
        onCancel={() => setDiffModalOpen(false)}
        loading={saving}
      />
    </div>
  );
}
