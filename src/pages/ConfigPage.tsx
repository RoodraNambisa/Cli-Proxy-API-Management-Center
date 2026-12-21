import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { resolveConfigSection } from '@/components/config/configCatalog';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { KeyGroupSession } from '@/components/config/KeyGroupSession';
import { useConfigPanels } from '@/features/config/useConfigPanels';
import { useEditorDraft, type EditorDraft } from '@/features/config/editor/useEditorDraft';
import { useEditorRequests } from '@/features/config/editor/useEditorRequests';
import { useKeyGroupEdits } from '@/features/config/editor/useKeyGroupEdits';
import {
  useConfigSnapshots,
  type ConfigSnapshots,
} from '@/features/config/editor/useConfigSnapshots';
import { useConfigWrites } from '@/features/config/editor/useConfigWrites';
import { localComparison, type EditorDiff } from '@/features/config/editor/savePlan';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { ConfigSourceWorkspace } from '@/features/config/ConfigSourceWorkspace';
import { IconCheck, IconRefreshCw } from '@/components/ui/icons';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { RequestPanels, ChatGptWebPanels } from '@/features/config/ConfigEmbeddedPanels';
import { DiffModal } from '@/components/config/DiffModal';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useNotificationStore, useAuthStore } from '@/stores';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores/useStartupStatusStore';
import styles from '@/styles/views/ConfigPage.module.scss';

export function ConfigPage() {
  // Display metadata can change on any response. Only an actual change of
  // login or target may discard a draft or retire a CodeMirror history.
  const session = useAuthStore(managementConnectionKey);
  return <ConfigSession key={session} connectionGenerationKey={session} />;
}

function ConfigSession({ connectionGenerationKey }: { connectionGenerationKey: string }) {
  const { t } = useTranslation();
  const pageTransitionLayer = usePageTransitionLayer();
  const isCurrentLayer = pageTransitionLayer ? pageTransitionLayer.isCurrentLayer : true;
  const showNotification = useNotificationStore((state) => state.showNotification);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const serverIdMismatch = useInlineServerMismatch(isCurrentLayer);
  const connected = connectionStatus === 'connected' && !serverIdMismatch;
  const startup = useStartupStatusStore((state) => state.snapshot);
  const isMobile = useMediaQuery('(max-width: 768px)');
  const feedback = { t, showNotification };
  const { search } = useLocation();
  const section = resolveConfigSection(new URLSearchParams(search).get('section'));
  const { requests, loading, saving } = useEditorRequests(connectionGenerationKey);
  const [diff, setDiff] = useState<EditorDiff>();
  const [searchQuery, setSearchQuery] = useState('');
  const form = useVisualConfig();
  const panels = useConfigPanels();
  const locked = loading || saving || !!diff;
  const draft = useEditorDraft(form, !!section?.targetId, locked, feedback);
  const snapshots = useConfigSnapshots(requests, connected, draft, panels, setDiff, feedback);
  const { error, loaded, readback } = snapshots;
  const startupWriteBlocked = startupMutationsBlocked(startup);
  const disableControls = !connected || readback || startupWriteBlocked || !loaded;
  const keys = useKeyGroupEdits(
    requests,
    !disableControls && !locked && isCurrentLayer,
    draft,
    form,
    snapshots,
    t
  );
  const writes = useConfigWrites(requests, snapshots, draft, panels.changed, feedback, {
    connected,
    startupWriteBlocked,
    setDiff,
  });

  const { activeTab, baseStream, handleTabChange } = draft;
  const { visualParseError, visualValues, visualDirtyFields, setVisualValues } = form;
  const { bindings } = panels;
  const isDirty = draft.yamlDirty || panels.changed.length > 0;
  const hasUnsavedChanges = isDirty || keys.session.pending > 0 || readback;
  const requestBodyActive =
    isCurrentLayer && activeTab === 'visual' && section?.pageId === 'global-request';
  const visualIssue = activeTab === 'visual' ? visualStatus(form) : undefined;
  const busy = loading || saving;
  const controls = {
    busy,
    isCurrentLayer,
    serverIdMismatch,
    isDirty,
    reloadDisabled: !connected || busy,
    compareDisabled: disableControls || locked,
    saveDisabled:
      disableControls ||
      locked ||
      !isDirty ||
      snapshots.versionConflict ||
      (draft.yamlDirty && !!visualIssue),
    blocked: !!(snapshots.versionConflict || error || visualIssue),
  };
  const pendingLimits =
    activeTab === 'visual' && section?.pageId === 'global-credentials' ? 0 : keys.session.pending;
  function statusText() {
    const { versionConflict } = snapshots;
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
    if (visualIssue) return t(visualIssue);
    if (saving) return t('config_management.status_saving_short');
    if (pendingLimits > 0) return t('key_workspace.pending', { count: pendingLimits });
    if (isDirty) return t('config_management.status_dirty_short');
    return '';
  }

  return (
    <div className={styles.container}>
      {pageTransitionLayer && isCurrentLayer && hasUnsavedChanges && <ConfigDraftGuard />}
      <EditorHeader
        draft={draft}
        snapshots={snapshots}
        controls={controls}
        statusText={statusText()}
        handleReload={() => snapshots.handleReload(hasUnsavedChanges, keys.discard)}
        handleSave={() => writes.prepare(form)}
        compareConflict={() => snapshots.compareConflict(() => localComparison(draft, form))}
      />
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
            <KeyGroupSession.Provider value={keys.session}>
              <VisualConfigEditor
                currentLayer={isCurrentLayer}
                visualActive={activeTab === 'visual'}
                openVisual={() => handleTabChange('visual')}
                sourceYaml={baseStream.first}
                values={visualValues}
                baselineValues={form.baselineValues}
                validationErrors={form.visualValidationErrors}
                codexCustomModelValidationErrors={form.visualCodexCustomModelValidationErrors}
                hasPayloadValidationErrors={form.visualHasPayloadValidationErrors}
                disabled={disableControls || locked}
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
          {activeTab === 'source' && loaded ? (
            <ConfigSourceWorkspace
              key={draft.editorRevision}
              content={draft.content}
              onChange={draft.handleChange}
              disabled={disableControls || loading}
              readOnly={saving || !!diff}
              query={searchQuery}
              setQuery={setSearchQuery}
            />
          ) : null}
        </div>
      </div>

      <DiffModal
        open={!!diff && !serverIdMismatch}
        storagePolicy={form.storageDefaults}
        original={diff?.original ?? draft.saved}
        modified={diff?.modified ?? draft.saved}
        onConfirm={
          diff?.kind === 'save' && !snapshots.versionConflict && connected
            ? () => writes.confirm(diff)
            : undefined
        }
        onCancel={() => setDiff(undefined)}
        loading={saving}
      />
    </div>
  );
}

function visualStatus(form: ReturnType<typeof useVisualConfig>) {
  if (form.visualParseError) return 'config_management.visual_mode_unavailable_short';
  if (
    Object.values(form.visualValidationErrors).some(Boolean) ||
    form.visualHasCodexCustomModelValidationErrors ||
    form.visualHasPayloadValidationErrors
  ) {
    return 'config_management.visual.validation_blocked_short';
  }
}

type HeaderProps = {
  draft: Pick<EditorDraft, 'activeTab' | 'handleTabChange' | 'yamlDirty'>;
  snapshots: Pick<ConfigSnapshots, 'versionConflict' | 'readback' | 'recheck'>;
  statusText: string;
  controls: {
    busy: boolean;
    isCurrentLayer: boolean;
    serverIdMismatch: boolean;
    isDirty: boolean;
    saveDisabled: boolean;
    reloadDisabled: boolean;
    compareDisabled: boolean;
    blocked: boolean;
  };
  handleReload: () => void;
  handleSave: () => Promise<void>;
  compareConflict: () => Promise<void>;
};

function EditorHeader({
  draft,
  snapshots,
  controls,
  statusText,
  handleReload,
  handleSave,
  compareConflict,
}: HeaderProps) {
  const { t } = useTranslation();
  const { activeTab, handleTabChange, yamlDirty } = draft;
  const { versionConflict, readback, recheck } = snapshots;
  const {
    busy,
    isCurrentLayer,
    serverIdMismatch,
    isDirty,
    saveDisabled,
    reloadDisabled,
    compareDisabled,
    blocked,
  } = controls;
  return (
    <div className={styles.pageHeader} role="region" aria-label={t('config_management.title')}>
      <h1 className={styles.pageTitle}>{t('config_management.title')}</h1>
      <div className={styles.tabBar}>
        <button
          type="button"
          className={`${styles.tabItem} ${activeTab === 'visual' ? styles.tabActive : ''}`}
          aria-pressed={activeTab === 'visual'}
          onClick={() => handleTabChange('visual')}
          disabled={busy}
        >
          {t('config_management.tabs.visual', { defaultValue: '可视化编辑' })}
        </button>
        <button
          type="button"
          className={`${styles.tabItem} ${activeTab === 'source' ? styles.tabActive : ''}`}
          aria-pressed={activeTab === 'source'}
          onClick={() => handleTabChange('source')}
          disabled={busy}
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
            disabled={reloadDisabled}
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
            disabled={reloadDisabled}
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
              disabled={compareDisabled}
              onClick={() => void compareConflict()}
            >
              {t('config_diff_privacy.compare')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
