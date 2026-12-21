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

// Retain a non-secret lifetime instead of the full authentication store in
// every pending operation. The token cannot be revived by switching A/B/A.
let login = new AbortController();
if (useAuthStore.getState().serverIdMismatch) login.abort();

// A stable React store snapshot even when several changes are batched and
// the last connection has the same address and status as the first.
export function managementSessionSignal() {
  return login.signal;
}
const stopTracking = useAuthStore.subscribe((state, previous) => {
  const changed = !sameLogin(state, previous);
  if (!changed && state.serverIdMismatch === previous.serverIdMismatch) return;
  const old = login;
  login = new AbortController();
  if (state.serverIdMismatch) login.abort();
  old.abort();
});
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    stopTracking();
    login.abort();
  });

export function captureManagementSession() {
  const { signal } = login;
  return {
    apiBase: useAuthStore.getState().apiBase,
    signal,
    current: () => !signal.aborted && !useAuthStore.getState().serverIdMismatch,
  };
}

export function onConnectionChange(reset: () => void) {
  const unsubscribe = useAuthStore.subscribe((state, previous) => {
    if (!sameLogin(state, previous)) reset();
  });
  if (import.meta.hot) import.meta.hot.dispose(unsubscribe);
  return unsubscribe;
}
