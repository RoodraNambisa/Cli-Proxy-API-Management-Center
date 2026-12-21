import type { Credential, Draft, Edit, PendingEdit } from '@/domain/routing/types';

export const emptyDraft: Draft = new Map();
export const emptyHistory = { current: emptyDraft, undo: [] as Draft[], redo: [] as Draft[] };
export type History = typeof emptyHistory;
type Action =
  | { type: 'edit'; rows: Credential[]; values: Edit }
  | { type: 'drop'; keys: string[] }
  | { type: 'undo' | 'redo' | 'reset' }
  | { type: 'saved'; keys: string[] };

// Every edit is relative to the original row rather than the last preview. This
// also removes a pending change when a row is moved back to its saved layer.
export function applyEdit(source: Draft, rows: Credential[], values: Edit): Draft {
  const next = new Map(source);
  for (const row of rows) {
    const id = row.auth_index;
    const prior = source.get(id);
    const before = prior?.before ?? row;
    if (!before.revision) continue;
    const priority = values.priority ?? prior?.change.priority ?? before.priority;
    const weight = values.weight ?? prior?.change.weight ?? before.weight;
    if (priority === before.priority && weight === before.weight) {
      next.delete(id);
      continue;
    }
    const change: PendingEdit['change'] = { auth_index: id, revision: before.revision };
    if (priority !== before.priority) change.priority = priority;
    if (weight !== before.weight) change.weight = weight;
    next.set(id, { before, change });
  }
  return next;
}
export function draftHistory(state: History, action: Action): History {
  switch (action.type) {
    case 'reset':
      return emptyHistory;
    case 'undo': {
      const previous = state.undo[state.undo.length - 1];
      return previous
        ? { current: previous, undo: state.undo.slice(0, -1), redo: [state.current, ...state.redo] }
        : state;
    }
    case 'redo': {
      const next = state.redo[0];
      return next
        ? { current: next, undo: [...state.undo, state.current], redo: state.redo.slice(1) }
        : state;
    }
    case 'saved': {
      const current = new Map(state.current);
      action.keys.forEach((k) => current.delete(k));
      return { ...emptyHistory, current };
    }
    case 'drop': {
      const current = new Map(state.current);
      action.keys.forEach((k) => current.delete(k));
      return { current, undo: [...state.undo.slice(-19), state.current], redo: [] };
    }
    case 'edit':
      return {
        current: applyEdit(state.current, action.rows, action.values),
        undo: [...state.undo.slice(-19), state.current],
        redo: [],
      };
  }
}
export function readInteger(raw: string, field: 'priority' | 'weight') {
  if (!/^-?\d+$/.test(raw.trim())) return undefined;
  const n = Number(raw);
  const [min, max] = field === 'priority' ? [-2147483648, 2147483647] : [0, 1000000];
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : undefined;
}
