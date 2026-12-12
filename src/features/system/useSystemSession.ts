import { useCallback, useLayoutEffect, useRef } from 'react';
import { startupMutationsBlocked, useAuthStore, useStartupStatusStore } from '@/stores';

// Match MainLayout so the shared startup store can reuse an in-flight read.
export const systemConnectionKey = (state: ReturnType<typeof useAuthStore.getState>) =>
  JSON.stringify([state.apiBase, state.managementAccessPath, state.connectionGeneration ?? 0]);

export const writesBlocked = () =>
  startupMutationsBlocked(useStartupStatusStore.getState().snapshot);

// Confirmations can outlive a page. Never run an old action on the next connection.
export function useSystemSession() {
  const key = useAuthStore(systemConnectionKey);
  const status = useAuthStore((state) => state.connectionStatus);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useCallback(() => {
    const state = useAuthStore.getState();
    return (
      mounted.current && state.connectionStatus === status && systemConnectionKey(state) === key
    );
  }, [key, status]);
}
