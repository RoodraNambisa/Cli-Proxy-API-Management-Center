import { useCallback, useLayoutEffect, useRef } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';

export const usageConnectionKey = (state: ReturnType<typeof useAuthStore.getState>) =>
  JSON.stringify([
    state.apiBase,
    state.managementAccessPath,
    state.connectionGeneration,
    state.connectionStatus,
  ]);

// A dialog or a pending file read can outlive the page that initiated it.
export function useUsageAction() {
  const key = useAuthStore(usageConnectionKey);
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const lifetime = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
      lifetime.current = null;
    };
  }, [active, key]);

  return useCallback(() => {
    const signal = lifetime.current?.signal;
    if (!signal) return null;
    const current = () => {
      const state = useAuthStore.getState();
      return (
        !signal.aborted &&
        state.connectionStatus === 'connected' &&
        usageConnectionKey(state) === key
      );
    };
    if (!current()) return null;
    return { current, request: { connection: apiClient.captureConnection(), signal } };
  }, [key]);
}
