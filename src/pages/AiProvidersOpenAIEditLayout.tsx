import {
  targetChanged,
  useEditorRoute,
  useEditorSession,
  type EditorRoute,
} from '@/features/providers/useEditorSession';
import {
  prepareLegacyList,
  isDraftConflict,
  readDraft,
  saveManagedDraft,
} from '@/features/providers/editorDraft';
import { emptyKeyRow, openAIChanges } from '@/features/providers/editorChanges';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type { Dispatch, SetStateAction } from 'react';
import { isValidCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import { tierDraftKey } from '@/utils/serviceTierPolicy';
import { isValidModelContextLength } from '@/utils/modelContextLength';
import { copyModelThinking, isValidModelThinking } from '@/utils/modelThinking';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { providersApi } from '@/services/api';
import {
  useAuthStore,
  useConfigStore,
  useNotificationStore,
  useOpenAIEditDraftStore,
} from '@/stores';
import {
  entriesToModels,
  missingModelName,
  modelsToEntries,
} from '@/components/ui/modelInputListUtils';
import { normalizeModelInputModalities } from '@/utils/modelInputModalities';
import type { ApiKeyEntry, OpenAIProviderConfig } from '@/types';
import type { ModelInfo } from '@/utils/models';
import { buildHeaderObject, headersToEntries, normalizeHeaderEntries } from '@/utils/headers';
import { areKeyValueEntriesEqual, areModelEntriesEqual } from '@/utils/compare';
import { buildApiKeyEntry } from '@/components/providers/utils';
import type { ModelEntry, OpenAIFormState } from '@/components/providers/types';
import type { KeyTestStatus, OpenAIEditBaseline } from '@/stores/useOpenAIEditDraftStore';

type LocationState = { fromAiProviders?: boolean } | null;

export type OpenAIEditOutletContext = {
  standaloneId?: string;
  connection: ApiClientConnectionSnapshot;
  loadFailure: string;
  retryLoad: () => void;
  saveError: string;
  hasIndexParam: boolean;
  editIndex: number | null;
  invalidIndexParam: boolean;
  invalidIndex: boolean;
  disableControls: boolean;
  loading: boolean;
  saving: boolean;
  form: OpenAIFormState;
  setForm: Dispatch<SetStateAction<OpenAIFormState>>;
  testModel: string;
  setTestModel: Dispatch<SetStateAction<string>>;
  testStatus: 'idle' | 'loading' | 'success' | 'error';
  setTestStatus: Dispatch<SetStateAction<'idle' | 'loading' | 'success' | 'error'>>;
  testMessage: string;
  setTestMessage: Dispatch<SetStateAction<string>>;
  keyTestStatuses: KeyTestStatus[];
  setDraftKeyTestStatus: (keyIndex: number, status: KeyTestStatus) => void;
  resetDraftKeyTestStatuses: (count: number) => void;
  availableModels: string[];
  handleBack: () => void;
  handleSave: () => Promise<void>;
  mergeDiscoveredModels: (selectedModels: ModelInfo[]) => void;
};

const buildEmptyForm = (): OpenAIFormState => ({
  name: '',
  priority: undefined,
  prefix: '',
  baseUrl: '',
  headers: [],
  apiKeyEntries: [buildApiKeyEntry()],
  modelEntries: [{ name: '', alias: '' }],
  testModel: undefined,
});

const getErrorMessage = (err: unknown) => {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return '';
};

const normalizeModelEntries = (entries: ModelEntry[]) =>
  (entries ?? []).reduce<ModelEntry[]>((acc, entry) => {
    const name = String(entry?.name ?? '').trim();
    let alias = String(entry?.alias ?? '').trim();
    if (name && (alias === '' || alias === name)) {
      alias = '';
    }
    if (!name && !alias) return acc;
    acc.push({
      name,
      alias,
      displayName: entry.displayName?.trim() || undefined,
      maxContextLength: entry.maxContextLength,
      thinking: copyModelThinking(entry.thinking),
      inputModalities: normalizeModelInputModalities(entry.inputModalities),
    });
    return acc;
  }, []);

const normalizeKeyHeaders = (headers: ApiKeyEntry['headers']) => {
  if (!headers || typeof headers !== 'object') return [];
  return Object.entries(headers)
    .map(([key, value]) => ({ key: String(key ?? '').trim(), value: String(value ?? '').trim() }))
    .filter((entry) => entry.key || entry.value)
    .sort((a, b) => {
      const byKey = a.key.toLowerCase().localeCompare(b.key.toLowerCase());
      if (byKey !== 0) return byKey;
      return a.value.localeCompare(b.value);
    });
};

const normalizeApiKeyEntries = (entries: ApiKeyEntry[]) =>
  (entries ?? []).reduce<
    Array<{
      apiKey: string;
      credentialId?: string;
      tiers: string;
      weight: number | null;
      proxyUrl: string;
      headers: Array<{ key: string; value: string }>;
    }>
  >((acc, entry) => {
    const apiKey = String(entry?.apiKey ?? '').trim();
    const proxyUrl = String(entry?.proxyUrl ?? '').trim();
    const headers = normalizeKeyHeaders(entry?.headers);
    if (emptyKeyRow(entry)) return acc;
    acc.push({
      apiKey,
      credentialId: entry.credentialId,
      proxyUrl,
      headers,
      tiers: tierDraftKey(entry.serviceTiers),
      weight: entry.weight ?? null,
    });
    return acc;
  }, []);

const buildOpenAIBaseline = (form: OpenAIFormState, testModel: string): OpenAIEditBaseline => ({
  name: String(form.name ?? '').trim(),
  requestRetry: form.requestRetry ?? null,
  tiers: tierDraftKey(form.serviceTiers),
  requestScopedErrors: JSON.stringify(form.requestScopedErrors ?? []),
  priority:
    form.priority !== undefined && Number.isFinite(form.priority)
      ? Math.trunc(form.priority)
      : null,
  prefix: String(form.prefix ?? '').trim(),
  baseUrl: String(form.baseUrl ?? '').trim(),
  headers: normalizeHeaderEntries(form.headers),
  apiKeyEntries: normalizeApiKeyEntries(form.apiKeyEntries),
  models: normalizeModelEntries(form.modelEntries),
  testModel: String(testModel ?? '').trim(),
});

const areNormalizedApiKeyEntriesEqual = (
  a: OpenAIEditBaseline['apiKeyEntries'],
  b: ReturnType<typeof normalizeApiKeyEntries>
) => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (
      (left.tiers ?? '{}') !== right.tiers ||
      left.credentialId !== right.credentialId ||
      left.apiKey !== right.apiKey ||
      left.proxyUrl !== right.proxyUrl ||
      left.weight !== right.weight
    )
      return false;
    if (!areKeyValueEntriesEqual(left.headers, right.headers)) return false;
  }
  return true;
};

export function AiProvidersOpenAIEditLayout() {
  const route = useEditorRoute('openai');
  return <OpenAIEditor key={route.key} route={route} />;
}

function OpenAIEditor({ route }: { route: EditorRoute }) {
  const {
    draft,
    form,
    testModel,
    hasIndexParam,
    params,
    active,
    loading,
    saving,
    invalidIndexParam,
    invalidIndex,
    t,
    disableControls,
    source,
    begin,
    showNotification,
    setSaving,
    setSaveError,
    initialData,
    editIndex,
    setDraftBaseline,
    draftKey,
    handleBack,
    connection,
    standaloneId,
    loadFailure,
    retryLoad,
    saveError,
    setForm,
    setTestModel,
    testStatus,
    setTestStatus,
    testMessage,
    setTestMessage,
    keyTestStatuses,
    handleSetDraftKeyTestStatus,
    handleResetDraftKeyTestStatuses,
    availableModels,
    mergeDiscoveredModels,
  } = useOpenAIEditorDraft(route);

  const baseline = draft?.baseline ?? null;
  const normalizedHeaders = useMemo(() => normalizeHeaderEntries(form.headers), [form.headers]);
  const normalizedModels = useMemo(
    () => normalizeModelEntries(form.modelEntries),
    [form.modelEntries]
  );
  const normalizedApiKeyEntries = useMemo(
    () => normalizeApiKeyEntries(form.apiKeyEntries),
    [form.apiKeyEntries]
  );
  const normalizedPriority = useMemo(() => {
    return form.priority !== undefined && Number.isFinite(form.priority)
      ? Math.trunc(form.priority)
      : null;
  }, [form.priority]);
  const normalizedTestModel = useMemo(() => String(testModel ?? '').trim(), [testModel]);
  const isHeadersDirty = useMemo(() => {
    if (!baseline) return false;
    return !areKeyValueEntriesEqual(baseline.headers, normalizedHeaders);
  }, [baseline, normalizedHeaders]);
  const isModelsDirty = useMemo(() => {
    if (!baseline) return false;
    return !areModelEntriesEqual(baseline.models, normalizedModels);
  }, [baseline, normalizedModels]);
  const isApiKeyEntriesDirty = useMemo(() => {
    if (!baseline) return false;
    return !areNormalizedApiKeyEntriesEqual(baseline.apiKeyEntries, normalizedApiKeyEntries);
  }, [baseline, normalizedApiKeyEntries]);
  const isDirty =
    Boolean(draft?.initialized) &&
    baseline !== null &&
    (baseline.name !== form.name.trim() ||
      baseline.priority !== normalizedPriority ||
      baseline.requestRetry !== (form.requestRetry ?? null) ||
      (baseline.tiers ?? '{}') !== tierDraftKey(form.serviceTiers) ||
      baseline.requestScopedErrors !== JSON.stringify(form.requestScopedErrors ?? []) ||
      baseline.prefix !== form.prefix.trim() ||
      baseline.baseUrl !== form.baseUrl.trim() ||
      baseline.testModel !== normalizedTestModel ||
      isHeadersDirty ||
      isApiKeyEntriesDirty ||
      isModelsDirty);
  const editorRootPath = useMemo(() => {
    if (hasIndexParam) {
      return `/ai-providers/openai/${params.index ?? ''}`;
    }
    return '/ai-providers/openai/new';
  }, [hasIndexParam, params.index]);
  const canGuard = active && !loading && !saving && !invalidIndexParam && !invalidIndex;

  const { allowNextNavigation } = useUnsavedChangesGuard({
    enabled: canGuard,
    shouldBlock: ({ nextLocation }) => {
      const nextPath = nextLocation.pathname;
      const isWithinRoot = nextPath === editorRootPath || nextPath.startsWith(`${editorRootPath}/`);
      return isDirty && (!isWithinRoot || targetChanged(route, nextLocation.state));
    },
    dialog: {
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
      variant: 'danger',
    },
  });

  const handleSave = useCallback(async () => {
    if (disableControls || saving || !source || invalidIndex || invalidIndexParam) return;
    const request = begin();
    if (!request) return;
    if (form.modelEntries.some(missingModelName)) {
      showNotification(t('notification.openai_model_name_required'), 'error');
      return;
    }
    if (form.modelEntries.some((entry) => !isValidModelThinking(entry.thinking))) {
      showNotification(t('model_thinking.invalid'), 'error');
      return;
    }
    if (form.modelEntries.some((entry) => !isValidModelContextLength(entry.maxContextLength))) {
      showNotification(t('common.model_context_length_invalid'), 'error');
      return;
    }
    const ruleIssue = form.requestScopedErrors?.map(validateRequestScopedErrorRule).find(Boolean);
    if (ruleIssue) {
      showNotification(t(`request_scoped_errors.invalid_${ruleIssue}`), 'error');
      return;
    }
    if (!isValidCredentialRequestRetry(form.requestRetry)) {
      showNotification(t('ai_providers.request_retry_invalid'), 'error');
      return;
    }
    if (form.apiKeyEntries.some((entry) => !isValidCredentialWeight(entry.weight))) {
      showNotification(t('ai_providers.weight_invalid'), 'error');
      return;
    }
    const name = form.name.trim();
    const baseUrl = form.baseUrl.trim();

    if (!name || !baseUrl) {
      showNotification(t('notification.openai_provider_required'), 'error');
      return;
    }

    const entries = form.apiKeyEntries.filter((entry) => !emptyKeyRow(entry));
    if (entries.some((entry) => !entry.apiKey.trim())) {
      showNotification(t('provider_draft.key_required'), 'error');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const payload: OpenAIProviderConfig = {
        ...initialData,
        name,
        requestRetry: form.requestRetry,
        serviceTiers: form.serviceTiers,
        requestScopedErrors: form.requestScopedErrors,
        prefix: form.prefix?.trim() || undefined,
        baseUrl,
        headers: buildHeaderObject(form.headers),
        priority: normalizedPriority ?? undefined,
        apiKeyEntries: entries.map((entry: ApiKeyEntry) => ({
          ...entry,
          apiKey: entry.apiKey.trim(),
          weight: entry.weight,
          proxyUrl: entry.proxyUrl?.trim() || undefined,
          headers: entry.headers,
        })),
      };
      if (baseline?.testModel !== normalizedTestModel)
        payload.testModel = normalizedTestModel || undefined;
      payload.models = entriesToModels(form.modelEntries);

      if (source.managed) {
        const changes = openAIChanges(
          initialData,
          payload,
          isModelsDirty,
          isHeadersDirty,
          isApiKeyEntriesDirty
        );
        await saveManagedDraft('openai', initialData, changes, request);
      } else {
        const nextList = await prepareLegacyList('openai', source, editIndex, payload, request);
        if (!request.current()) return;
        await providersApi.saveOpenAIProviders(nextList);
        if (!request.current()) return;
        const { updateConfigValue, clearCache } = useConfigStore.getState();
        updateConfigValue('openai-compatibility', nextList);
        clearCache('openai-compatibility');
      }
      if (!request.current()) return;
      showNotification(
        editIndex !== null
          ? t('notification.openai_provider_updated')
          : t('notification.openai_provider_added'),
        'success'
      );
      allowNextNavigation();
      setDraftBaseline(draftKey, buildOpenAIBaseline(form, testModel));
      handleBack();
    } catch (err: unknown) {
      if (!request.current()) return;
      const message = isDraftConflict(err) ? t('provider_draft.conflict') : getErrorMessage(err);
      setSaveError(message);
      showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
    } finally {
      if (request.current()) setSaving(false);
    }
  }, [
    setSaving,
    setSaveError,
    allowNextNavigation,
    draftKey,
    editIndex,
    form,
    handleBack,
    initialData,
    source,
    baseline,
    begin,
    disableControls,
    invalidIndex,
    invalidIndexParam,
    isApiKeyEntriesDirty,
    isModelsDirty,
    isHeadersDirty,
    normalizedPriority,
    normalizedTestModel,
    saving,
    setDraftBaseline,
    showNotification,
    t,
    testModel,
  ]);

  return (
    <Outlet
      context={
        {
          hasIndexParam,
          editIndex,
          invalidIndexParam,
          invalidIndex,
          disableControls,
          loading,
          connection,
          standaloneId,
          loadFailure,
          retryLoad,
          saveError,
          saving,
          form,
          setForm,
          testModel,
          setTestModel,
          testStatus,
          setTestStatus,
          testMessage,
          setTestMessage,
          keyTestStatuses,
          setDraftKeyTestStatus: handleSetDraftKeyTestStatus,
          resetDraftKeyTestStatuses: handleResetDraftKeyTestStatuses,
          availableModels,
          handleBack,
          handleSave,
          mergeDiscoveredModels,
        } satisfies OpenAIEditOutletContext
      }
    />
  );
}

function useOpenAIEditorDraft(route: EditorRoute) {
  const { active, begin, connection } = useEditorSession(route.scope);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { showNotification } = useNotificationStore();

  const params = useParams<{ index?: string }>();
  const hasIndexParam = typeof params.index === 'string';
  const { index: editIndex, invalid: invalidIndexParam, key: draftKey } = route;
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const disableControls = connectionStatus !== 'connected' || !active;
  const [saving, setSaving] = useState(false);
  const [loadFailure, setLoadFailure] = useState('');
  const [saveError, setSaveError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const retryLoad = useCallback(() => {
    setLoadFailure('');
    setAttempt((n) => n + 1);
  }, []);

  const draft = useOpenAIEditDraftStore((state) => state.drafts[draftKey]);
  const acquireDraft = useOpenAIEditDraftStore((state) => state.acquireDraft);
  const releaseDraft = useOpenAIEditDraftStore((state) => state.releaseDraft);
  const initDraft = useOpenAIEditDraftStore((state) => state.initDraft);
  const setDraftBaseline = useOpenAIEditDraftStore((state) => state.setDraftBaseline);
  const setDraftForm = useOpenAIEditDraftStore((state) => state.setDraftForm);
  const setDraftTestModel = useOpenAIEditDraftStore((state) => state.setDraftTestModel);
  const setDraftTestStatus = useOpenAIEditDraftStore((state) => state.setDraftTestStatus);
  const setDraftTestMessage = useOpenAIEditDraftStore((state) => state.setDraftTestMessage);
  const setDraftKeyTestStatus = useOpenAIEditDraftStore((state) => state.setDraftKeyTestStatus);
  const resetDraftKeyTestStatuses = useOpenAIEditDraftStore(
    (state) => state.resetDraftKeyTestStatuses
  );

  const form = draft?.form ?? buildEmptyForm();
  const testModel = draft?.testModel ?? '';
  const testStatus = draft?.testStatus ?? 'idle';
  const testMessage = draft?.testMessage ?? '';
  const keyTestStatuses = draft?.keyTestStatuses ?? [];

  const setForm: Dispatch<SetStateAction<OpenAIFormState>> = useCallback(
    (action) => {
      setDraftForm(draftKey, action);
    },
    [draftKey, setDraftForm]
  );

  const setTestModel: Dispatch<SetStateAction<string>> = useCallback(
    (action) => {
      setDraftTestModel(draftKey, action);
    },
    [draftKey, setDraftTestModel]
  );

  const setTestStatus: Dispatch<SetStateAction<'idle' | 'loading' | 'success' | 'error'>> =
    useCallback(
      (action) => {
        setDraftTestStatus(draftKey, action);
      },
      [draftKey, setDraftTestStatus]
    );

  const setTestMessage: Dispatch<SetStateAction<string>> = useCallback(
    (action) => {
      setDraftTestMessage(draftKey, action);
    },
    [draftKey, setDraftTestMessage]
  );

  const handleSetDraftKeyTestStatus = useCallback(
    (keyIndex: number, status: KeyTestStatus) => {
      setDraftKeyTestStatus(draftKey, keyIndex, status);
    },
    [draftKey, setDraftKeyTestStatus]
  );

  const handleResetDraftKeyTestStatuses = useCallback(
    (count: number) => {
      resetDraftKeyTestStatuses(draftKey, count);
    },
    [draftKey, resetDraftKeyTestStatuses]
  );

  const source = draft?.source;
  const initialData = source?.original;
  const standaloneId =
    initialData && !initialData.apiKeyEntries.length ? initialData.credentialId : undefined;
  const invalidIndex = Boolean(loadFailure);
  const loading = !source && !loadFailure && !invalidIndexParam;

  const availableModels = useMemo(
    () => form.modelEntries.map((entry) => entry.name.trim()).filter(Boolean),
    [form.modelEntries]
  );

  useEffect(() => {
    acquireDraft(draftKey);
    return () => releaseDraft(draftKey);
  }, [acquireDraft, draftKey, releaseDraft]);

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromAiProviders) {
      navigate(-1);
      return;
    }
    navigate('/ai-providers', { replace: true });
  }, [location.state, navigate]);

  useEffect(() => {
    // Model selection opens a second route layer. Both layers use the same
    // immutable source and baseline, including the original revision.
    if (!active || source || invalidIndexParam) return;
    const request = begin();
    if (!request) return;
    let cancelled = false;
    void readDraft<OpenAIProviderConfig>('openai', route, request)
      .then((loaded) => {
        if (cancelled || !request.current()) return;
        setLoadFailure('');
        const entry = loaded.original;
        const seededForm: OpenAIFormState = entry
          ? {
              name: entry.name,
              requestRetry: entry.requestRetry,
              serviceTiers: entry.serviceTiers,
              requestScopedErrors: entry.requestScopedErrors,
              priority: entry.priority,
              prefix: entry.prefix ?? '',
              baseUrl: entry.baseUrl,
              headers: headersToEntries(entry.headers),
              testModel: entry.testModel,
              modelEntries: modelsToEntries(entry.models),
              apiKeyEntries: entry.apiKeyEntries,
            }
          : buildEmptyForm();
        const available = seededForm.modelEntries.map((m) => m.name.trim()).filter(Boolean);
        const initialTest =
          entry?.testModel && available.includes(entry.testModel)
            ? entry.testModel
            : (available[0] ?? '');
        initDraft(draftKey, {
          source: loaded,
          baseline: buildOpenAIBaseline(seededForm, initialTest),
          form: seededForm,
          testModel: initialTest,
          testStatus: 'idle',
          testMessage: '',
          keyTestStatuses: [],
        });
      })
      .catch((err: unknown) => {
        if (!cancelled && request.current())
          setLoadFailure(
            isDraftConflict(err) ? 'provider_draft.conflict' : 'provider_draft.load_failed'
          );
      });
    return () => {
      cancelled = true;
    };
  }, [active, attempt, begin, draftKey, initDraft, invalidIndexParam, route, source]);

  useEffect(() => {
    if (loading) return;

    if (availableModels.length === 0) {
      if (testModel) {
        setTestModel('');
        setTestStatus('idle');
        setTestMessage('');
      }
      return;
    }

    if (!testModel || !availableModels.includes(testModel)) {
      setTestModel(availableModels[0]);
      setTestStatus('idle');
      setTestMessage('');
    }
  }, [availableModels, loading, setTestMessage, setTestModel, setTestStatus, testModel]);

  const mergeDiscoveredModels = useCallback(
    (selectedModels: ModelInfo[]) => {
      if (!selectedModels.length) return;

      let addedCount = 0;
      setForm((prev) => {
        const mergedEntries = prev.modelEntries.filter(
          (entry) => entry.name.trim() || entry.alias.trim()
        );
        const existing = new Set(mergedEntries.map((entry) => entry.name.trim()));

        selectedModels.forEach((model) => {
          const name = model.name.trim();
          if (!name || existing.has(name)) return;
          existing.add(name);
          mergedEntries.push({ name, alias: model.alias ?? '' });
          addedCount += 1;
        });

        return {
          ...prev,
          modelEntries: mergedEntries.length ? mergedEntries : [{ name: '', alias: '' }],
        };
      });

      if (addedCount > 0) {
        showNotification(
          t('ai_providers.openai_models_fetch_added', { count: addedCount }),
          'success'
        );
      }
    },
    [setForm, showNotification, t]
  );
  return {
    draft,
    form,
    testModel,
    hasIndexParam,
    params,
    active,
    loading,
    saving,
    invalidIndexParam,
    invalidIndex,
    t,
    disableControls,
    source,
    begin,
    showNotification,
    setSaving,
    setSaveError,
    initialData,
    editIndex,
    setDraftBaseline,
    draftKey,
    handleBack,
    connection,
    standaloneId,
    loadFailure,
    retryLoad,
    saveError,
    setForm,
    setTestModel,
    testStatus,
    setTestStatus,
    testMessage,
    setTestMessage,
    keyTestStatuses,
    handleSetDraftKeyTestStatus,
    handleResetDraftKeyTestStatuses,
    availableModels,
    mergeDiscoveredModels,
  };
}
