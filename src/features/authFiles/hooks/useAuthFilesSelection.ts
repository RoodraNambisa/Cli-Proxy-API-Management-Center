import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { isRuntimeOnlyAuthFile, normalizeProviderKey } from '../constants';
import type { AuthFileItem } from '@/types';

export const isRetainedCodexAuthFile = (file: AuthFileItem): boolean =>
  String(file.provider ?? file.type ?? '')
    .trim()
    .toLowerCase() === 'codex' &&
  (file.retained_for_dependents === true || file.deletion_state === 'retained_for_dependents');

export const isBatchSelectableAuthFile = (file: AuthFileItem): boolean =>
  Boolean(file.name) &&
  (file.config_ref
    ? Boolean(file.config_ref.id?.trim() && file.config_ref.revision?.trim()) &&
      file.capabilities?.edit !== false
    : file.entry_kind !== 'api') &&
  !isRuntimeOnlyAuthFile(file) &&
  file.retired !== true &&
  ![file.provider, file.type].some(
    (value) => normalizeProviderKey(String(value ?? '')) === 'gemini-cli'
  );

export const canToggleCredential = (file: AuthFileItem): boolean =>
  isBatchSelectableAuthFile(file) &&
  !isRetainedCodexAuthFile(file) &&
  file.capabilities?.toggle !== false;

export function writableStatusTarget(
  file: AuthFileItem | undefined,
  includeConfig?: boolean
): file is AuthFileItem {
  return (
    !!file &&
    canToggleCredential(file) &&
    !file.config_ref?.parent_disabled &&
    (!file.config_ref || !!includeConfig)
  );
}

export const uniqueFileNames = (names: string[]) =>
  Array.from(new Set(names.map((name) => name.trim()).filter(Boolean)));

const EMPTY_FILES: AuthFileItem[] = [];

export function useAuthFilesSelection(
  files: AuthFileItem[],
  suppliedOperationFiles: AuthFileItem[] = EMPTY_FILES,
  isCurrentScope: () => boolean
) {
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(() => new Set());
  const operationByName = useMemo(() => {
    const byName = new Map<string, AuthFileItem>();
    suppliedOperationFiles.forEach((file) => byName.set(file.name, file));
    files.forEach((file) => byName.set(file.name, file));
    return byName;
  }, [files, suppliedOperationFiles]);

  // Keep selections across searches and pages, but not across sources or connections.
  useLayoutEffect(() => {
    setSelectedFiles((previous) => (previous.size ? new Set() : previous));
  }, [isCurrentScope]);

  const toggleSelect = useCallback((name: string) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  }, []);

  const selectAllVisible = useCallback((visibleFiles: AuthFileItem[]) => {
    const nextSelected = visibleFiles.filter(isBatchSelectableAuthFile).map((file) => file.name);
    if (nextSelected.length === 0) return;
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      nextSelected.forEach((name) => next.add(name));
      return next;
    });
  }, []);

  const invertVisibleSelection = useCallback((visibleFiles: AuthFileItem[]) => {
    const visibleNames = visibleFiles.filter(isBatchSelectableAuthFile).map((file) => file.name);
    if (visibleNames.length === 0) return;

    setSelectedFiles((prev) => {
      const next = new Set(prev);
      visibleNames.forEach((name) => {
        if (next.has(name)) {
          next.delete(name);
        } else {
          next.add(name);
        }
      });
      return next;
    });
  }, []);

  const deselectAll = useCallback(() => {
    setSelectedFiles(new Set());
  }, []);

  const replaceSelection = useCallback((names: string[]) => {
    setSelectedFiles(new Set(names.map((name) => name.trim()).filter(Boolean)));
  }, []);

  const removeSelected = useCallback((names: Iterable<string>) => {
    setSelectedFiles((previous) => {
      if (!previous.size) return previous;
      let next: Set<string> | undefined;
      for (const name of names) {
        if (!previous.has(name)) continue;
        next ??= new Set(previous);
        next.delete(name);
      }
      return next ?? previous;
    });
  }, []);

  return {
    operationByName,
    removeSelected,
    selection: {
      selectedFiles,
      selectionCount: selectedFiles.size,
      toggleSelect,
      selectAllVisible,
      invertVisibleSelection,
      deselectAll,
      replaceSelection,
    },
  };
}
