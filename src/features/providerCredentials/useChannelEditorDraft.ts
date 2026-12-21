import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { missingModelName, type ModelEntry } from '@/components/ui/modelInputListUtils';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { type CredentialDetail, type CredentialValues, type ProviderKind } from '@/types/providerCredential';
import {
  channelModelEntries,
  equalDraft,
  hasChannelChanges,
  initialValues,
  modelEdits,
} from './channelDraft';

type Target = {
  id?: string;
  detail?: CredentialDetail;
  loading: boolean;
  error: string;
};

type ModelDraft = {
  entries: ModelEntry[];
  defaultSelection?: Record<string, unknown>[];
};

const emptyModels: Record<string, unknown>[] = [];

export function useChannelEditorDraft(
  id: string | undefined,
  connection: ApiClientConnectionSnapshot
) {
  const [target, setTarget] = useState<Target>({ id, loading: Boolean(id), error: '' });
  const { id: targetId, detail } = target;
  const [kind, setKind] = useState<ProviderKind>('codex');
  const [fields, setValues] = useState<CredentialValues>(initialValues);
  const [editedModels, setEditedModels] = useState<ModelDraft>();
  const [newKey, setNewKey] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const pending = useRef<AbortController | null>(null);

  const loadTarget = (next: string) => {
    if (!next || next === targetId) return;
    setTarget({ id: next, loading: true, error: '' });
    setEditedModels(undefined);
    setNewKey('');
    setNewKeyName('');
  };

  useEffect(() => {
    if (!targetId) return;
    const abort = new AbortController();
    pending.current = abort;
    void providerCredentialsApi
      .get(targetId, connection, abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return;
        setKind(data.kind);
        setValues({ ...data.values, 'api-key': '' });
        setTarget({ id: targetId, detail: data, loading: false, error: '' });
      })
      .catch((err: unknown) => {
        if (abort.signal.aborted) return;
        const message = (err as { message?: unknown } | null)?.message;
        setTarget({ id: targetId, loading: false, error: String(message ?? err) });
      });
    return () => abort.abort();
  }, [targetId, connection]);
  useLayoutEffect(() => () => pending.current?.abort(), []);

  // Keep the original rows and explicit scope separate from edits. A reverted row
  // can then recover its exact saved representation or the inherited list.
  const baseModels = fields.models ?? detail?.parent?.models ?? emptyModels;
  const originalEntries = useMemo(() => channelModelEntries(baseModels), [baseModels]);
  const modelEntries = editedModels?.entries ?? originalEntries;
  const selection = useMemo(
    () => editedModels && modelEdits(editedModels.entries, originalEntries, baseModels),
    [editedModels, originalEntries, baseModels]
  );
  const values: CredentialValues = selection
    ? {
        ...fields,
        models: selection,
        'models-mode': equalDraft(selection, editedModels?.defaultSelection)
          ? 'default'
          : 'selected',
      }
    : fields;
  const modelInherited = Boolean(detail?.parent) && values.models == null;
  const models = values.models ?? baseModels;
  const setScope = (mode: string | null, entries = modelEntries) => {
    setEditedModels(
      mode === null
        ? undefined
        : { entries, defaultSelection: mode === 'default' ? selection : undefined }
    );
    setValues((current) => ({
      ...current,
      models: mode === null ? null : baseModels,
      'models-mode': mode,
    }));
  };
  const set = (key: string, value: unknown) =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const changeEntries = (entries: ModelEntry[]) =>
    setEditedModels((draft) => ({ ...draft, entries }));
  const missingName = useMemo(() => modelEntries.some(missingModelName), [modelEntries]);

  return {
    targetId,
    detail,
    loadTarget,
    loading: target.loading,
    loadFailed: !!targetId && !detail && !target.loading,
    loadError: target.error,
    kind,
    setKind,
    values,
    set,
    setValues,
    keyDraft: Boolean(newKey || newKeyName),
    child: { newKey, setNewKey, newKeyName, setNewKeyName },
    modelEntries,
    models,
    modelInherited,
    missingName,
    setScope,
    changeEntries,
  };
}

export type ChannelEditorDraft = ReturnType<typeof useChannelEditorDraft>;

type Intent = 'close' | 'switch' | 'create' | 'save';
type GuardInput = Pick<ChannelEditorDraft, 'targetId' | 'detail' | 'kind' | 'values' | 'keyDraft'>;

export function useChannelDraftGuard(
  { targetId, detail, kind, values, keyDraft }: GuardInput,
  busy: boolean,
  onClose: () => void,
  t: TFunction
) {
  const confirming = useNotificationStore((state) => state.confirmation.isOpen);
  const pending = useRef<(() => void) | null>(null);
  useLayoutEffect(
    () => () => {
      const store = useNotificationStore.getState();
      if (pending.current && store.confirmation.options?.onConfirm === pending.current) {
        store.hideConfirmation();
      }
      pending.current = null;
    },
    []
  );

  const channelChanged = () => (!targetId || !!detail) && hasChannelChanges(detail, kind, values);
  const hasDraft = () => keyDraft || channelChanged();
  const guard = (action: Intent, proceed: () => void) => {
    const store = useNotificationStore.getState();
    if (busy || store.confirmation.isOpen) return;
    // Creating a child and saving its parent discard different drafts.
    const discard =
      action === 'create' ? channelChanged() : action === 'save' ? keyDraft : hasDraft();
    if (!discard) return proceed();

    const focus = document.activeElement;
    const confirm = () => {
      if (pending.current !== confirm) return;
      pending.current = null;
      proceed();
    };
    pending.current = confirm;
    store.showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('channel_unsaved.' + action),
      cancelText: t('common.stay'),
      confirmText: t(
        action === 'create'
          ? 'channel_unsaved.create_only'
          : action === 'save'
            ? 'channel_unsaved.save_only'
            : 'channel_unsaved.discard'
      ),
      variant: 'danger',
      onConfirm: confirm,
      onCancel: () => {
        if (pending.current !== confirm) return;
        pending.current = null;
        // The editor's close button is disabled until the confirmation unmounts.
        if (focus instanceof HTMLElement)
          queueMicrotask(() => focus.focus({ preventScroll: true }));
      },
    });
  };
  const requestClose = () => guard('close', onClose);
  const beforeClose = () => {
    if (!hasDraft()) return true;
    requestClose();
    return false;
  };
  return { confirming, guard, requestClose, beforeClose };
}
