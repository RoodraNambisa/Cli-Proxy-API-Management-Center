import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useConfigStore, useNotificationStore } from '@/stores';
import { logsApi, type LogStatus } from '@/services/api/logs';
import type { LiveLogQuery } from '@/services/api/liveLogs';
import { useLiveLogs } from '@/features/logViewer/runtime/useLiveLogs';
import { useFileLogs } from '@/features/logViewer/runtime/useFileLogs';
import { useLogBuffer } from '@/features/logViewer/runtime/useLogBuffer';
import { useLogMessages } from './logMessages';

type RuntimeSourceOptions = {
  active: boolean;
  status: LogStatus | null;
  service: string;
  refreshStatus: () => void;
};

export function useRuntimeLogSource(
  { active, status, service, refreshStatus }: RuntimeSourceOptions,
  query: LiveLogQuery,
  resetDetails: (reason?: 'revoke') => void
) {
  // A legacy server has no status endpoint. Keep only its two source flags while
  // a header refresh temporarily clears the configuration for this connection.
  const legacySettings = useConfigStore(
    useShallow(({ config }) =>
      !status && config
        ? {
            file: config.loggingToFile !== false,
            live: config.remoteManagement?.liveLogs?.enabled !== false,
          }
        : null
    )
  );
  const [legacy, setLegacy] = useState(legacySettings);
  if (legacySettings && legacySettings !== legacy) setLegacy(legacySettings);
  const fileWriting = status?.file_logging_enabled ?? legacy?.file ?? true;
  const fileAvailable = fileWriting || (status?.groups?.main?.count ?? 0) > 0;
  const liveAvailable = status?.live_logs_enabled ?? legacy?.live ?? true;
  const [oldPreference] = useLocalStorage('logsPage.liveEnabled', false);
  const [preferLive, setPreferLive] = useLocalStorage(
    'logsPage.source.' + service,
    status ? true : oldPreference
  );
  const liveEnabled = liveAvailable && (!fileAvailable || preferLive);
  const [paused, setPaused] = useState(false);
  const [polling, setPolling] = useState(false);
  const [fallbackPolling, setFallbackPolling] = useState<boolean>();

  const buffer = useLogBuffer(active && liveEnabled && !paused);
  const resetBuffer = buffer.reset;
  const reset = useCallback(
    (reason?: 'revoke') => {
      resetBuffer();
      resetDetails(reason);
    },
    [resetBuffer, resetDetails]
  );

  const live = useLiveLogs({
    enabled: liveEnabled,
    active,
    paused,
    connected: true,
    scopeKey: service,
    status,
    query,
    onLine: buffer.onLine,
    onReset: reset,
  });
  const usingLive = liveEnabled && !live.usingFallback;
  const filePolling = live.usingFallback ? (fallbackPolling ?? fileWriting) : polling;
  const file = useFileLogs({
    enabled: fileAvailable && !usingLive,
    active,
    polling: filePolling,
    onFile: buffer.onFile,
    reset,
  });
  const source = usingLive ? 'live' : fileAvailable ? 'file' : 'none';
  const previousSource = useRef({ source, fallback: live.usingFallback });
  const clearFile = file.clear;
  useLayoutEffect(() => {
    const previous = previousSource.current;
    previousSource.current = { source, fallback: live.usingFallback };
    // A successful fallback retry already reset on open and may have received new events.
    if (previous.source !== source && !(previous.fallback && source === 'live')) clearFile(true);
  }, [source, live.usingFallback, clearFile]);
  const fileDisabled = !fileAvailable || file.unavailable;
  const denied = usingLive ? live.denied : file.denied;
  const refresh = async () => {
    refreshStatus();
    if (usingLive && !paused) live.retry();
    else if (!usingLive) await file.refresh();
  };
  useHeaderRefresh(refresh, active);
  const selectSource = (enable: boolean) => {
    if (enable === liveEnabled) {
      if (enable && live.usingFallback) live.retry();
      return;
    }
    setPreferLive(enable);
    if (!enable && live.usingFallback) {
      setPolling(filePolling);
      return;
    }
    setPaused(false);
    setPolling(false);
    setFallbackPolling(undefined);
  };
  const noSource = !usingLive && fileDisabled;
  const fileOff = noSource && liveAvailable && !live.usingFallback && !denied;

  return {
    buffer,
    live,
    file,
    denied,
    noSource,
    fileOff,
    refresh,
    selectSource,
    setPaused,
    setFilePolling: live.usingFallback ? setFallbackPolling : setPolling,
    mode: {
      usingLive,
      liveEnabled,
      liveAvailable,
      fileAvailable,
      fileDisabled,
      paused,
      filePolling,
    },
  };
}

export type RuntimeSourceMode = ReturnType<typeof useRuntimeLogSource>['mode'];

// A confirmation belongs only to the active legacy file source that opened it.
export function useRuntimeLogCleanup(
  { active, status, onPrune }: { active: boolean; status: LogStatus | null; onPrune: () => void },
  { usingLive, fileDisabled }: RuntimeSourceMode,
  { clear: clearFile, loading }: Pick<ReturnType<typeof useFileLogs>, 'clear' | 'loading'>,
  denied: boolean
) {
  const canClearLegacy = active && !usingLive && !status && !fileDisabled;
  const { t } = useTranslation();
  const m = useLogMessages();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const clearController = useRef<AbortController | null>(null);
  const pendingClear = useRef<(() => Promise<void>) | null>(null);
  useLayoutEffect(() => {
    if (!canClearLegacy) return;
    const controller = new AbortController();
    clearController.current = controller;
    return () => {
      controller.abort();
      const store = useNotificationStore.getState();
      if (pendingClear.current && store.confirmation.options?.onConfirm === pendingClear.current)
        store.hideConfirmation();
      pendingClear.current = null;
    };
  }, [canClearLegacy]);

  const clearLegacy = () => {
    const signal = clearController.current?.signal;
    if (!canClearLegacy || !signal || signal.aborted) return;
    const onConfirm = async () => {
      if (
        signal.aborted ||
        pendingClear.current !== onConfirm ||
        useNotificationStore.getState().confirmation.options?.onConfirm !== onConfirm
      )
        return;
      pendingClear.current = null;
      try {
        await logsApi.clearLogs(signal);
        if (signal.aborted) return;
        clearFile(true);
        showNotification(t('logs.clear_success'), 'success');
      } catch {
        if (!signal.aborted) showNotification(t('notification.delete_failed'), 'error');
      }
    };
    pendingClear.current = onConfirm;
    showConfirmation({
      title: m('clearFile'),
      message: m('clearWarning'),
      variant: 'danger',
      confirmText: m('confirm'),
      onConfirm,
    });
  };
  if (usingLive || denied) return null;
  if (status) return status.available ? { label: m('prune'), run: onPrune, disabled: false } : null;
  return canClearLegacy ? { label: m('clearFile'), run: clearLegacy, disabled: loading } : null;
}
