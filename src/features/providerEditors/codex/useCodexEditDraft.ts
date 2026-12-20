import { useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import { codexChanges } from '@/features/providers/editorChanges';
import {
  isDraftConflict,
  prepareLegacyList,
  readDraft,
  saveManagedDraft,
  type DraftSource,
} from '@/features/providers/editorDraft';
import {
  targetChanged,
  type EditorRequest,
  type EditorRoute,
  type useEditorSession,
} from '@/features/providers/useEditorSession';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { providersApi } from '@/services/api';
import { useConfigStore, useNotificationStore } from '@/stores';
import type { ProviderKeyConfig } from '@/types';
import type { ModelInfo } from '@/utils/models';
import {
  codexBaseline,
  codexEditForm,
  codexPayload,
  codexValidationIssue,
  draftErrorMessage,
  mergeDiscoveredModels,
  useCodexFormChanges,
  type CodexEditFeatures,
  type CodexEditorProvider,
} from './codexEditForm';

type Source = DraftSource<ProviderKeyConfig>;
type Session = Pick<ReturnType<typeof useEditorSession>, 'active' | 'begin'>;

function useLoadedDraft(
  provider: CodexEditorProvider,
  route: EditorRoute,
  { active, begin }: Session
) {
  const [source, setSource] = useState<Source>();
  const [loadFailure, setLoadFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [form, setForm] = useState(() => codexEditForm(provider));
  const [baseline, setBaseline] = useState(() => codexBaseline(form));

  useEffect(() => {
    if (source || !active) return;
    const request = begin();
    if (!request) return;
    let cancelled = false;
    void readDraft<ProviderKeyConfig>(provider, route, request)
      .then((loaded) => {
        if (cancelled || !request.current()) return;
        const next = codexEditForm(provider, loaded.original);
        setSource(loaded);
        setForm(next);
        setBaseline(codexBaseline(next));
        setLoadFailure('');
      })
      .catch((err: unknown) => {
        if (cancelled || !request.current()) return;
        setLoadFailure(
          isDraftConflict(err) ? 'provider_draft.conflict' : 'provider_draft.load_failed'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [active, attempt, begin, provider, route, source]);

  const retry = () => {
    setLoadFailure('');
    setAttempt((n) => n + 1);
  };
  return {
    form,
    setForm,
    baseline,
    setBaseline,
    source,
    retry,
    loadFailure,
    loading: !source && !loadFailure,
  };
}

async function commitDraft(
  provider: CodexEditorProvider,
  source: Source,
  editIndex: number | null,
  payload: ProviderKeyConfig,
  { isModelsDirty, isHeadersDirty }: ReturnType<typeof useCodexFormChanges>,
  request: EditorRequest
) {
  if (source.managed && provider === 'codex') {
    const changes = codexChanges(source.original, payload, isModelsDirty, isHeadersDirty);
    await saveManagedDraft('codex', source.original, changes, request);
    return;
  }

  const nextList = await prepareLegacyList(provider, source, editIndex, payload, request);
  if (!request.current()) return;
  if (provider === 'xai' && source.original?.credentialId && editIndex !== null) {
    await providersApi.updateXaiConfig(editIndex, payload);
  } else if (provider === 'xai') {
    await providersApi.saveXaiConfigs(nextList);
  } else {
    await providersApi.saveCodexConfigs(nextList);
  }
  if (!request.current()) return;
  const configKey = provider === 'xai' ? 'xai-api-key' : 'codex-api-key';
  const { updateConfigValue, clearCache } = useConfigStore.getState();
  updateConfigValue(configKey, nextList);
  clearCache(configKey);
}

type EditOptions = {
  provider: CodexEditorProvider;
  route: EditorRoute;
  session: Session;
  features: CodexEditFeatures;
  disableControls: boolean;
  handleBack: () => void;
  t: TFunction;
};

export function useCodexEditDraft({
  provider,
  route,
  session,
  features,
  disableControls,
  handleBack,
  t,
}: EditOptions) {
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { form, setForm, source, baseline, setBaseline, loading, loadFailure, retry } =
    useLoadedDraft(provider, route, session);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changes = useCodexFormChanges(form, baseline);
  const canGuard = session.active && !loading && !saving && !route.invalid && !!source;
  const canSave = canGuard && !disableControls;

  const { allowNextNavigation } = useUnsavedChangesGuard({
    enabled: canGuard,
    shouldBlock: ({ currentLocation, nextLocation }) =>
      changes.isDirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        targetChanged(route, nextLocation.state)),
    dialog: {
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
      variant: 'danger',
    },
  });

  const addDiscoveredModels = (selected: ModelInfo[]) => {
    if (!selected.length) return;
    const { entries, added } = mergeDiscoveredModels(form.modelEntries, selected);
    setForm((current) => ({ ...current, modelEntries: entries }));
    if (added)
      showNotification(
        t(`ai_providers.${provider}_models_fetch_added`, { count: added }),
        'success'
      );
  };

  const handleSave = async () => {
    const issue = codexValidationIssue(provider, form);
    if (issue) {
      showNotification(t(issue), 'error');
      return;
    }
    if (!canSave || !source) return;
    const request = session.begin();
    if (!request) return;
    if (!form.baseUrl?.trim()) {
      showNotification(t(`notification.${provider}_base_url_required`), 'error');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = codexPayload(provider, source.original, form, features);
      await commitDraft(provider, source, route.index, payload, changes, request);
      if (!request.current()) return;
      showNotification(
        route.index !== null
          ? t(`notification.${provider}_config_updated`)
          : t(`notification.${provider}_config_added`),
        'success'
      );
      allowNextNavigation();
      setBaseline(codexBaseline(form));
      handleBack();
    } catch (err) {
      if (!request.current()) return;
      const message = isDraftConflict(err) ? t('provider_draft.conflict') : draftErrorMessage(err);
      setError(message);
      showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
    } finally {
      if (request.current()) setSaving(false);
    }
  };

  return {
    form,
    setForm,
    credentialId: source?.original?.credentialId,
    loading,
    loadFailure,
    retry,
    saving,
    error,
    canSave,
    handleSave,
    addDiscoveredModels,
  };
}
