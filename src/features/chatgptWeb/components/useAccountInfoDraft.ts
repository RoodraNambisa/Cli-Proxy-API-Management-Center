import { useCallback, useMemo, useRef, useState } from 'react';
import type { AccountInfoMessages } from './useAccountInfoMessages';
import type { ChatGptWebAccountInfoSnapshot } from '@/types';
import {
  ACCOUNT_INFO_FIELDS,
  DEFAULT_DRAFT,
  buildPatch,
  mergeDraft,
  readConfig,
  toDraft,
  type AccountInfoDraft,
  type AccountInfoField,
} from './accountInfoDraft';
import type { AccountInfoConnection, ConnectionGeneration } from './useAccountInfoConnection';

export function useAccountInfoDraft(
  { generation, readConnection }: AccountInfoConnection,
  setExpanded: (expanded: boolean) => void,
  { t, announce }: Pick<AccountInfoMessages, 't' | 'announce'>
) {
  const snapshotRef = useRef<ChatGptWebAccountInfoSnapshot | null>(null);
  const snapshotGenerationRef = useRef<ConnectionGeneration | null>(null);
  const dirtyFieldsRef = useRef(new Set<AccountInfoField>());
  const generationConflictRef = useRef(false);
  const [snapshot, setSnapshot] = useState<ChatGptWebAccountInfoSnapshot | null>(null);
  const [snapshotGeneration, setSnapshotGeneration] = useState<ConnectionGeneration | null>(null);
  const [draft, setDraft] = useState<AccountInfoDraft>(DEFAULT_DRAFT);
  const [dirtyFields, setDirtyFields] = useState<Set<AccountInfoField>>(() => new Set());
  const [generationConflict, setGenerationConflict] = useState(false);
  const parsedDraft = useMemo(() => readConfig(draft), [draft]);
  const dirty = dirtyFields.size > 0;
  const generationReady = snapshotGeneration === generation;

  const replaceDirtyFields = useCallback((next: Set<AccountInfoField>) => {
    dirtyFieldsRef.current = next;
    setDirtyFields(next);
  }, []);
  const setGenerationConflictState = useCallback((next: boolean) => {
    generationConflictRef.current = next;
    setGenerationConflict(next);
  }, []);

  const replaceDraft = useCallback(
    (next: AccountInfoDraft) => {
      replaceDirtyFields(new Set());
      setGenerationConflictState(false);
      setDraft(next);
    },
    [replaceDirtyFields, setGenerationConflictState]
  );

  const applySnapshot = useCallback(
    (
      next: ChatGptWebAccountInfoSnapshot,
      generation: ConnectionGeneration,
      preserveDirty: boolean
    ) => {
      const nextDraft = toDraft(next);
      snapshotRef.current = next;
      snapshotGenerationRef.current = generation;
      setSnapshot(next);
      setSnapshotGeneration(generation);
      if (preserveDirty && dirtyFieldsRef.current.size > 0) {
        const fields = dirtyFieldsRef.current;
        setDraft((current) => mergeDraft(current, nextDraft, fields));
      } else {
        replaceDraft(nextDraft);
      }
    },
    [replaceDraft]
  );

  const changeConnection = useCallback(
    (saving: boolean) => {
      snapshotGenerationRef.current = null;
      setSnapshotGeneration(null);
      const retainedDirty = dirtyFieldsRef.current.size > 0 || saving;
      setGenerationConflictState(retainedDirty);
      announce(
        retainedDirty
          ? t('chatgpt_web.account_info.connection_changed_draft_retained')
          : t('chatgpt_web.account_info.connection_changed_loading')
      );
    },
    [announce, setGenerationConflictState, t]
  );

  const updateField = useCallback(
    <K extends AccountInfoField>(field: K, value: AccountInfoDraft[K]) => {
      const latestSnapshot = snapshotRef.current;
      const baselineValue = latestSnapshot ? toDraft(latestSnapshot)[field] : undefined;
      const nextDirtyFields = new Set(dirtyFieldsRef.current);
      if (baselineValue === value) {
        nextDirtyFields.delete(field);
      } else {
        nextDirtyFields.add(field);
      }
      replaceDirtyFields(nextDirtyFields);
      if (nextDirtyFields.size === 0) setGenerationConflictState(false);
      setDraft((current) => ({ ...current, [field]: value }));
    },
    [replaceDirtyFields, setGenerationConflictState]
  );

  const reset = useCallback(() => {
    const latestSnapshot = snapshotRef.current ?? snapshot;
    replaceDraft(latestSnapshot ? toDraft(latestSnapshot) : DEFAULT_DRAFT);
    announce(t('chatgpt_web.account_info.draft_discarded'));
  }, [announce, replaceDraft, snapshot, t]);

  const confirmRetainedDraft = useCallback(() => {
    if (
      !generationConflictRef.current ||
      snapshotGenerationRef.current !== readConnection().generation
    )
      return;
    setGenerationConflictState(false);
    announce(t('chatgpt_web.account_info.draft_confirmed'));
  }, [announce, readConnection, setGenerationConflictState, t]);

  const validate = useCallback(() => {
    if (parsedDraft.config && generationReady && !generationConflictRef.current) return true;
    setExpanded(true);
    const firstInvalid = ACCOUNT_INFO_FIELDS.find(({ field }) => parsedDraft.errors[field]);
    const focusId = generationConflictRef.current
      ? 'chatgpt-web-account-info-confirm-draft'
      : firstInvalid
        ? `chatgpt-web-account-info-${firstInvalid.field}`
        : null;
    if (focusId) {
      window.setTimeout(() => {
        if (readConnection().mounted) document.getElementById(focusId)?.focus();
      }, 0);
    }
    return false;
  }, [readConnection, generationReady, parsedDraft, setExpanded]);

  const canSaveDraft = useCallback(
    (generation: ConnectionGeneration) =>
      !generationConflictRef.current && snapshotGenerationRef.current === generation,
    []
  );

  const preparePatch = useCallback(
    (generation: ConnectionGeneration) => {
      if (!snapshot || !parsedDraft.config || !canSaveDraft(generation)) return null;
      const patch = buildPatch(parsedDraft.config, dirtyFieldsRef.current);
      if (Object.keys(patch).length === 0) {
        replaceDraft(toDraft(snapshotRef.current ?? snapshot));
      }
      return patch;
    },
    [canSaveDraft, parsedDraft.config, replaceDraft, snapshot]
  );

  const readSnapshot = useCallback((generation?: ConnectionGeneration) => {
    if (generation && snapshotGenerationRef.current !== generation) return null;
    return snapshotRef.current;
  }, []);
  // Every edit installs a new set, including edits to a previously changed field.
  const editIdentity = useCallback((): object => dirtyFieldsRef.current, []);
  const hasEdits = useCallback(() => dirtyFieldsRef.current.size > 0, []);

  return {
    snapshot,
    generationReady,
    generationConflict,
    draft,
    dirty,
    errors: parsedDraft.errors,
    updateField,
    confirmRetainedDraft,
    validate,
    reset,
    readSnapshot,
    editIdentity,
    hasEdits,
    changeConnection,
    applySnapshot,
    canSaveDraft,
    preparePatch,
  };
}
