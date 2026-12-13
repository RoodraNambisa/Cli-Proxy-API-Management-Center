import { proxyIPApi } from '@/services/api/proxyIp';
import { apiClient } from '@/services/api/client';
import {
  KeyGroupSession,
  KeyUpdateInterrupted,
  updateKeyGroup,
} from '@/features/config/keyGroupSession';
import { ConfigWriteVersion, isConfigConflict } from '@/services/api/configVersion';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  useConfigPanels,
  saveChangedPanels,
  type PanelSaveResult,
} from '@/features/config/useConfigPanels';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import { SERVER_ID_MISMATCH } from '@/services/api/serverIdentity';
import { resolveConfigSection } from '@/components/config/configCatalog';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  parseConfigHead,
  parseConfigStream,
  parseEditableHead,
  requirePersistedConfig,
  serializeConfigStream,
  splitConfigStream,
  yamlParserView,
} from '@/features/config/document/stream';
import type { ChangeSet } from '@codemirror/state';
import { applySourceEdit, sourceEditorText } from '@/features/config/document/sourceText';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { ConfigSourceWorkspace } from '@/features/config/ConfigSourceWorkspace';
import { IconCheck, IconRefreshCw } from '@/components/ui/icons';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { RequestPanels, ChatGptWebPanels } from '@/features/config/ConfigEmbeddedPanels';
import { DiffModal } from '@/components/config/DiffModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { readConfigDocument, overlapsVisualEdits } from '@/features/config/document/snapshot';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useNotificationStore, useAuthStore, useConfigStore } from '@/stores';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores/useStartupStatusStore';
import {
  configFileApi,
  requireYamlDocumentSupport,
  type ConfigYamlEncoding,
} from '@/services/api/configFile';
import { apiKeysApi, createGroupUpdates } from '@/services/api/apiKeys';
import styles from './ConfigPage.module.scss';

type ConfigEditorTab = 'visual' | 'source';
type PendingReadback = {
  expected: string;
  previous?: string;
  version?: ConfigWriteVersion;
  restartFields?: string[];
};

// A source preview only becomes the form's backing document after an edit.
type ConfigDraft = {
  saved: string;
  base: string;
  preview?: string;
  edit?: string;
};

// A changed instance already has a persistent inline warning.
function isInstanceMismatch(error: unknown) {
  return (error as { code?: unknown } | null)?.code === SERVER_ID_MISMATCH;
}

function normalizedYaml(source: string) {
  try {
    return serializeConfigStream(parseEditableHead(source));
  } catch {
    // A conflict review can still show a damaged remote file, read-only.
    return source;
  }
}

function saveSettings({ doc, first }: ReturnType<typeof parseConfigHead>) {
  requirePersistedConfig(doc);
  if (first.includes('<<')) doc.setSchema('1.2', { merge: true });
  const settings = doc.toJS();
  return {
    commercialMode: Boolean(settings?.['commercial-mode']),
    timeContext: settings?.codex?.['time-context'],
  };
}

function previousSettings(source: string) {
  try {
    return saveSettings(parseConfigHead(source));
  } catch {
    // Allow a user to repair invalid server YAML in source mode.
    return undefined;
  }
}

export function ConfigPage() {
  // Display metadata can change on any response. Only an actual change of
  // login or target may discard a draft or retire a CodeMirror history.
  const session = useAuthStore((state) =>
    JSON.stringify([state.apiBase, state.managementAccessPath, state.connectionGeneration ?? 0])
  );
  return <ConfigSession key={session} connectionGenerationKey={session} />;
}

function ConfigSession({ connectionGenerationKey }: { connectionGenerationKey: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pageTransitionLayer = usePageTransitionLayer();
  const isCurrentLayer = pageTransitionLayer ? pageTransitionLayer.isCurrentLayer : true;
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const serverIdMismatch = useInlineServerMismatch(isCurrentLayer);
  const connected = connectionStatus === 'connected' && !serverIdMismatch;
  const [connection] = useState(() => apiClient.captureConnection());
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
  const sourceBase = draft.preview ?? draft.base;
  const content = draft.edit ?? sourceBase;
  const editorBase = useMemo(
    () => (activeTab === 'source' ? sourceEditorText(sourceBase) : ''),
    [activeTab, sourceBase]
  );
  // Embedded previews consume the settings document, never the entire stream.
  // Keep parsing off the source editor's keystroke path.
  const baseStream = useMemo(() => {
    const { first, multiple } = splitConfigStream(draft.base);
    return { first: yamlParserView(first), multiple };
  }, [draft.base]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const panels = useConfigPanels();
  const { bindings, changed, reload } = panels;
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [serverYaml, setServerYaml] = useState('');
  const [mergedYaml, setMergedYaml] = useState('');
  const currentConnectionKey = useRef(connectionGenerationKey);
  const [editorRevision, resetEditor] = useState(0);
  const loadedTag = useRef<string | undefined>(undefined);
  const diffTag = useRef<string | undefined>(undefined);
  const diffBase = useRef('');
  const loadedEncoding = useRef<ConfigYamlEncoding>('utf-8');
  const commercialModeChanged = useRef(false);
  const [versionConflict, setVersionConflict] = useState(false);
  const [readback, setReadback] = useState<PendingReadback>();
  const [pendingLimits, setPendingLimits] = useState(0);
  const [keyRevision, setKeyRevision] = useState(0);
  const loadedConnectionKey = useRef('');
  const diffConnectionKey = useRef('');
  const configLoadAbort = useRef<AbortController | null>(null);
  const configSaveAbort = useRef<AbortController | null>(null);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const startupWriteBlocked = startupMutationsBlocked(startup);
  const disableControls =
    !connected ||
    !!readback ||
    startupWriteBlocked ||
    loadedConnectionKey.current !== connectionGenerationKey;
  const hasSourceDraft = draft.base !== draft.saved;
  const yamlDirty =
    draft.edit !== undefined ? draft.edit !== draft.saved : hasSourceDraft || visualDirty;
  const isDirty = yamlDirty || changed.length > 0;
  const hasUnsavedChanges = isDirty || pendingLimits > 0 || !!readback;
  const hasVisualModeError = activeTab === 'visual' && !!visualParseError;
  const hasVisualValidationErrors =
    activeTab === 'visual' &&
    (Object.values(visualValidationErrors).some(Boolean) ||
      visualHasCodexCustomModelValidationErrors ||
      visualHasPayloadValidationErrors);

  const reportConflict = useCallback(() => {
    setReadback(undefined);
    setVersionConflict(true);
    setDiffModalOpen(false);
  }, []);

  const verifyDocumentTail = useCallback(
    (expected: string, latest: string) => {
      if (expected === latest) return;
      const { tail } = splitConfigStream(expected);
      const actual = splitConfigStream(latest);
      if (actual.tail === tail || (!tail && !actual.multiple)) return;
      // A successful response is not permission to discard a draft if the
      // server unexpectedly rewrote or removed later documents.
      setDraft((previous) => ({ ...previous, saved: latest }));
      showNotification(t('yaml_documents.changed'), 'error');
      throw Object.assign(new Error('config_changed'), { status: 412 });
    },
    [showNotification, t]
  );

  const applyYamlSnapshot = useCallback(
    (nextContent: string) => {
      // Replacing the document via the value prop creates an undoable
      // transaction. Start a fresh history only when adopting a baseline.
      resetEditor((value) => value + 1);
      setDraft({ saved: nextContent, base: nextContent });
      setServerYaml(nextContent);
      setMergedYaml(nextContent);
      loadVisualValuesFromYaml(nextContent);
    },
    [loadVisualValuesFromYaml]
  );

  const keyUpdates = useMemo(
    () =>
      createGroupUpdates(async (patch) => {
        const key = connectionGenerationKey;
        if (
          disableControls ||
          loading ||
          saving ||
          diffModalOpen ||
          !isCurrentLayer ||
          key !== currentConnectionKey.current ||
          versionConflict
        )
          throw new Error(t('config_management.version_conflict'));
        if (hasSourceDraft || activeTab !== 'visual')
          throw new Error(t('key_workspace.source_first'));

        const controller = new AbortController();
        configSaveAbort.current = controller;
        setSaving(true);
        try {
          if (baseStream.multiple) {
            await requireYamlDocumentSupport(connection, controller.signal);
          }
          const next = await updateKeyGroup(
            patch,
            { yaml: draft.saved, tag: loadedTag.current },
            controller.signal,
            { baseline: baselineValues, edited: visualDirtyFields }
          );
          controller.signal.throwIfAborted();
          if (key !== currentConnectionKey.current)
            throw new Error(t('chatgpt_web.tls_trust_anchors.connection_changed'));
          if (!next) {
            reportConflict();
            return;
          }
          verifyDocumentTail(draft.saved, next.yaml);
          // Form edits are still tracked relative to their original typed fields.
          // Only the backing document changes. A source edit cannot be rebased this way.
          if (visualDirty) {
            setDraft({ base: next.yaml, saved: next.yaml });
          } else {
            applyYamlSnapshot(next.yaml);
          }
          loadedTag.current = next.tag;
          loadedEncoding.current = next.encoding ?? 'utf-8';
          useConfigStore.getState().clearCache('api-keys');
        } catch (e) {
          if (controller.signal.aborted || key !== currentConnectionKey.current)
            throw new KeyUpdateInterrupted();
          if (!isConfigConflict(e)) throw e;
          reportConflict();
          throw new KeyUpdateInterrupted();
        } finally {
          if (!controller.signal.aborted && key === currentConnectionKey.current) setSaving(false);
        }
      }),
    [
      activeTab,
      applyYamlSnapshot,
      baselineValues,
      baseStream.multiple,
      connection,
      connectionGenerationKey,
      diffModalOpen,
      disableControls,
      draft.saved,
      hasSourceDraft,
      isCurrentLayer,
      loading,
      reportConflict,
      saving,
      t,
      versionConflict,
      verifyDocumentTail,
      visualDirty,
      visualDirtyFields,
    ]
  );
  const keySession = useMemo(
    () => ({
      updates: keyUpdates,
      pending: pendingLimits,
      setPending: setPendingLimits,
      revision: keyRevision,
      conflict: versionConflict,
    }),
    [keyUpdates, pendingLimits, keyRevision, versionConflict]
  );

  const loadConfig = useCallback(
    async (discardLimits = false) => {
      configLoadAbort.current?.abort();
      const controller = new AbortController();
      configLoadAbort.current = controller;
      const key = connectionGenerationKey;
      setLoading(true);
      setError('');
      try {
        const {
          yaml: data,
          tag,
          encoding,
        } = await readConfigDocument(connection, controller.signal);
        if (controller.signal.aborted || key !== currentConnectionKey.current) return;
        loadedConnectionKey.current = key;
        loadedTag.current = tag;
        loadedEncoding.current = encoding ?? 'utf-8';
        setReadback(undefined);
        setVersionConflict(false);
        setDiffModalOpen(false);
        if (discardLimits) {
          setPendingLimits(0);
          setKeyRevision((value) => value + 1);
        }
        applyYamlSnapshot(data);
      } catch (err: unknown) {
        if (controller.signal.aborted || key !== currentConnectionKey.current) return;
        const message = err instanceof Error ? err.message : t('notification.refresh_failed');
        setError(message);
      } finally {
        if (!controller.signal.aborted && key === currentConnectionKey.current) setLoading(false);
      }
    },
    [connection, connectionGenerationKey, applyYamlSnapshot, t]
  );

  useLayoutEffect(() => {
    currentConnectionKey.current = connectionGenerationKey;
    return () => {
      currentConnectionKey.current = '';
      configLoadAbort.current?.abort();
      configSaveAbort.current?.abort();
    };
  }, [connectionGenerationKey]);

  const loadForConnection = useEffectEvent(() => void loadConfig());
  useEffect(() => {
    if (connected && loadedConnectionKey.current !== connectionGenerationKey) loadForConnection();
  }, [connected, connectionGenerationKey]);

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
    (value: string, changes?: ChangeSet) => {
      if (visualParseError) clearVisualParseError();
      // Apply consecutive editor transactions to the latest raw draft. Undo
      // to the original LF view also restores all its original line breaks.
      setDraft((previous) => ({
        ...previous,
        edit:
          value === editorBase
            ? undefined
            : applySourceEdit(previous.edit ?? sourceBase, value, changes),
      }));
    },
    [clearVisualParseError, editorBase, sourceBase, visualParseError]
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
    async (check: PendingReadback, reloadUnedited = false) => {
      const { version, expected, previous, restartFields } = check;
      const key = connectionGenerationKey;
      if (key !== currentConnectionKey.current) return false;
      configLoadAbort.current?.abort();
      const controller = new AbortController();
      configLoadAbort.current = controller;
      try {
        const [latestContent] = await Promise.all([
          readConfigDocument(connection, controller.signal),
          reloadUnedited ? reload(changed) : undefined,
        ]);
        if (controller.signal.aborted || key !== currentConnectionKey.current) return false;
        if (latestContent.yaml !== expected) {
          // Proxies can serve an HTML sign-in page with HTTP 200. Do not
          // adopt that document in place of an acknowledged local edit.
          requirePersistedConfig(parseConfigHead(latestContent.yaml).doc);
          verifyDocumentTail(expected, latestContent.yaml);
        }
        // A normalized head can differ from the submitted text. A byte-for-byte
        // return of the old file, however, cannot confirm a changed draft.
        if (
          (version && !version.matchesSnapshot(latestContent.tag)) ||
          (previous !== undefined && previous !== expected && latestContent.yaml === previous)
        ) {
          throw Object.assign(new Error('config_changed'), { status: 412 });
        }
        loadedTag.current = latestContent.tag;
        loadedEncoding.current = latestContent.encoding ?? 'utf-8';
        setReadback(undefined);
        applyYamlSnapshot(latestContent.yaml);
        if (restartFields) {
          const fields = restartFields.join(', ');
          showNotification(
            fields
              ? t('yaml_documents.restart_fields', {
                  fields,
                  defaultValue: 'Configuration saved. Restart the service to apply {{fields}}.',
                })
              : t('yaml_documents.restart', {
                  defaultValue: 'Configuration saved. Restart the service to apply all changes.',
                }),
            'warning'
          );
        } else if (previous !== undefined && commercialModeChanged.current) {
          showNotification(t('notification.commercial_mode_restart_required'), 'warning');
        }

        return true;
      } catch (refreshError: unknown) {
        if (controller.signal.aborted || key !== currentConnectionKey.current) return false;
        if (isConfigConflict(refreshError)) throw refreshError;
        // A lost response must never trigger a second mutation. Keep the draft
        // and offer a read-only retry against this exact write version.
        setReadback(check);
        return false;
      }
    },
    [
      connection,
      connectionGenerationKey,
      applyYamlSnapshot,
      changed,
      reload,
      verifyDocumentTail,
      showNotification,
      t,
    ]
  );

  const refreshSharedConfig = useCallback(async () => {
    if (connectionGenerationKey !== currentConnectionKey.current) return;
    try {
      useConfigStore.getState().clearCache();
      await useConfigStore.getState().fetchConfig(undefined, true);
    } catch (refreshError: unknown) {
      if (connectionGenerationKey !== currentConnectionKey.current) return;
      if (isInstanceMismatch(refreshError)) return;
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
  }, [connectionGenerationKey, showNotification, t]);

  const saveDirtySidecars = useCallback(
    async (version: ConfigWriteVersion | undefined, signal: AbortSignal, expected: string) => {
      const result = await saveChangedPanels(changed, version, signal, async (previousWrite) => {
        // Without If-Match a legacy panel could drop a document added since
        // load. Check again before each write, including after a YAML save.
        const current = await readConfigDocument(connection, signal);
        signal.throwIfAborted();
        if (
          current.tag ||
          (current.encoding ?? 'utf-8') !== loadedEncoding.current ||
          (!previousWrite && current.yaml !== expected)
        )
          throw Object.assign(new Error('config_changed'), { status: 412 });
        if (previousWrite && current.yaml !== expected) {
          verifyDocumentTail(expected, current.yaml);
          parseConfigStream(current.yaml);
        }
      });
      signal.throwIfAborted();
      if (result.failed.length) {
        setActiveTab('visual');
        localStorage.setItem('config-management:tab', 'visual');
        navigate('/config?section=' + result.failed[0], { replace: true });
      }
      return result;
    },
    [changed, connection, navigate, verifyDocumentTail]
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
    async (version: ConfigWriteVersion | undefined, signal: AbortSignal, expected: string) => {
      // Panel-only writes can also cause the server to re-encode config.yaml.
      const { multiple } = parseConfigStream(expected);
      if (multiple) await requireYamlDocumentSupport(connection, signal);
      const result = await saveDirtySidecars(version, signal, expected);
      if (result.succeeded.length > 0) {
        await refreshSavedSnapshots({ version, expected });
      }
      signal.throwIfAborted();
      showSidecarSaveSummary(result, false);
      return result;
    },
    [connection, refreshSavedSnapshots, saveDirtySidecars, showSidecarSaveSummary]
  );

  // The comparison can never write a stale draft. Use the loaded baseline,
  // not the new server version, to render what the user actually edited.
  const compareConflict = async () => {
    if (!connected || !versionConflict || !yamlDirty || saving || loading || !isCurrentLayer)
      return;
    const key = connectionGenerationKey;
    if (loadedConnectionKey.current !== key) return;
    const controller = new AbortController();
    configLoadAbort.current?.abort();
    configLoadAbort.current = controller;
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
      if (isInstanceMismatch(err)) return;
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
    if (!connected || versionConflict || !diffModalOpen) return;
    const key = connectionGenerationKey;
    if (diffConnectionKey.current !== key || loadedConnectionKey.current !== key) {
      showNotification(t('chatgpt_web.tls_trust_anchors.connection_changed'), 'error');
      return;
    }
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
      const version = diffTag.current
        ? new ConfigWriteVersion(connection, diffTag.current, controller.signal)
        : undefined;
      const result = await configFileApi.saveConfigYaml(mergedYaml, {
        previousContent: diffBase.current,
        encoding: loadedEncoding.current,
        expectedContent: version ? undefined : diffBase.current,
        connection,
        signal: controller.signal,
        version,
      });
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      setDiffModalOpen(false);
      const sidecarResult = await saveDirtySidecars(version, controller.signal, mergedYaml);
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      const verified = await refreshSavedSnapshots(
        {
          version,
          expected: mergedYaml,
          previous: diffBase.current,
          restartFields: result?.restartRequired ? result.restartFields : undefined,
        },
        true
      );
      if (!verified || controller.signal.aborted || key !== currentConnectionKey.current) return;
      await refreshSharedConfig();
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;

      if (sidecarResult.failed.length > 0) {
        showSidecarSaveSummary(sidecarResult, true);
      } else if (!result?.restartRequired) {
        showNotification(t('config_management.save_success'), 'success');
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      if (isConfigConflict(err)) {
        reportConflict();
        return;
      }
      if (isInstanceMismatch(err)) return;
      if ((err as { code?: string })?.code === 'config_save_unconfirmed') setDiffModalOpen(false);
      const message = err instanceof Error ? err.message : '';
      showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
    } finally {
      if (key === currentConnectionKey.current) setSaving(false);
    }
  };

  const handleSave = async () => {
    const key = connectionGenerationKey;
    if (!connected || readback || versionConflict || loadedConnectionKey.current !== key) return;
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
        await saveSidecarsWithoutYaml(version, controller.signal, draft.saved);
      } catch (err) {
        if (controller.signal.aborted || key !== currentConnectionKey.current) return;
        if (isInstanceMismatch(err)) return;
        if (isConfigConflict(err)) reportConflict();
        else
          showNotification(
            err instanceof Error ? err.message : t('notification.save_failed'),
            'error'
          );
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
      const {
        yaml: latestServerYaml,
        tag,
        encoding,
      } = await readConfigDocument(connection, controller.signal);
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      // The pre-diff refresh must not silently rebase stale form or source edits.
      const writesSource = activeTab === 'source' || hasSourceDraft;
      if (
        tag !== loadedTag.current ||
        (encoding ?? 'utf-8') !== loadedEncoding.current ||
        ((writesSource || tag) && latestServerYaml !== draft.saved)
      ) {
        reportConflict();
        return;
      }

      let diffOriginal = latestServerYaml;
      if (!writesSource) {
        try {
          diffOriginal = serializeConfigStream(parseEditableHead(latestServerYaml));
        } catch (error) {
          showNotification(
            t('config_management.visual_mode_latest_yaml_invalid', {
              message:
                error instanceof Error
                  ? error.message
                  : t('config_management.visual_mode_save_blocked'),
            }),
            'error'
          );
          return;
        }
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
        if (overlapsVisualEdits(latestServerYaml, baselineValues, visualDirtyFields)) {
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
      // The strict visual writer already validated every suffix document
      // and copied it verbatim. Only a source draft can change that suffix.
      const next = saveSettings(
        writesSource ? parseConfigStream(nextMergedYaml) : parseConfigHead(nextMergedYaml)
      );
      const previous = previousSettings(latestServerYaml);
      if (
        (writesSource || visualDirtyFields.includes('codexTimeContext')) &&
        JSON.stringify(previous?.timeContext) !== JSON.stringify(next.timeContext)
      ) {
        try {
          const capability = await proxyIPApi.timeContext(connection);
          if (!capability.capabilities.codex_time_context) throw new Error();
        } catch {
          if (controller.signal.aborted || key !== currentConnectionKey.current) return;
          showNotification(t('proxy_ip.upgrade'), 'error');
          return;
        }
      }
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      if (diffOriginal === nextMergedYaml) {
        applyYamlSnapshot(latestServerYaml);
        if (changed.length > 0) {
          await saveSidecarsWithoutYaml(version, controller.signal, latestServerYaml);
          return;
        }
        showNotification(t('config_management.diff.no_changes'), 'info');
        return;
      }

      if (key !== currentConnectionKey.current) return;
      commercialModeChanged.current = (previous?.commercialMode ?? false) !== next.commercialMode;
      diffTag.current = tag;
      diffBase.current = latestServerYaml;
      diffConnectionKey.current = key;
      setServerYaml(diffOriginal);
      setMergedYaml(nextMergedYaml);
      setDiffModalOpen(true);
    } catch (err: unknown) {
      if (controller.signal.aborted || key !== currentConnectionKey.current) return;
      if (isInstanceMismatch(err)) return;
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
    if (serverIdMismatch) return '';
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
    if (readback) return '';
    if (disableControls)
      return status(
        'config_management.status_disconnected',
        'config_management.status_disconnected_short'
      );
    if (hasVisualModeError) return t('config_management.visual_mode_unavailable_short');
    if (hasVisualValidationErrors) return t('config_management.visual.validation_blocked_short');
    if (saving) return t('config_management.status_saving_short');
    if (pendingLimits > 0 && (activeTab !== 'visual' || section?.pageId !== 'global-credentials'))
      return t('key_workspace.pending', { count: pendingLimits });
    if (isDirty) return t('config_management.status_dirty_short');
    return '';
  })();

  const recheck = async () => {
    if (!connected || !readback || loading || saving) return;
    setLoading(true);
    try {
      if (await refreshSavedSnapshots(readback)) {
        await refreshSharedConfig();
        if (connectionGenerationKey === currentConnectionKey.current)
          showNotification(
            t('yaml_documents.confirmed', { defaultValue: 'Server configuration confirmed.' }),
            'success'
          );
      }
    } catch (err) {
      if (isConfigConflict(err)) reportConflict();
    } finally {
      if (connectionGenerationKey === currentConnectionKey.current) setLoading(false);
    }
  };

  const handleReload = () => {
    const refresh = async () => {
      if (currentConnectionKey.current !== connectionGenerationKey) return;
      await Promise.all([loadConfig(true), reload()]);
    };
    if (!hasUnsavedChanges) {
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
      {pageTransitionLayer && isCurrentLayer && hasUnsavedChanges && <ConfigDraftGuard />}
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
              disabled={!connected || loading || saving}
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
        {serverIdMismatch && isCurrentLayer && (
          <div role="alert" className={styles.conflict}>
            {t('server_identity.changed')}
          </div>
        )}
        {!serverIdMismatch && readback && isCurrentLayer && (
          <div className={styles.conflict}>
            <span role="alert">
              {t('yaml_documents.unconfirmed', {
                defaultValue:
                  'The save request was sent, but the server content could not be confirmed. Your edits have been kept.',
              })}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={!connected || loading || saving}
              onClick={() => void recheck()}
            >
              {t('yaml_documents.recheck', { defaultValue: 'Check again' })}
            </Button>
          </div>
        )}
        {!serverIdMismatch && versionConflict && isCurrentLayer && (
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
          {error && !serverIdMismatch && <div className="error-box">{error}</div>}
          {!error && visualParseError && (
            <div className="error-box">
              {t('config_management.visual_mode_unavailable_detail', { message: visualParseError })}
            </div>
          )}

          {baseStream.multiple && !error && !visualParseError && (
            <div role="note" className={styles.status}>
              {t('yaml_documents.scope')}
            </div>
          )}
          <div hidden={activeTab !== 'visual'}>
            <KeyGroupSession.Provider value={keySession}>
              <VisualConfigEditor
                currentLayer={isCurrentLayer}
                visualActive={activeTab === 'visual'}
                openVisual={() => handleTabChange('visual')}
                sourceYaml={baseStream.first}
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
                  <RequestPanels
                    key={connectionGenerationKey}
                    bindings={bindings}
                    active={requestBodyActive}
                    disabled={disableControls}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                  />
                )}
                renderChatGptWebSentinel={({ active, focusTarget }) => (
                  <ChatGptWebPanels
                    bindings={bindings}
                    connectionGenerationKey={connectionGenerationKey}
                    active={active && activeTab === 'visual' && isCurrentLayer}
                    disabled={disableControls}
                    externalSaving={saving}
                    focusTarget={focusTarget}
                    values={visualValues}
                    dirtyFields={visualDirtyFields}
                    onChange={setVisualValues}
                  />
                )}
                onChange={setVisualValues}
              />
            </KeyGroupSession.Provider>
          </div>
          {activeTab === 'source' && loadedConnectionKey.current === connectionGenerationKey ? (
            <ConfigSourceWorkspace
              key={editorRevision}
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
        open={diffModalOpen && !serverIdMismatch}
        original={serverYaml}
        modified={mergedYaml}
        onConfirm={versionConflict || !connected ? undefined : handleConfirmSave}
        onCancel={() => setDiffModalOpen(false)}
        loading={saving}
      />
    </div>
  );
}
