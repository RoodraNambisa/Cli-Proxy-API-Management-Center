import { useCallback, useEffect, useState } from 'react';

export function useStoredDisclosure(storageKey: string) {
  const [expanded, setExpanded] = useState(() => localStorage.getItem(storageKey) === 'true');
  const onExpandedChange = useCallback(
    (next: boolean) => {
      setExpanded(next);
      localStorage.setItem(storageKey, String(next));
    },
    [storageKey]
  );

  return { expanded, setExpanded, onExpandedChange };
}

export function useChatGptWebPanelDisclosure(
  section: 'account-info' | 'usage-cache' | 'login-proxy' | 'import' | 'sentinel',
  focusTarget?: string
) {
  const id = `config-chatgpt-web-${section}`;
  const { expanded, setExpanded, onExpandedChange } = useStoredDisclosure(
    `config-management:chatgpt-web-${section}-expanded`
  );

  // Search and validation can open the panel without changing the stored preference.
  useEffect(() => {
    if (!focusTarget?.startsWith(id)) return;
    setExpanded(true);
    const timer = window.setTimeout(() => {
      const target = document.getElementById(id);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusTarget, id, setExpanded]);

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
