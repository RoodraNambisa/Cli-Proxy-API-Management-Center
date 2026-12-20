import { CredentialRequestRetryInput } from '@/components/providers/CredentialRequestRetryInput';
import { CredentialRequestScopedErrorsEditor } from '@/components/providers/RequestScopedErrorsEditor';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import { isValidCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { CredentialWeightInput } from '@/components/providers/CredentialWeightInput';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import { isValidModelContextLength } from '@/utils/modelContextLength';
import { copyModelThinking, isValidModelThinking } from '@/utils/modelThinking';
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { HeaderInputList } from '@/components/ui/HeaderInputList';
import { CompatibleModelInputList } from '@/components/config/CompatibleModelInputList';
import {
  missingModelName,
  modelEntryForSave,
  modelsToEntries,
  type ModelEntry,
} from '@/components/ui/modelInputListUtils';
import { useEditorEscape } from '@/features/providers/useEditorSession';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import type { ProviderKeyConfig } from '@/types';
import { excludedModelsToText, parseExcludedModels } from '@/components/providers/utils';
import { buildHeaderObject, headersToEntries, normalizeHeaderEntries } from '@/utils/headers';
import {
  areKeyValueEntriesEqual,
  areModelEntriesEqual,
  areStringArraysEqual,
} from '@/utils/compare';
import type { VertexFormState } from '@/components/providers';
import layoutStyles from './AiProvidersEditLayout.module.scss';

type LocationState = { fromAiProviders?: boolean } | null;

const buildEmptyForm = (): VertexFormState => ({
  apiKey: '',
  prefix: '',
  baseUrl: '',
  proxyUrl: '',
  headers: [],
  models: [],
  excludedModels: [],
  modelEntries: [{ name: '', alias: '' }],
  excludedText: '',
});

const parseIndexParam = (value: string | undefined) => {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeModelEntries = (entries: ModelEntry[]) =>
  (entries ?? []).reduce<ModelEntry[]>((acc, entry) => {
    const name = String(entry?.name ?? '').trim();
    const alias = String(entry?.alias ?? '').trim();
    if (!name && !alias) return acc;
    acc.push({
      name,
      alias,
      displayName: entry.displayName?.trim() || undefined,
      maxContextLength: entry.maxContextLength,
      thinking: copyModelThinking(entry.thinking),
      isCompat: entry.isCompat === true,
    });
    return acc;
  }, []);

type VertexFormBaseline = {
  apiKey: string;
  priority: number | null;
  weight: number | null;
  requestRetry: number | null;
  requestScopedErrors: string;
  prefix: string;
  baseUrl: string;
  proxyUrl: string;
  headers: ReturnType<typeof normalizeHeaderEntries>;
  models: ReturnType<typeof normalizeModelEntries>;
  excludedModels: string[];
};

const buildVertexBaseline = (form: VertexFormState): VertexFormBaseline => ({
  apiKey: String(form.apiKey ?? '').trim(),
  weight: form.weight ?? null,
  requestRetry: form.requestRetry ?? null,
  requestScopedErrors: JSON.stringify(form.requestScopedErrors ?? []),
  priority:
    form.priority !== undefined && Number.isFinite(form.priority)
      ? Math.trunc(form.priority)
      : null,
  prefix: String(form.prefix ?? '').trim(),
  baseUrl: String(form.baseUrl ?? '').trim(),
  proxyUrl: String(form.proxyUrl ?? '').trim(),
  headers: normalizeHeaderEntries(form.headers),
  models: normalizeModelEntries(form.modelEntries),
  excludedModels: parseExcludedModels(form.excludedText ?? ''),
});

export function AiProvidersVertexEditPage() {
  const {
    form,
    showNotification,
    t,
    canSave,
    setSaving,
    setError,
    initialData,
    editIndex,
    configs,
    updateConfigValue,
    clearCache,
    allowNextNavigation,
    setBaseline,
    handleBack,
    swipeRef,
    title,
    saving,
    loading,
    error,
    invalidIndexParam,
    invalidIndex,
    setForm,
    disableControls,
  } = useVertexEditorDraft();

  const handleSave = useCallback(async () => {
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
    if (!isValidCredentialWeight(form.weight)) {
      showNotification(t('ai_providers.weight_invalid'), 'error');
      return;
    }
    if (!canSave) return;

    const trimmedBaseUrl = (form.baseUrl ?? '').trim();
    const baseUrl = trimmedBaseUrl || undefined;

    setSaving(true);
    setError('');
    try {
      const payload: ProviderKeyConfig = {
        ...initialData,
        weight: form.weight,
        requestRetry: form.requestRetry,
        requestScopedErrors: form.requestScopedErrors,
        apiKey: form.apiKey.trim(),
        priority:
          form.priority !== undefined && Number.isFinite(form.priority)
            ? Math.trunc(form.priority)
            : undefined,
        prefix: form.prefix?.trim() || undefined,
        baseUrl,
        proxyUrl: form.proxyUrl?.trim() || undefined,
        headers: buildHeaderObject(form.headers),
        models: form.modelEntries
          .map((entry) => {
            const name = entry.name.trim();
            const alias = entry.alias.trim();
            if (!name || !alias) return null;
            return { ...modelEntryForSave(entry), name, alias };
          })
          .filter(Boolean) as ProviderKeyConfig['models'],
        excludedModels: parseExcludedModels(form.excludedText),
      };

      const nextList =
        editIndex !== null
          ? configs.map((item, idx) => (idx === editIndex ? payload : item))
          : [...configs, payload];

      if (initialData?.credentialId && editIndex !== null)
        await providersApi.updateVertexConfig(editIndex, payload);
      else await providersApi.saveVertexConfigs(nextList);
      updateConfigValue('vertex-api-key', nextList);
      clearCache('vertex-api-key');
      showNotification(
        editIndex !== null
          ? t('notification.vertex_config_updated')
          : t('notification.vertex_config_added'),
        'success'
      );
      allowNextNavigation();
      setBaseline(buildVertexBaseline(form));
      handleBack();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      setError(message);
      showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
    } finally {
      setSaving(false);
    }
  }, [
    setSaving,
    setError,
    setBaseline,
    allowNextNavigation,
    canSave,
    clearCache,
    configs,
    editIndex,
    form,
    handleBack,
    initialData,
    showNotification,
    t,
    updateConfigValue,
  ]);

  return (
    <SecondaryScreenShell
      ref={swipeRef}
      contentClassName={layoutStyles.content}
      title={title}
      onBack={handleBack}
      backLabel={t('common.back')}
      backAriaLabel={t('common.back')}
      hideTopBarBackButton
      hideTopBarRightAction
      floatingAction={
        <div className={layoutStyles.floatingActions}>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleBack}
            className={layoutStyles.floatingBackButton}
          >
            {t('common.back')}
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            loading={saving}
            disabled={!canSave}
            className={layoutStyles.floatingSaveButton}
          >
            {t('common.save')}
          </Button>
        </div>
      }
      isLoading={loading}
      loadingLabel={t('common.loading')}
    >
      <Card>
        {error && <div className="error-box">{error}</div>}
        {invalidIndexParam || invalidIndex ? (
          <div className="hint">{t('common.invalid_provider_index')}</div>
        ) : (
          <>
            <Input
              label={t('ai_providers.vertex_add_modal_key_label')}
              placeholder={t('ai_providers.vertex_add_modal_key_placeholder')}
              value={form.apiKey}
              onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
              disabled={disableControls || saving}
            />
            <Input
              label={t('ai_providers.prefix_label')}
              placeholder={t('ai_providers.prefix_placeholder')}
              value={form.prefix ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, prefix: e.target.value }))}
              hint={t('ai_providers.prefix_hint')}
              disabled={disableControls || saving}
            />
            <CredentialRequestRetryInput
              value={form.requestRetry}
              onChange={(requestRetry) => setForm((prev) => ({ ...prev, requestRetry }))}
              disabled={disableControls || saving}
            />
            <CredentialRequestScopedErrorsEditor
              value={form.requestScopedErrors}
              onChange={(requestScopedErrors) =>
                setForm((prev) => ({ ...prev, requestScopedErrors }))
              }
              disabled={disableControls || saving}
            />
            <CredentialWeightInput
              value={form.weight}
              onChange={(weight) => setForm((prev) => ({ ...prev, weight }))}
              disabled={disableControls || saving}
            />
            <Input
              label={t('ai_providers.vertex_add_modal_url_label')}
              placeholder={t('ai_providers.vertex_add_modal_url_placeholder')}
              value={form.baseUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
              disabled={disableControls || saving}
            />
            <Input
              label={t('ai_providers.vertex_add_modal_proxy_label')}
              placeholder={t('ai_providers.vertex_add_modal_proxy_placeholder')}
              value={form.proxyUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, proxyUrl: e.target.value }))}
              disabled={disableControls || saving}
            />
            <HeaderInputList
              entries={form.headers}
              onChange={(entries) => setForm((prev) => ({ ...prev, headers: entries }))}
              addLabel={t('common.custom_headers_add')}
              keyPlaceholder={t('common.custom_headers_key_placeholder')}
              valuePlaceholder={t('common.custom_headers_value_placeholder')}
              removeButtonTitle={t('common.delete')}
              removeButtonAriaLabel={t('common.delete')}
              disabled={disableControls || saving}
            />
            <div className="form-group">
              <label>{t('ai_providers.vertex_models_label')}</label>
              <CompatibleModelInputList
                showDisplayName
                showContextLength
                showThinking
                entries={form.modelEntries}
                onChange={(entries) => setForm((prev) => ({ ...prev, modelEntries: entries }))}
                addLabel={t('ai_providers.vertex_models_add_btn')}
                namePlaceholder={t('common.model_name_placeholder')}
                aliasPlaceholder={t('common.model_alias_placeholder')}
                removeButtonTitle={t('common.delete')}
                removeButtonAriaLabel={t('common.delete')}
                disabled={disableControls || saving}
              />
            </div>
            <div className="form-group">
              <label>{t('ai_providers.excluded_models_label')}</label>
              <textarea
                className="input"
                placeholder={t('ai_providers.excluded_models_placeholder')}
                value={form.excludedText}
                onChange={(e) => setForm((prev) => ({ ...prev, excludedText: e.target.value }))}
                rows={4}
                disabled={disableControls || saving}
              />
              <div className="hint">{t('ai_providers.excluded_models_hint')}</div>
            </div>
          </>
        )}
      </Card>
    </SecondaryScreenShell>
  );
}

function useVertexEditorDraft() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ index?: string }>();

  const { showNotification } = useNotificationStore();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const disableControls = connectionStatus !== 'connected';

  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const updateConfigValue = useConfigStore((state) => state.updateConfigValue);
  const clearCache = useConfigStore((state) => state.clearCache);

  const [configs, setConfigs] = useState<ProviderKeyConfig[]>([]);
  const loader = useMemo(
    () => ({ clearCache, fetchConfig, updateConfigValue }),
    [clearCache, fetchConfig, updateConfigValue]
  );
  const describeLoadError = useEffectEvent((err: unknown) =>
    (err instanceof Error && err.message) || t('notification.refresh_failed')
  );
  const [completed, setCompleted] = useState<typeof loader | null>(null);
  const loading = completed !== loader;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<VertexFormState>(() => buildEmptyForm());
  const [baseline, setBaseline] = useState(() => buildVertexBaseline(buildEmptyForm()));

  const hasIndexParam = typeof params.index === 'string';
  const editIndex = useMemo(() => parseIndexParam(params.index), [params.index]);
  const invalidIndexParam = hasIndexParam && editIndex === null;

  const initialData = useMemo(() => {
    if (editIndex === null) return undefined;
    return configs[editIndex];
  }, [configs, editIndex]);

  const invalidIndex = editIndex !== null && !initialData;

  const title =
    editIndex !== null
      ? t('ai_providers.vertex_edit_modal_title')
      : t('ai_providers.vertex_add_modal_title');

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromAiProviders) {
      navigate(-1);
      return;
    }
    navigate('/ai-providers', { replace: true });
  }, [location.state, navigate]);

  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });

  useEditorEscape(handleBack, saving);

  useEffect(() => {
    let cancelled = false;
    const { clearCache, fetchConfig, updateConfigValue } = loader;

    Promise.all([fetchConfig('vertex-api-key'), providersApi.getVertexConfigs()])
      .then(([configResult, vertexResult]) => {
        if (cancelled) return;

        const list = Array.isArray(vertexResult)
          ? (vertexResult as ProviderKeyConfig[])
          : Array.isArray(configResult)
            ? (configResult as ProviderKeyConfig[])
            : [];
        setError('');
        setConfigs(list);
        updateConfigValue('vertex-api-key', list);
        clearCache('vertex-api-key');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(describeLoadError(err));
      })
      .finally(() => {
        if (cancelled) return;
        setCompleted(loader);
      });

    return () => {
      cancelled = true;
    };
  }, [loader]);

  const [seed, setSeed] = useState({ source: initialData, completed, editIndex });
  if (
    !loading &&
    (initialData !== seed.source || seed.completed !== completed || editIndex !== seed.editIndex)
  ) {
    setSeed({ source: initialData, completed, editIndex });
    if (initialData) {
      const nextForm: VertexFormState = {
        ...initialData,
        headers: headersToEntries(initialData.headers),
        modelEntries: modelsToEntries(initialData.models),
        excludedText: excludedModelsToText(initialData.excludedModels),
      };
      setForm(nextForm);
      setBaseline(buildVertexBaseline(nextForm));
    } else {
      const nextForm = buildEmptyForm();
      setForm(nextForm);
      setBaseline(buildVertexBaseline(nextForm));
    }
  }

  const canSave = !disableControls && !saving && !loading && !invalidIndexParam && !invalidIndex;

  const normalizedHeaders = useMemo(() => normalizeHeaderEntries(form.headers), [form.headers]);
  const normalizedModels = useMemo(
    () => normalizeModelEntries(form.modelEntries),
    [form.modelEntries]
  );
  const normalizedExcludedModels = useMemo(
    () => parseExcludedModels(form.excludedText ?? ''),
    [form.excludedText]
  );
  const normalizedPriority = useMemo(() => {
    return form.priority !== undefined && Number.isFinite(form.priority)
      ? Math.trunc(form.priority)
      : null;
  }, [form.priority]);
  const isHeadersDirty = useMemo(
    () => !areKeyValueEntriesEqual(baseline.headers, normalizedHeaders),
    [baseline.headers, normalizedHeaders]
  );
  const isModelsDirty = useMemo(
    () => !areModelEntriesEqual(baseline.models, normalizedModels),
    [baseline.models, normalizedModels]
  );
  const isExcludedModelsDirty = useMemo(
    () => !areStringArraysEqual(baseline.excludedModels, normalizedExcludedModels),
    [baseline.excludedModels, normalizedExcludedModels]
  );
  const isDirty =
    baseline.apiKey !== form.apiKey.trim() ||
    baseline.priority !== normalizedPriority ||
    baseline.weight !== (form.weight ?? null) ||
    baseline.requestRetry !== (form.requestRetry ?? null) ||
    baseline.requestScopedErrors !== JSON.stringify(form.requestScopedErrors ?? []) ||
    baseline.prefix !== String(form.prefix ?? '').trim() ||
    baseline.baseUrl !== String(form.baseUrl ?? '').trim() ||
    baseline.proxyUrl !== String(form.proxyUrl ?? '').trim() ||
    isHeadersDirty ||
    isModelsDirty ||
    isExcludedModelsDirty;
  const canGuard = !loading && !saving && !invalidIndexParam && !invalidIndex;

  const { allowNextNavigation } = useUnsavedChangesGuard({
    enabled: canGuard,
    shouldBlock: ({ currentLocation, nextLocation }) =>
      isDirty && currentLocation.pathname !== nextLocation.pathname,
    dialog: {
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
      variant: 'danger',
    },
  });
  return {
    form,
    showNotification,
    t,
    canSave,
    setSaving,
    setError,
    initialData,
    editIndex,
    configs,
    updateConfigValue,
    clearCache,
    allowNextNavigation,
    setBaseline,
    handleBack,
    swipeRef,
    title,
    saving,
    loading,
    error,
    invalidIndexParam,
    invalidIndex,
    setForm,
    disableControls,
  };
}
