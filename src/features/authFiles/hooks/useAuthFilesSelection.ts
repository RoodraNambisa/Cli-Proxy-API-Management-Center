import { selectionIdentity } from '../selectionTargets';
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

// Legacy page and selection responses expose different sets of display
// fields. Only a server version is authoritative across those projections.
function version(file?: AuthFileItem) {
  if (!file) return undefined;
  return file.config_ref || file.credential_revision !== undefined ? selectionIdentity(file) : '';
}
type Selection = Map<string, string | undefined>;

export function useAuthFilesSelection(
  files: AuthFileItem[],
  suppliedOperationFiles: AuthFileItem[] = EMPTY_FILES,
  isCurrentScope: () => boolean
) {
  const [selection, setSelection] = useState<Selection>(() => new Map());
  const selectedFiles = useMemo(() => new Set(selection.keys()), [selection]);
  const operationByName = useMemo(() => {
    const byName = new Map<string, AuthFileItem>();
    suppliedOperationFiles.forEach((file) => byName.set(file.name, file));
    files.forEach((file) => byName.set(file.name, file));
    return byName;
  }, [files, suppliedOperationFiles]);

  useLayoutEffect(() => {
    setSelection((previous) => (previous.size ? new Map() : previous));
  }, [isCurrentScope]);

  // A page change can hide an item. Only a positive mismatch revokes it.
  useLayoutEffect(() => {
    if (!selection.size) return;
    let next: Selection | undefined;
    for (const [name, approved] of selection) {
      const current = version(operationByName.get(name));
      if (current === undefined || current === approved) continue;
      next ??= new Map(selection);
      if (approved === undefined) next.set(name, current);
      else next.delete(name);
    }
    const reconciled = next;
    if (reconciled) setSelection((previous) => (previous === selection ? reconciled : previous));
  }, [selection, operationByName]);

  const toggleSelect = useCallback(
    (name: string) => {
      const file = operationByName.get(name);
      setSelection((prev) => {
        const next = new Map(prev);
        if (!next.delete(name)) next.set(name, version(file));
        return next;
      });
    },
    [operationByName]
  );

  const selectVisible = useCallback((visible: AuthFileItem[], invert: boolean) => {
    const eligible = visible.filter(isBatchSelectableAuthFile);
    if (!eligible.length) return;
    setSelection((prev) => {
      const next = new Map(prev);
      for (const file of eligible)
        if (!invert || !next.delete(file.name)) next.set(file.name, version(file));
      return next;
    });
  }, []);
  const selectAllVisible = useCallback(
    (visible: AuthFileItem[]) => selectVisible(visible, false),
    [selectVisible]
  );
  const invertVisibleSelection = useCallback(
    (visible: AuthFileItem[]) => selectVisible(visible, true),
    [selectVisible]
  );
  const deselectAll = useCallback(() => {
    setSelection(new Map());
  }, []);
  const replaceSelection = useCallback(
    (names: string[]) => {
      const next = new Map<string, string | undefined>();
      for (const name of uniqueFileNames(names)) {
        const target = operationByName.get(name);
        next.set(name, version(target));
      }
      setSelection(next);
    },
    [operationByName]
  );

  const removeSelected = useCallback((names: Iterable<string>) => {
    setSelection((previous) => {
      if (!previous.size) return previous;
      let next: Selection | undefined;
      for (const name of names) {
        if (!previous.has(name)) continue;
        next ??= new Map(previous);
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
