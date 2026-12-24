import { managementErrorStatus } from '@/utils/managementError';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient, chatGptWebApi } from '@/services/api';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type {
  ChatGptWebAccountInfoDiagnosticsSnapshot,
  ChatGptWebAccountInfoRawQuotaSnapshot,
  ChatGptWebAccountInfoSnapshot,
} from '@/types';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';
import type { AccountInfoConnection } from './useAccountInfoConnection';
import type { AccountInfoMessages } from './useAccountInfoMessages';
import { useStoredDisclosure } from '@/components/config/useConfigPanelDisclosure';

type RecordSnapshot =
  | ChatGptWebAccountInfoDiagnosticsSnapshot
  | ChatGptWebAccountInfoRawQuotaSnapshot;

type RecordSource<T extends RecordSnapshot> = {
  kind: 'diagnostics' | 'raw_quota';
  field: 'diagnostics-enabled' | 'raw-quota-response-enabled';
  storageKey: string;
  load: (connection: ApiClientConnectionSnapshot, signal: AbortSignal) => Promise<T>;
  clear: (connection: ApiClientConnectionSnapshot) => Promise<T>;
  isUnsupported: (status?: number) => boolean;
};

const diagnosticsSource: RecordSource<ChatGptWebAccountInfoDiagnosticsSnapshot> = {
  kind: 'diagnostics',
  field: 'diagnostics-enabled',
  storageKey: 'config-management:chatgpt-web-account-info-diagnostics-expanded',
  load: (connection, signal) => chatGptWebApi.getAccountInfoDiagnostics(connection, signal),
  clear: (connection) => chatGptWebApi.clearAccountInfoDiagnostics(connection),
  isUnsupported: (status) => status === 404,
};

const rawQuotaSource: RecordSource<ChatGptWebAccountInfoRawQuotaSnapshot> = {
  kind: 'raw_quota',
  field: 'raw-quota-response-enabled',
  storageKey: 'config-management:chatgpt-web-account-info-raw-quota-expanded',
  load: (connection, signal) => chatGptWebApi.getAccountInfoRawQuotaResponses(connection, signal),
  clear: (connection) => chatGptWebApi.clearAccountInfoRawQuotaResponses(connection),
  isUnsupported: (status) => status === 404 || status === 501,
};

export type AccountInfoRecordsView<T extends RecordSnapshot = RecordSnapshot> = {
  snapshot: T | null;
  supported: boolean;
  loading: boolean;
  clearing: boolean;
  error: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  refresh: () => void;
  clear: () => void;
};

function useRecordSource<T extends RecordSnapshot>(
  source: RecordSource<T>,
  connection: AccountInfoConnection,
  account: ChatGptWebAccountInfoSnapshot | null,
  generationReady: boolean,
  { t, announce, showNotification, showConfirmation }: AccountInfoMessages
) {
  const prefix = `chatgpt_web.account_info.${source.kind}`;
  const { expanded, onExpandedChange } = useStoredDisclosure(source.storageKey);
  const abortRef = useRef<AbortController | null>(null);
  const loadedRef = useRef(false);
  const [snapshot, setSnapshot] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const [unsupported, setUnsupported] = useState(false);
  const configSupported = account?.config[source.field] !== undefined;
  const supported = configSupported && !unsupported;
  const { active, disabled, readConnection } = connection;

  const abort = useCallback(() => {
    const controller = abortRef.current;
    abortRef.current = null;
    controller?.abort();
  }, []);

  useEffect(() => abort, [abort]);

  const stop = useCallback(() => {
    abort();
    setLoading(false);
  }, [abort]);

  const reset = useCallback(() => {
    stop();
    loadedRef.current = false;
    setSnapshot(null);
    setError('');
    setUnsupported(false);
    setClearing(false);
  }, [stop]);

  const syncEnabled = useCallback((enabled: boolean) => {
    setSnapshot((current) => (current ? { ...current, enabled } : current));
  }, []);

  const load = useCallback(
    async (notify: boolean) => {
      if (!configSupported) return;
      const { generation } = readConnection();
      const captured = apiClient.captureConnection();
      abort();
      const controller = new AbortController();
      abortRef.current = controller;
      loadedRef.current = true;
      setLoading(true);
      setError('');
      try {
        const next = await source.load(captured, controller.signal);
        if (controller.signal.aborted || generation !== readConnection().generation) return;
        setSnapshot(next);
        setUnsupported(false);
        announce(t(`${prefix}.loaded`));
      } catch (error) {
        if (controller.signal.aborted || generation !== readConnection().generation) return;
        if (source.isUnsupported(managementErrorStatus(error))) {
          setUnsupported(true);
          setError('');
          return;
        }
        const message = getChatGptWebErrorMessage(error, t);
        setError(message);
        if (notify) showNotification(`${t(`${prefix}.load_failed`)}: ${message}`, 'error');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (readConnection().mounted && generation === readConnection().generation)
            setLoading(false);
        }
      }
    },
    [abort, announce, configSupported, readConnection, prefix, showNotification, source, t]
  );

  useEffect(() => {
    if (!expanded || !supported || loadedRef.current || disabled || !active || !generationReady)
      return;
    void load(false);
  }, [active, disabled, expanded, generationReady, load, supported]);

  const clear = useCallback(() => {
    if (!supported || clearing) return;
    const { generation } = readConnection();
    const captured = apiClient.captureConnection();
    showConfirmation({
      title: t(`${prefix}.clear_title`),
      message: t(`${prefix}.clear_confirm`),
      confirmText: t(`${prefix}.clear_button`),
      variant: 'danger',
      onConfirm: async () => {
        if (generation !== readConnection().generation) return;
        setClearing(true);
        try {
          const next = await source.clear(captured);
          if (generation !== readConnection().generation) return;
          loadedRef.current = true;
          setSnapshot(next);
          setError('');
          showNotification(t(`${prefix}.clear_success`), 'success');
        } catch (error) {
          if (generation !== readConnection().generation) return;
          showNotification(
            `${t(`${prefix}.clear_failed`)}: ${getChatGptWebErrorMessage(error, t)}`,
            'error'
          );
        } finally {
          if (readConnection().mounted && generation === readConnection().generation)
            setClearing(false);
        }
      },
    });
  }, [clearing, readConnection, prefix, showConfirmation, showNotification, source, supported, t]);

  const view: AccountInfoRecordsView<T> = {
    snapshot,
    supported,
    loading,
    clearing,
    error,
    expanded,
    onExpandedChange,
    refresh: () => void load(true),
    clear,
  };
  return { view, stop, reset, syncEnabled };
}

// Keep the two on-demand histories alive while the outer disclosure is collapsed.
export function useAccountInfoRecords(
  connection: AccountInfoConnection,
  account: ChatGptWebAccountInfoSnapshot | null,
  generationReady: boolean,
  messages: AccountInfoMessages
) {
  const {
    view: diagnostics,
    stop: stopDiagnostics,
    reset: resetDiagnostics,
    syncEnabled: syncDiagnostics,
  } = useRecordSource(diagnosticsSource, connection, account, generationReady, messages);
  const {
    view: rawQuota,
    stop: stopQuota,
    reset: resetQuota,
    syncEnabled: syncQuota,
  } = useRecordSource(rawQuotaSource, connection, account, generationReady, messages);

  const stopRecords = useCallback(() => {
    stopDiagnostics();
    stopQuota();
  }, [stopDiagnostics, stopQuota]);

  const resetRecords = useCallback(() => {
    resetDiagnostics();
    resetQuota();
  }, [resetDiagnostics, resetQuota]);

  const syncRecords = useCallback(
    (next: ChatGptWebAccountInfoSnapshot) => {
      syncDiagnostics(next.config['diagnostics-enabled'] === true);
      syncQuota(next.config['raw-quota-response-enabled'] === true);
    },
    [syncDiagnostics, syncQuota]
  );

  return { diagnostics, rawQuota, stopRecords, resetRecords, syncRecords };
}
