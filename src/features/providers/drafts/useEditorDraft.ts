import { useEffect, useMemo, type SetStateAction } from 'react';
import { useStore, type StoreApi } from 'zustand';
import type { DraftState, EditorDraft } from './draftState';

// A route may unmount while another layer still edits the same target. Bind
// callbacks to the owning layer as well as the key so a late result cannot
// overwrite a new editor that reuses that key.
function bindDraft<D extends EditorDraft>(state: DraftState<D>, key: string) {
  let active = false;
  return {
    attach() {
      state.acquireDraft(key);
      active = true;
      return () => {
        active = false;
        state.releaseDraft(key);
      };
    },
    active: () => active,
    initDraft(initial: Omit<D, 'initialized'>) {
      if (active) state.initDraft(key, initial);
    },
    setDraftBaseline(baseline: NonNullable<D['baseline']>) {
      if (active) state.setDraftBaseline(key, baseline);
    },
    setForm(update: SetStateAction<D['form']>) {
      if (active) state.setDraftForm(key, update);
    },
    setTestModel(update: SetStateAction<string>) {
      if (active) state.setDraftTestModel(key, update);
    },
    setTestStatus(update: SetStateAction<D['testStatus']>) {
      if (active) state.setDraftTestStatus(key, update);
    },
    setTestMessage(update: SetStateAction<string>) {
      if (active) state.setDraftTestMessage(key, update);
    },
  };
}

export function useEditorDraft<D extends EditorDraft>(
  store: Pick<StoreApi<DraftState<D>>, 'getState' | 'getInitialState' | 'subscribe'>,
  key: string,
  buildEmptyForm: () => D['form']
) {
  const draft = useStore(store, (state): D | undefined => state.drafts[key]);
  // Store actions are stable. Subscribe only to the corresponding draft.
  const binding = useMemo(() => bindDraft(store.getInitialState(), key), [store, key]);
  useEffect(() => binding.attach(), [binding]);
  const form: D['form'] = draft?.form ?? buildEmptyForm();
  const availableModels = useMemo(
    () => form.modelEntries.map((entry) => entry.name.trim()).filter(Boolean),
    [form.modelEntries]
  );
  return {
    ...binding,
    draft,
    form,
    availableModels,
    testModel: draft?.testModel ?? '',
    testStatus: draft?.testStatus ?? 'idle',
    testMessage: draft?.testMessage ?? '',
  };
}
