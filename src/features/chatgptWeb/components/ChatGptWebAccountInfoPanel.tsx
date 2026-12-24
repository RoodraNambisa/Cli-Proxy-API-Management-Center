import type { ConfigPanelHandle, PanelReloadIntent } from '@/components/config/panelHandle';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { Button } from '@/components/ui/Button';
import {
  isChatGptWebAccountInfoUnsupported,
  subscribeChatGptWebAccountInfoCapability,
} from '../accountInfoCapability';
import { parseInteger } from './accountInfoDraft';
import { AccountInfoDiagnostics, AccountInfoRawQuota } from './AccountInfoRecords';
import { AccountInfoRuntime } from './AccountInfoRuntime';
import { AccountInfoSettings } from './AccountInfoSettings';
import { useAccountInfoConnection } from './useAccountInfoConnection';
import { useAccountInfoDraft } from './useAccountInfoDraft';
import { useAccountInfoMessages } from './useAccountInfoMessages';
import { useAccountInfoRecords } from './useAccountInfoRecords';
import { useAccountInfoSave, useAccountInfoSnapshot } from './useAccountInfoRequests';
import {
  useConfigPanelDisclosure,
  usePanelFeedback,
} from '@/components/config/useConfigPanelDisclosure';
import styles from './ChatGptWebSentinelPanel.module.scss';

export type ChatGptWebAccountInfoPanelHandle = ConfigPanelHandle;

type ChatGptWebAccountInfoPanelProps = {
  active?: boolean;
  disabled?: boolean;
  connectionGenerationKey?: string;
  externalSaving?: boolean;
  focusTarget?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
};

const POLL_INTERVAL_MS = 5000;

function useAccountInfoPanel(
  active: boolean,
  disabled: boolean,
  connectionGenerationKey: string,
  expanded: boolean,
  setExpanded: (expanded: boolean) => void
) {
  const connection = useAccountInfoConnection(connectionGenerationKey, active, disabled);
  const { generation, readConnection } = connection;
  const previousGenerationRef = useRef(generation);
  const hasLoadedRef = useRef(false);
  const messages = useAccountInfoMessages();

  const editor = useAccountInfoDraft(connection, setExpanded, messages);
  const { snapshot, generationReady, changeConnection, hasEdits } = editor;
  const { diagnostics, rawQuota, stopRecords, resetRecords, syncRecords } = useAccountInfoRecords(
    connection,
    snapshot,
    generationReady,
    messages
  );
  const requests = useAccountInfoSnapshot(connection, editor, syncRecords, messages);
  const {
    loading,
    loadError,
    unsupported,
    loadSnapshot,
    stopSnapshot,
    cancelSnapshot,
    pendingSnapshot,
    resetStatus,
    synchronizeUnsupported,
  } = requests;
  const { save, saving, isSaving, abortSaveRefresh } = useAccountInfoSave(
    connection,
    editor,
    requests,
    setExpanded,
    messages
  );

  const stopRequests = useCallback(() => {
    stopSnapshot();
    abortSaveRefresh();
    stopRecords();
  }, [abortSaveRefresh, stopRecords, stopSnapshot]);

  useEffect(() => {
    const previous = previousGenerationRef.current;
    const connectionChanged = previous !== generation;
    previousGenerationRef.current = generation;
    if (connectionChanged) {
      stopSnapshot();
      abortSaveRefresh();
      resetRecords();
      hasLoadedRef.current = false;
      resetStatus(generation.key);
      changeConnection(isSaving(previous));
    }
    if (!active || disabled) {
      // No baseline was received if the initial read is still pending.
      if (!generationReady && pendingSnapshot(generation)) hasLoadedRef.current = false;
      stopRequests();
      return;
    }
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      void loadSnapshot({
        notify: !connectionChanged,
        preserveDirty: hasEdits(),
        retryUnsupported: false,
      });
    }
  }, [
    abortSaveRefresh,
    active,
    changeConnection,
    disabled,
    generation,
    generationReady,
    pendingSnapshot,
    hasEdits,
    loadSnapshot,
    resetRecords,
    resetStatus,
    isSaving,
    stopRequests,
    stopSnapshot,
  ]);

  useEffect(() => {
    if (
      disabled ||
      unsupported ||
      loadError ||
      !active ||
      !expanded ||
      !hasLoadedRef.current ||
      !generationReady
    )
      return;
    const timer = window.setInterval(() => {
      if (isSaving(generation) || pendingSnapshot()) return;
      void loadSnapshot({ notify: false, background: true });
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [
    active,
    disabled,
    expanded,
    generation,
    generationReady,
    loadError,
    loadSnapshot,
    pendingSnapshot,
    isSaving,
    unsupported,
  ]);

  useEffect(() => {
    return () => {
      hasLoadedRef.current = false;
      cancelSnapshot();
      abortSaveRefresh();
    };
  }, [abortSaveRefresh, cancelSnapshot]);

  useEffect(() => {
    const sync = (key: string, next: boolean) => {
      if (key !== readConnection().generation.key) return;
      synchronizeUnsupported(next);
      if (next) stopRequests();
    };
    const { key } = readConnection().generation;
    sync(key, isChatGptWebAccountInfoUnsupported(key));
    return subscribeChatGptWebAccountInfoCapability(sync);
  }, [readConnection, stopRequests, synchronizeUnsupported]);

  const reload = useCallback(
    async (intent: PanelReloadIntent = 'discard') => {
      const live = readConnection();
      if (!live.mounted || live.generation !== generation || live.disabled || isSaving(generation))
        return;
      if (!live.active && !hasLoadedRef.current && !hasEdits()) return;
      hasLoadedRef.current = true;
      await loadSnapshot({
        notify: false,
        preserveDirty: intent === 'preserve',
        retryUnsupported: true,
      });
    },
    [generation, hasEdits, loadSnapshot, readConnection, isSaving]
  );

  const refresh = useCallback(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  return {
    editor,
    diagnostics,
    rawQuota,
    save,
    reload,
    refresh,
    saving,
    loading,
    loadError,
    unsupported,
    liveMessage: messages.liveMessage,
    t: messages.t,
  };
}

export const ChatGptWebAccountInfoPanel = forwardRef<
  ChatGptWebAccountInfoPanelHandle,
  ChatGptWebAccountInfoPanelProps
>(function ChatGptWebAccountInfoPanel(
  {
    active = true,
    disabled = false,
    connectionGenerationKey = '',
    externalSaving = false,
    focusTarget,
    onDirtyChange,
    onErrorCountChange,
  },
  ref
) {
  const { id, expanded, setExpanded, onExpandedChange } = useConfigPanelDisclosure(
    'config-chatgpt-web-account-info',
    focusTarget
  );
  const {
    editor,
    diagnostics,
    rawQuota,
    save,
    reload,
    refresh,
    saving,
    loading,
    loadError,
    unsupported,
    liveMessage,
    t,
  } = useAccountInfoPanel(active, disabled, connectionGenerationKey, expanded, setExpanded);
  const {
    snapshot,
    generationReady,
    generationConflict,
    draft,
    dirty,
    errors,
    updateField,
    confirmRetainedDraft,
    validate,
    reset,
  } = editor;
  const errorCount =
    Object.keys(errors).length + (loadError ? 1 : 0) + (generationConflict ? 1 : 0);
  const busy = disabled || externalSaving || saving;
  const confirmDisabled = busy || loading || unsupported || !generationReady;
  const controlsDisabled = confirmDisabled || !snapshot || generationConflict;
  const recordsDisabled = busy || !generationReady;
  const periodicMinutes = parseInteger(draft.periodicMinutes, 0, 10080);
  const periodicSummary =
    periodicMinutes !== null && periodicMinutes > 0
      ? t('chatgpt_web.account_info.periodic_every', { minutes: periodicMinutes })
      : t('chatgpt_web.account_info.periodic_off');
  const resetDisabled = externalSaving || saving;

  usePanelFeedback(dirty, errorCount, onDirtyChange, onErrorCountChange);
  useImperativeHandle(ref, () => ({ save, reload, reset, validate }), [
    save,
    reload,
    reset,
    validate,
  ]);

  return (
    <>
      <span className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </span>
      <ConfigDisclosure
        id={id}
        title={t('chatgpt_web.account_info.title')}
        description={t('chatgpt_web.account_info.description')}
        summary={t('chatgpt_web.account_info.summary', {
          state: t(
            draft.autoRefreshEnabled
              ? 'chatgpt_web.account_info.auto_refresh_on'
              : 'chatgpt_web.account_info.auto_refresh_off'
          ),
          workers: draft.workers,
          ttl: draft.ttlMinutes,
          periodic: periodicSummary,
        })}
        expanded={dirty || expanded || errorCount > 0}
        onExpandedChange={onExpandedChange}
        dirty={dirty}
        errorCount={errorCount}
        actions={
          dirty ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={resetDisabled}
              onClick={reset}
            >
              {t('chatgpt_web.account_info.reset')}
            </Button>
          ) : undefined
        }
      >
        <div className={styles.embeddedContent} aria-busy={loading}>
          {generationConflict ? (
            <div className={styles.generationWarning} role="alert">
              <span>
                {generationReady
                  ? t('chatgpt_web.account_info.connection_changed_draft_retained')
                  : t('chatgpt_web.account_info.connection_changed_loading')}
              </span>
              <Button
                id="chatgpt-web-account-info-confirm-draft"
                type="button"
                variant="secondary"
                size="sm"
                disabled={confirmDisabled}
                onClick={confirmRetainedDraft}
              >
                {t('chatgpt_web.account_info.confirm_draft')}
              </Button>
            </div>
          ) : null}
          <AccountInfoSettings
            draft={draft}
            errors={errors}
            controlsDisabled={controlsDisabled}
            onChange={updateField}
            periodicRefreshSupported={snapshot?.config['periodic-refresh-minutes'] !== undefined}
            diagnosticsSupported={diagnostics.supported}
            rawQuotaSupported={rawQuota.supported}
          />
          <AccountInfoRuntime
            snapshot={snapshot}
            loading={loading}
            loadError={loadError}
            unsupported={unsupported}
            generationReady={generationReady}
            refreshDisabled={busy || dirty || unsupported || generationConflict}
            onRefresh={refresh}
          />
          <AccountInfoDiagnostics
            state={diagnostics}
            enabled={draft.diagnosticsEnabled}
            disabled={recordsDisabled}
          />
          <AccountInfoRawQuota
            state={rawQuota}
            enabled={draft.rawQuotaResponseEnabled}
            disabled={recordsDisabled}
          />
        </div>
      </ConfigDisclosure>
    </>
  );
});
