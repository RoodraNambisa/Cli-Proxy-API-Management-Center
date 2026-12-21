import { useAuthStore } from './useAuthStore';

type Session = ReturnType<typeof useAuthStore.getState>;

// A new login at the same address invalidates reads. Version updates and
// instance warnings don't erase drafts belonging to the active login.
function sameLogin(a: Session, b: Session) {
  return (
    a.apiBase === b.apiBase &&
    a.managementAccessPath === b.managementAccessPath &&
    a.managementKey === b.managementKey &&
    a.connectionGeneration === b.connectionGeneration &&
    a.isAuthenticated === b.isAuthenticated &&
    a.connectionStatus === b.connectionStatus
  );
}

export function captureManagementSession() {
  const session = useAuthStore.getState();
  return {
    apiBase: session.apiBase,
    current() {
      const active = useAuthStore.getState();
      return !active.serverIdMismatch && sameLogin(session, active);
    },
  };
}

export function onConnectionChange(reset: () => void) {
  const unsubscribe = useAuthStore.subscribe((state, previous) => {
    if (!sameLogin(state, previous)) reset();
  });
  if (import.meta.hot) import.meta.hot.dispose(unsubscribe);
  return unsubscribe;
}
