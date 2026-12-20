import { useCallback, useLayoutEffect, useRef } from 'react';
import { startupMutationsBlocked, useAuthStore, useStartupStatusStore } from '@/stores';
import { managementConnectionKey } from '@/utils/managementConnectionKey';

export const writesBlocked = () =>
  startupMutationsBlocked(useStartupStatusStore.getState().snapshot);

// Confirmations can outlive a page. Never run an old action on the next connection.
export function useSystemSession() {
  const key = useAuthStore(managementConnectionKey);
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
      mounted.current && state.connectionStatus === status && managementConnectionKey(state) === key
    );
  }, [key, status]);
}
