// A typed fragment has no router history index, so React Router cannot
// block or undo it. The listener must be registered before the hash router.
// It acts only while the active page owns an unsaved draft.
type ManualNavigation = (event: PopStateEvent) => void;
let active: ManualNavigation | undefined;

export function onManualNavigation(listener: ManualNavigation) {
  active = listener;
  return () => {
    if (active === listener) active = undefined;
  };
}

export function installManualNavigation() {
  const dispatch = (e: PopStateEvent) => {
    if (e.state?.idx == null) active?.(e);
  };
  window.addEventListener('popstate', dispatch, true);
  return () => window.removeEventListener('popstate', dispatch, true);
}
