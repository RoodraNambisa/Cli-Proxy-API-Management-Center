import { useCallback, useEffect } from 'react';
import { useBeforeUnload, useLocation, useNavigate } from 'react-router-dom';
import { onManualNavigation } from '@/router/manualHash';
import { useTranslation } from 'react-i18next';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

// Section links share the current draft. Other destinations unmount it.
export function ConfigDraftGuard({
  path: base = '/config',
}: { path?: '/routing' | '/config' } = {}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  // A directly typed fragment has no router history index. Replace the
  // unmanaged entry and ask the router to handle it through the same blocker.
  useEffect(() => {
    if (!window.location.hash.startsWith('#' + base)) return;
    const hash = window.location.hash,
      state = window.history.state;
    const manual = (e: PopStateEvent) => {
      if (e.state?.idx != null || window.location.hash === hash) return;
      const path = window.location.hash.slice(1) || '/';
      if (!/^\/(?!\/)/.test(path) || path.split(/[?#]/, 1)[0].replace(/\/$/, '') === base) return;
      window.history.replaceState(state, '', hash);
      e.stopImmediatePropagation();
      void navigate(path, { replace: true });
    };
    return onManualNavigation(manual);
  }, [location, navigate, base]);
  useUnsavedChangesGuard({
    shouldBlock: ({ nextLocation }) => nextLocation.pathname.replace(/\/$/, '') !== base,
    dialog: {
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
    },
  });
  useBeforeUnload(
    useCallback((e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    }, [])
  );
  return null;
}
