import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { isConfigConflict } from '@/services/api/configVersion';
import { useConfigStore, useNotificationStore } from '@/stores';
import { readConfigDocument } from '../document/snapshot';
import type { useConfigPanels } from '../useConfigPanels';
import {
  verifySavedDocument,
  type DocumentSnapshot,
  type LoadedRevision,
  type PendingReadback,
} from './documentChecks';
import { isInstanceMismatch, notifyRestart, type EditorFeedback } from './feedback';
import type { EditorDraft } from './useEditorDraft';
import type { EditorRequests } from './useEditorRequests';
import type { EditorDiff } from './savePlan';

type SyncIssue = { kind: 'conflict' } | { kind: 'readback'; check: PendingReadback };
type PanelRefresh = Pick<ReturnType<typeof useConfigPanels>, 'changed' | 'reload'>;

async function refreshSharedConfig(
  requests: EditorRequests,
  { t, showNotification }: EditorFeedback
) {
  if (!requests.current()) return;
  try {
    useConfigStore.getState().clearCache();
    await useConfigStore.getState().fetchConfig(undefined, true);
  } catch (refreshError: unknown) {
    if (!requests.current()) return;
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
}

export function useConfigSnapshots(
  requests: EditorRequests,
  connected: boolean,
  { adopt, verifyDocumentTail }: Pick<EditorDraft, 'adopt' | 'verifyDocumentTail'>,
  panels: PanelRefresh,
  setDiff: (diff: EditorDiff | undefined) => void,
  feedback: EditorFeedback
) {
  const { t, showNotification } = feedback;
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const revision = useRef<LoadedRevision | undefined>(undefined);
  const [error, setError] = useState('');
  const [issue, setIssue] = useState<SyncIssue>();
  const loaded = revision.current?.key === requests.key;
  const reportConflict = useCallback(() => {
    setIssue({ kind: 'conflict' });
    setDiff(undefined);
  }, [setDiff]);

  const accept = useCallback(
    (snapshot: DocumentSnapshot, preserveForm = false) => {
      revision.current = {
        key: requests.key,
        tag: snapshot.tag,
        encoding: snapshot.encoding ?? 'utf-8',
      };
      adopt(snapshot.yaml, preserveForm);
    },
    [requests, adopt]
  );

  async function loadConfig(onDiscard?: () => void) {
    if (!requests.current()) return;
    const signal = requests.startRead();
    requests.setLoading(true);
    setError('');
    try {
      const snapshot = await readConfigDocument(requests.connection, signal);
      if (!requests.current(signal)) return;
      setIssue(undefined);
      setDiff(undefined);
      onDiscard?.();
      accept(snapshot);
    } catch (err) {
      if (requests.current(signal))
        setError(err instanceof Error ? err.message : t('notification.refresh_failed'));
    } finally {
      if (requests.current(signal)) requests.setLoading(false);
    }
  }

  function handleReload(hasUnsavedChanges: boolean, discard: () => void) {
    const refresh = async () => {
      if (!requests.current()) return;
      await Promise.all([
        loadConfig(discard),
        panels.reload([], hasUnsavedChanges ? 'discard' : 'preserve'),
      ]);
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
  }

  // A language or metadata change must not reload the editor's draft.
  const loadForConnection = useEffectEvent(() => void loadConfig());
  useEffect(() => {
    if (connected && revision.current?.key !== requests.key) loadForConnection();
  }, [connected, requests.key]);

  async function refreshSavedSnapshots(check: PendingReadback, reloadUnedited = false) {
    if (!requests.current()) return false;
    const signal = requests.startRead();
    try {
      const [snapshot] = await Promise.all([
        readConfigDocument(requests.connection, signal),
        reloadUnedited ? panels.reload(panels.changed) : undefined,
      ]);
      if (!requests.current(signal)) return false;
      verifySavedDocument(check, snapshot, verifyDocumentTail);
      setIssue(undefined);
      accept(snapshot);
      notifyRestart(feedback, check.restartFields, check.commercialModeChanged);
      return true;
    } catch (err) {
      if (!requests.current(signal)) return false;
      if (isConfigConflict(err)) throw err;
      // Preserve the exact version for a read-only retry. The write may
      // already have completed, so a failed read must never replay it.
      setIssue({ kind: 'readback', check });
      return false;
    }
  }

  async function recheck() {
    if (!connected || issue?.kind !== 'readback' || !requests.current()) return;
    requests.setLoading(true);
    try {
      if (await refreshSavedSnapshots(issue.check)) {
        await refreshSharedConfig(requests, feedback);
        if (requests.current())
          showNotification(
            t('yaml_documents.confirmed', { defaultValue: 'Server configuration confirmed.' }),
            'success'
          );
      }
    } catch (err) {
      if (requests.current() && isConfigConflict(err)) reportConflict();
    } finally {
      if (requests.current()) requests.setLoading(false);
    }
  }

  async function compareConflict(local: () => string) {
    if (!connected || issue?.kind !== 'conflict' || !loaded || !requests.current()) return;
    const signal = requests.startRead();
    requests.setLoading(true);
    try {
      const { yaml } = await readConfigDocument(requests.connection, signal);
      if (requests.current(signal)) setDiff({ kind: 'compare', original: yaml, modified: local() });
    } catch (err) {
      if (requests.current(signal) && !isInstanceMismatch(err))
        showNotification(
          err instanceof Error ? err.message : t('notification.refresh_failed'),
          'error'
        );
    } finally {
      if (requests.current(signal)) requests.setLoading(false);
    }
  }

  return {
    loaded,
    revision,
    error,
    readback: issue?.kind === 'readback',
    versionConflict: issue?.kind === 'conflict',
    accept,
    handleReload,
    reportConflict,
    refreshSavedSnapshots,
    refreshSharedConfig: () => refreshSharedConfig(requests, feedback),
    recheck,
    compareConflict,
  };
}

export type ConfigSnapshots = ReturnType<typeof useConfigSnapshots>;
