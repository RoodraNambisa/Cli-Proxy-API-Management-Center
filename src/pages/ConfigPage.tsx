import { proxyIPApi } from '@/services/api/proxyIp';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { ConfigWriteVersion, isConfigConflict } from '@/services/api/configVersion';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useConfigPanels,
  saveChangedPanels,
  type PanelSaveResult,
} from '@/features/config/useConfigPanels';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { resolveConfigSection } from '@/components/config/configCatalog';
import { useNavigate, useLocation } from 'react-router-dom';
import { parse as parseYaml, parseDocument } from 'yaml';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { ConfigSourceWorkspace } from '@/features/config/ConfigSourceWorkspace';
import { IconCheck, IconRefreshCw } from '@/components/ui/icons';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { RequestBodyAuditCard } from '@/components/config/RequestBodyAuditCard';
import { RequestBodyReleaseCard } from '@/components/config/RequestBodyReleaseCard';
import { ChatGptWebAccountInfoPanel } from '@/features/chatgptWeb/components/ChatGptWebAccountInfoPanel';
import { ChatGptWebImportPanel } from '@/features/chatgptWeb/components/ChatGptWebImportPanel';
import { ChatGptWebSentinelPanel } from '@/features/chatgptWeb/components/ChatGptWebSentinelPanel';
import { ChatGptWebLoginProxyPanel } from '@/features/chatgptWeb/components/ChatGptWebLoginProxyPanel';
import { ChatGptWebBrowserRegionPanel } from '@/features/chatgptWeb/components/ChatGptWebBrowserRegionPanel';
import { ChatGptWebUsageCachePanel } from '@/features/chatgptWeb/components/ChatGptWebUsageCachePanel';
import { DiffModal } from '@/components/config/DiffModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { readVisualDocument } from '@/features/config/document/read';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useNotificationStore, useAuthStore, useConfigStore } from '@/stores';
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

function normalizedYaml(source: string, doc = parseDocument(source, { intAsBigInt: true })) {
  try {
    return doc.errors.length
      ? source
      : doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
  } catch {
    return source;
  }
}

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
  const panels = useConfigPanels();
  const { bindings, changed, reload } = panels;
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
  const startupWriteBlocked = startupMutationsBlocked(startup);
  const disableControls =
    connectionStatus !== 'connected' ||
    startupWriteBlocked ||
    loadedConnectionKey.current !== connectionGenerationKey;
  const hasSourceDraft = draft.base !== draft.saved;
  const yamlDirty =
    draft.edit !== undefined ? draft.edit !== draft.saved : hasSourceDraft || visualDirty;
  const isDirty = yamlDirty || changed.length > 0;
  const hasVisualModeError = activeTab === 'visual' && !!visualParseError;
  const hasVisualValidationErrors =
    activeTab === 'visual' &&
    (Object.values(visualValidationErrors).some(Boolean) ||
      visualHasCodexCustomModelValidationErrors ||
      visualHasPayloadValidationErrors);

  const reportConflict = () => {
    setVersionConflict(true);
    setDiffModalOpen(false);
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

  const validateDirtySidecars = () => {
    const invalid = changed.filter(({ ref }) => ref.current?.validate() !== true);
    if (!invalid.length) return true;
    if (!handleTabChange('visual')) return false;
    navigate('/config?section=' + invalid[0].id, { replace: true });
    showNotification(t('config_management.settings_center.sidecar_validation_failed'), 'error');
    return false;
  };

  const refreshSavedSnapshots = useCallback(
    async (version: ConfigWriteVersion | undefined, reloadUnedited = false) => {
      const key = connectionGenerationKey;
      if (key !== currentConnectionKey.current) return false;
      const connection = apiClient.captureConnection();
      configLoadAbort.current?.abort();
      const controller = new AbortController();
      configLoadAbort.current = controller;
      try {
        const [latestContent] = await Promise.all([
          readConfigDocument(connection, controller.signal),
          reloadUnedited ? reload(changed) : undefined,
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
    [connectionGenerationKey, applyYamlSnapshot, showNotification, t, changed, reload]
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
    async (version: ConfigWriteVersion | undefined, signal: AbortSignal) => {
      const result = await saveChangedPanels(changed, version, signal);
      if (result.failed.length) {
        setActiveTab('visual');
        localStorage.setItem('config-management:tab', 'visual');
        navigate('/config?section=' + result.failed[0], { replace: true });
      }
      return result;
    },
    [changed, navigate]
  );

  const showSidecarSaveSummary = useCallback(
    (result: PanelSaveResult, yamlSaved: boolean) => {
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
    async (version: ConfigWriteVersion | undefined, signal: AbortSignal) => {
      const result = await saveDirtySidecars(version, signal);
      if (result.succeeded.length > 0) {
        await refreshSavedSnapshots(version);
      }
      showSidecarSaveSummary(result, false);
      return result;
    },
    [refreshSavedSnapshots, saveDirtySidecars, showSidecarSaveSummary]
  );

  // The comparison can never write a stale draft. Use the loaded baseline,
  // not the new server version, to render what the user actually edited.
  const compareConflict = async () => {
    if (!versionConflict || !yamlDirty || saving || loading || !isCurrentLayer) return;
    const key = connectionGenerationKey;
    if (loadedConnectionKey.current !== key) return;
    const controller = new AbortController();
    configLoadAbort.current?.abort();
    configLoadAbort.current = controller;
    const connection = apiClient.captureConnection();
    setLoading(true);
    try {
      const { yaml } = await readConfigDocument(connection, controller.signal);
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      const visualOnly = activeTab === 'visual' && visualDirty;
      const local = visualOnly ? applyVisualChangesToYaml(draft.base, { strict: true }) : content;
      const remote = visualOnly && !hasSourceDraft ? normalizedYaml(yaml) : yaml;
      setServerYaml(remote);
      setMergedYaml(local);
      setDiffModalOpen(true);
    } catch (err) {
      if (!controller.signal.aborted && key === currentConnectionKey.current)
        showNotification(
          err instanceof Error ? err.message : t('notification.refresh_failed'),
          'error'
        );
    } finally {
      if (!controller.signal.aborted && key === currentConnectionKey.current) setLoading(false);
    }
  };

  const handleConfirmSave = async () => {
    if (versionConflict || !diffModalOpen) return;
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

      const sidecarResult = await saveDirtySidecars(version, controller.signal);
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      await refreshSavedSnapshots(version, true);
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

    if (!yamlDirty && changed.length > 0) {
      setSaving(true);
      try {
        await saveSidecarsWithoutYaml(version, controller.signal);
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
      const diffOriginal = writesSource
        ? latestServerYaml
        : normalizedYaml(latestServerYaml, latestDocument);

      if (diffOriginal === nextMergedYaml) {
        applyYamlSnapshot(latestServerYaml);
        if (changed.length > 0) {
          await saveSidecarsWithoutYaml(version, controller.signal);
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
    if (versionConflict) return '';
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

  const handleReload = () => {
    const refresh = async () => {
      if (currentConnectionKey.current !== connectionGenerationKey) return;
      await Promise.all([loadConfig(), reload()]);
    };
    if (!isDirty) {
      void refresh();
      return;
    }
    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('config_management.reload_confirm_message'),
      confirmText: t('config_management.reload'),
      cancelText: t('common.cancel'),
      variant: 'danger',
      onConfirm: refresh,
    });
  };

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
        {versionConflict && isCurrentLayer && (
          <div className={styles.conflict}>
            <span role="alert">{t('config_management.version_conflict')}</span>
            {yamlDirty && (
              <Button
                size="sm"
                type="button"
                variant="secondary"
                disabled={disableControls || loading || saving || diffModalOpen}
                onClick={() => void compareConflict()}
              >
                {t('config_diff_privacy.compare')}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className={styles.workspaceShell}>
        <div className={styles.content}>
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
              requestBodyDirty={panels.request.dirty}
              requestBodyErrorCount={panels.request.errors}
              chatGptWebSentinelDirty={panels.web.dirty}
              chatGptWebSentinelErrorCount={panels.web.errors}
              chatGptWebConnectionGenerationKey={connectionGenerationKey}
              renderRequestBodyPanels={({ focusTarget }) => (
                <>
                  <RequestBodyReleaseCard
                    key={'Release-' + connectionGenerationKey}
                    active={requestBodyActive}
                    {...bindings.release}
                    disabled={disableControls}
                    externalSaving={saving}
                    embedded
                    focusTarget={focusTarget}
                  />
                  <RequestBodyAuditCard
                    key={'Audit-' + connectionGenerationKey}
                    active={requestBodyActive}
                    {...bindings.audit}
                    disabled={disableControls}
                    externalSaving={saving}
                    embedded
                    focusTarget={focusTarget}
                  />
                </>
              )}
              renderChatGptWebSentinel={({ active, focusTarget }) => (
                <>
                  <ChatGptWebImportPanel
                    {...bindings.importSettings}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                  />
                  <ChatGptWebAccountInfoPanel
                    {...bindings.accountInfo}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                  />
                  <ChatGptWebLoginProxyPanel
                    {...bindings.loginProxy}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                  />
                  <ChatGptWebBrowserRegionPanel
                    {...bindings.browserRegion}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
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
                    {...bindings.usageCache}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    connectionGenerationKey={connectionGenerationKey}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                  />
                  <ChatGptWebSentinelPanel
                    {...bindings.sentinel}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    externalSaving={saving}
                    embedded
                    focusTarget={focusTarget}
                  />
                </>
              )}
              onChange={setVisualValues}
            />
          </div>
          {activeTab === 'source' ? (
            <ConfigSourceWorkspace
              content={content}
              onChange={handleChange}
              disabled={disableControls || loading}
              readOnly={saving || diffModalOpen}
              query={searchQuery}
              setQuery={setSearchQuery}
            />
          ) : null}
        </div>
      </div>

      <DiffModal
        open={diffModalOpen}
        original={serverYaml}
        modified={mergedYaml}
        onConfirm={versionConflict ? undefined : handleConfirmSave}
        onCancel={() => setDiffModalOpen(false)}
        loading={saving}
      />
    </div>
  );
}
