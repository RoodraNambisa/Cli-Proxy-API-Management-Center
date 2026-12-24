import { useCallback, useEffect, useState } from 'react';

function storedExpansion(key: string) {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

export function useStoredDisclosure(storageKey: string) {
  const [expanded, setExpanded] = useState(() => storedExpansion(storageKey));
  const onExpandedChange = useCallback(
    (next: boolean) => {
      setExpanded(next);
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {
        // A blocked or full preferences store must not prevent editing.
      }
    },
    [storageKey]
  );
  return { expanded, setExpanded, onExpandedChange };
}

export function useConfigPanelDisclosure(id: string, focusTarget?: string) {
  const { expanded, setExpanded, onExpandedChange } = useStoredDisclosure(
    `config-management:${id.replace(/^config-/, '')}-expanded`
  );

  // Only a new search target opens the panel. Do not overwrite a user's
  // stored preference or reopen a panel they subsequently collapsed.
  const target = focusTarget?.startsWith(id) ? focusTarget : undefined;
  const [lastTarget, setLastTarget] = useState<string>();
  if (lastTarget !== target) {
    setLastTarget(target);
    if (target) setExpanded(true);
  }
  useEffect(() => {
    if (!target) return;
    const timer = window.setTimeout(() => {
      const element = document.getElementById(target) ?? document.getElementById(id);
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (element instanceof HTMLElement) element.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [target, id]);

  return { id, expanded, setExpanded, onExpandedChange };
}

export function usePanelFeedback(
  dirty: boolean,
  errorCount: number,
  onDirtyChange?: (dirty: boolean) => void,
  onErrorCountChange?: (count: number) => void
) {
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    onErrorCountChange?.(errorCount);
    return () => onErrorCountChange?.(0);
  }, [errorCount, onErrorCountChange]);
}
