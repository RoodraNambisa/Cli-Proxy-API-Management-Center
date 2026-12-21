import type { SetStateAction } from 'react';

export type EditorDraft = {
  initialized: boolean;
  form: { modelEntries: { name: string }[] };
  baseline: unknown;
  testModel: string;
  testMessage: string;
  testStatus: 'idle' | 'loading' | 'success' | 'error';
};

type DraftData<D> = {
  drafts: Record<string, D>;
  refCounts: Record<string, number>;
};

export type DraftState<D extends EditorDraft> = DraftData<D> & {
  acquireDraft: (key: string) => void;
  releaseDraft: (key: string) => void;
  initDraft: (key: string, draft: Omit<D, 'initialized'>) => void;
  setDraftBaseline: (key: string, baseline: NonNullable<D['baseline']>) => void;
  setDraftForm: (key: string, action: SetStateAction<D['form']>) => void;
  setDraftTestModel: (key: string, action: SetStateAction<string>) => void;
  setDraftTestStatus: (key: string, action: SetStateAction<D['testStatus']>) => void;
  setDraftTestMessage: (key: string, action: SetStateAction<string>) => void;
};

function resolveAction<T>(action: SetStateAction<T>, prev: T): T {
  return typeof action === 'function' ? (action as (previous: T) => T)(prev) : action;
}

// An async result must never re-create a draft after the last route layer exits.
export function updateDraft<D extends EditorDraft>(key: string, transform: (draft: D) => D) {
  return (state: DraftData<D>): Partial<DraftData<D>> => {
    const draft = state.drafts[key];
    if (!key || !draft) return state;
    const next = transform(draft);
    if (next === draft) return state;
    return { drafts: { ...state.drafts, [key]: { ...next, initialized: true } } };
  };
}

// Stacked editor and model-picker routes share a draft by connection and target.
export function draftState<D extends EditorDraft>(
  set: (update: (state: DraftData<D>) => Partial<DraftData<D>>) => void,
  buildEmpty: () => D
): DraftState<D> {
  function change(key: string, transform: (draft: D) => D) {
    set(updateDraft(key, transform));
  }
  return {
    drafts: {},
    refCounts: {},
    acquireDraft(key) {
      if (!key) return;
      set(({ drafts, refCounts }) => ({
        drafts: drafts[key] ? drafts : { ...drafts, [key]: buildEmpty() },
        refCounts: { ...refCounts, [key]: (refCounts[key] ?? 0) + 1 },
      }));
    },
    releaseDraft(key) {
      if (!key) return;
      set((state) => {
        const count = state.refCounts[key];
        if (!count) return state;
        if (count > 1) return { refCounts: { ...state.refCounts, [key]: count - 1 } };
        const drafts = { ...state.drafts };
        const refCounts = { ...state.refCounts };
        delete drafts[key];
        delete refCounts[key];
        return { drafts, refCounts };
      });
    },
    initDraft(key, initial) {
      change(key, (draft) => (draft.initialized ? draft : { ...draft, ...initial }));
    },
    setDraftBaseline(key, baseline) {
      change(key, (draft) => ({ ...draft, baseline }));
    },
    setDraftForm(key, action) {
      change(key, (draft) => ({ ...draft, form: resolveAction(action, draft.form) }));
    },
    setDraftTestModel(key, action) {
      change(key, (draft) => ({ ...draft, testModel: resolveAction(action, draft.testModel) }));
    },
    setDraftTestStatus(key, action) {
      change(key, (draft) => ({ ...draft, testStatus: resolveAction(action, draft.testStatus) }));
    },
    setDraftTestMessage(key, action) {
      change(key, (draft) => ({ ...draft, testMessage: resolveAction(action, draft.testMessage) }));
    },
  };
}
