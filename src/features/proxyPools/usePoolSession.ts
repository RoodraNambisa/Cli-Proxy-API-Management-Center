import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useAuthStore, useNotificationStore } from '@/stores';
import type { ApiError } from '@/types';

export const errorStatus = (error: unknown): number | undefined =>
  (error as ApiError | undefined)?.status;

export const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error ?? '');

function watchVisibility(notify: () => void) {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
}

const isVisible = () => !document.hidden && document.visibilityState !== 'hidden';

export function usePoolSession(generation: number) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const disabled = useAuthStore((state) => state.connectionStatus !== 'connected');
  const currentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const visible = useSyncExternalStore(watchVisibility, isVisible);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Confirmations and async continuations can outlive the keyed workspace.
  const isCurrentConnection = useCallback(() => {
    const state = useAuthStore.getState();
    return (
      mounted.current &&
      state.connectionGeneration === generation &&
      state.connectionStatus === 'connected'
    );
  }, [generation]);

  return {
    pageActive: visible && currentLayer && !disabled,
    disabled,
    isCurrentConnection,
    feedback: { t, showNotification, showConfirmation },
  };
}

export type PoolFeedback = ReturnType<typeof usePoolSession>['feedback'];
