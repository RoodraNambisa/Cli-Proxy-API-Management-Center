import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useAuthStore,
  useConfigStore,
  useNotificationStore,
  useStartupStatusStore,
} from '@/stores';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';

export function useConsoleSession(solverOnly: boolean) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const startupConnectionKey = useAuthStore(managementConnectionKey);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const refreshing = useRef<symbol | null | undefined>(undefined);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const clearCache = useConfigStore((state) => state.clearCache);

  const startup = useStartupStatusStore((state) => state.snapshot);
  const loadStartup = useStartupStatusStore((state) => state.load);
  const resetStartup = useStartupStatusStore((state) => state.reset);

  // undefined = detached, null = idle, symbol = the current request.
  useLayoutEffect(() => {
    refreshing.current = null;
    return () => {
      refreshing.current = undefined;
    };
  }, [startupConnectionKey, connectionStatus]);

  useEffect(() => {
    if (connectionStatus !== 'connected') return;
    fetchConfig().catch(() => {
      // The login flow handles the initial error.
    });
  }, [connectionStatus, fetchConfig, startupConnectionKey]);

  useEffect(() => {
    if (connectionStatus !== 'connected' || solverOnly) {
      resetStartup();
      return undefined;
    }
    void loadStartup(startupConnectionKey);
    return () => resetStartup(startupConnectionKey);
  }, [connectionStatus, loadStartup, resetStartup, startupConnectionKey, solverOnly]);

  useEffect(() => {
    if (solverOnly || connectionStatus !== 'connected' || startup?.status !== 'initializing')
      return undefined;
    const timer = window.setInterval(() => {
      const auth = useAuthStore.getState();
      if (
        auth.connectionStatus === 'connected' &&
        managementConnectionKey(auth) === startupConnectionKey
      ) {
        void loadStartup(startupConnectionKey);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [connectionStatus, loadStartup, startup?.status, startupConnectionKey, solverOnly]);

  return async () => {
    const current = () => {
      const auth = useAuthStore.getState();
      return (
        managementConnectionKey(auth) === startupConnectionKey &&
        auth.connectionStatus === 'connected'
      );
    };
    if (refreshing.current !== null || !current()) return;
    const request = Symbol();
    refreshing.current = request;
    try {
      clearCache();
      const results = await Promise.allSettled([
        fetchConfig(undefined, true),
        triggerHeaderRefresh(),
      ]);
      if (refreshing.current !== request || !current()) return;
      const rejected = results.find((result) => result.status === 'rejected');
      if (rejected && rejected.status === 'rejected') {
        const reason = rejected.reason;
        const message =
          typeof reason === 'string' ? reason : reason instanceof Error ? reason.message : '';
        showNotification(
          `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
          'error'
        );
        return;
      }
      showNotification(t('notification.data_refreshed'), 'success');
    } finally {
      if (refreshing.current === request) refreshing.current = null;
    }
  };
}
