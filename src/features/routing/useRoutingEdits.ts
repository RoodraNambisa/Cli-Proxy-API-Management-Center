import { useCallback, useEffect, useReducer, useState } from 'react';
import { applyEdit, draftHistory, emptyHistory } from './draft';
import {
  filterFor,
  maxBatch,
  type Credential,
  type Draft,
  type Edit,
  type PageFilter,
  type PendingEdit,
} from '@/domain/routing/types';

type RowErrors = ReadonlyMap<PendingEdit, string>;

// A newer edit of the same row must not inherit a failure from the previous revision.
function retainedErrors(prior: RowErrors, target: Draft) {
  return new Map([...prior].filter(([entry]) => target.get(entry.change.auth_index) === entry));
}

type EditOptions = {
  search: string;
  setFilters: (next: PageFilter | null) => void;
  close: () => void;
  rememberHistoryFocus: () => void;
  onLimit: () => void;
};

export function useRoutingEdits({
  search,
  setFilters,
  close,
  rememberHistoryFocus,
  onLimit,
}: EditOptions) {
  const [selected, setSelected] = useState<ReadonlyMap<string, Credential>>(() => new Map());
  const [selectedSnapshot, setSelectedSnapshot] = useState<object>();
  const [cleared, setCleared] = useState(0);
  const [history, dispatch] = useReducer(draftHistory, emptyHistory);
  const [failed, setFailed] = useState<string>();
  const [rowErrors, setRowErrors] = useState<RowErrors>(() => new Map());
  const pendingEdits = history.current;
  const [priorSearch, markSearch] = useState(search);
  if (search !== priorSearch) {
    markSearch(search);
    setSelected(new Map());
    setFailed(undefined);
    close();
  }

  const clearSelection = useCallback(() => {
    setSelected(new Map());
    setCleared(0);
  }, []);

  const expireSelection = () => {
    setCleared(selected.size);
    setSelected(new Map());
  };

  const select = useCallback(
    (identity: object | undefined, rows: Credential[], checked: boolean) => {
      const next = new Map(selected);
      for (const row of rows)
        if (checked) next.set(row.auth_index, row);
        else next.delete(row.auth_index);
      if (next.size > maxBatch) {
        onLimit();
        return;
      }
      setCleared(0);
      setSelectedSnapshot(identity);
      setSelected(next);
    },
    [onLimit, selected]
  );

  const discard = () => {
    dispatch({ type: 'reset' });
    setRowErrors(new Map());
    setFailed(undefined);
    clearSelection();
    close();
  };

  const undo = useCallback(
    (type: 'undo' | 'redo') => {
      rememberHistoryFocus();
      const target = type === 'undo' ? history.undo[history.undo.length - 1] : history.redo[0];
      dispatch({ type });
      if (target) setRowErrors((prior) => retainedErrors(prior, target));
      clearSelection();
      setFailed(undefined);
    },
    [rememberHistoryFocus, history.undo, history.redo, clearSelection]
  );

  const stage = useCallback(
    (rows: Credential[], values: Edit) => {
      const next = applyEdit(pendingEdits, rows, values);
      if (next.size > maxBatch) {
        onLimit();
        return;
      }
      dispatch({ type: 'edit', rows, values });
      setRowErrors((prior) => retainedErrors(prior, next));
      setFailed(undefined);
      clearSelection();
      close();
      if (values.priority !== undefined) setFilters(filterFor(values.priority));
    },
    [pendingEdits, onLimit, clearSelection, close, setFilters]
  );

  const dropEdit = (key: string) => {
    dispatch({ type: 'drop', keys: [key] });
    setRowErrors(
      (prior) => new Map([...prior].filter(([entry]) => entry.change.auth_index !== key))
    );
    clearSelection();
    setFailed(undefined);
    if (pendingEdits.size === 1) close();
  };

  const recordSave = (saved: string[], failures: Record<string, string>) => {
    const errors = new Map<PendingEdit, string>();
    for (const [id, reason] of Object.entries(failures)) {
      const entry = pendingEdits.get(id);
      if (entry) errors.set(entry, reason);
    }
    setRowErrors(errors);
    if (saved.length) {
      dispatch({ type: 'saved', keys: saved });
      clearSelection();
    }
  };

  return {
    selected,
    selectedSnapshot,
    cleared,
    select,
    clearSelection,
    expireSelection,
    history,
    failed,
    setFailed,
    rowErrors,
    stage,
    undo,
    discard,
    dropEdit,
    recordSave,
  };
}

export type RoutingEdits = ReturnType<typeof useRoutingEdits>;

export function useRoutingShortcuts(
  {
    history,
    selected,
    clearSelection,
    undo,
  }: Pick<RoutingEdits, 'history' | 'selected' | 'clearSelection' | 'undo'>,
  suspended: boolean
) {
  const hasHistory = !!(history.undo.length || history.redo.length);
  useEffect(() => {
    if ((!hasHistory && !selected.size) || suspended) return;
    const keys = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          'input:not([type=checkbox]),textarea,select,[contenteditable],[role=dialog]'
        )
      )
        return;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector('[role=dialog], [role=listbox]')
      )
        return;
      if (event.key === 'Escape' && selected.size) {
        event.preventDefault();
        clearSelection();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z') {
        if (!(event.shiftKey ? history.redo.length : history.undo.length)) return;
        event.preventDefault();
        undo(event.shiftKey ? 'redo' : 'undo');
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [
    hasHistory,
    history.undo.length,
    history.redo.length,
    selected.size,
    clearSelection,
    suspended,
    undo,
  ]);
}
