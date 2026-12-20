import { useAuthStore } from './useAuthStore';

// Keep derived caches tied to one login, including same-address reauthentication.
// A version update or an instance warning must not erase the user's active draft.
export function onConnectionChange(reset: () => void) {
  const unsubscribe = useAuthStore.subscribe((state, previous) => {
    if (
      state.apiBase !== previous.apiBase ||
      state.managementAccessPath !== previous.managementAccessPath ||
      state.managementKey !== previous.managementKey ||
      state.connectionGeneration !== previous.connectionGeneration ||
      state.isAuthenticated !== previous.isAuthenticated ||
      state.connectionStatus !== previous.connectionStatus
    ) {
      reset();
    }
  });
  if (import.meta.hot) import.meta.hot.dispose(unsubscribe);
  return unsubscribe;
}
