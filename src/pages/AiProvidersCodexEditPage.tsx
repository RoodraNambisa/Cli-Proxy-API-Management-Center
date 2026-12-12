import { useTierSupport } from '@/hooks/useTierSupport';
import { TierEditor, TierModelSelect } from '@/components/providers/ServiceTierPolicy';
import type { TierFields } from '@/utils/serviceTierPolicy';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { CodexImageGenerationSelect } from '@/components/providers/CodexImageGeneration';
import { ProxyRegionFields } from '@/features/proxyIp/ProxyRegionFields';
import { useProxyRegionCapability } from '@/features/proxyIp/useRegionCapability';
import { validProxyRegion } from '@/features/proxyIp/settings';
import { CredentialRequestRetryInput } from '@/components/providers/CredentialRequestRetryInput';
import { CredentialRequestScopedErrorsEditor } from '@/components/providers/RequestScopedErrorsEditor';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import { isValidCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { CredentialWeightInput } from '@/components/providers/CredentialWeightInput';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import { isValidModelContextLength } from '@/utils/modelContextLength';
import { copyModelThinking, isValidModelThinking } from '@/utils/modelThinking';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { HeaderInputList } from '@/components/ui/HeaderInputList';
import { CompatibleModelInputList } from '@/components/config/CompatibleModelInputList';
import { Modal } from '@/components/ui/Modal';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import { useConfigFieldFocus } from '@/hooks/useConfigFieldFocus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { modelsApi, providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import type { ProviderKeyConfig } from '@/types';
import { buildHeaderObject, headersToEntries, normalizeHeaderEntries } from '@/utils/headers';
import {
  areKeyValueEntriesEqual,
  areModelEntriesEqual,
  areStringArraysEqual,
} from '@/utils/compare';
import {
  entriesToModels,
  modelsToEntries,
  type ModelEntry,
} from '@/components/ui/modelInputListUtils';
import { excludedModelsToText, parseExcludedModels } from '@/components/providers/utils';
import type { ProviderFormState } from '@/components/providers';
import type { ModelInfo } from '@/utils/models';
import layoutStyles from './AiProvidersEditLayout.module.scss';
import styles from './AiProvidersPage.module.scss';

type LocationState = { fromAiProviders?: boolean } | null;

const buildEmptyForm = (): ProviderFormState => ({
  apiKey: '',
  priority: undefined,
  prefix: '',
  baseUrl: '',
  websockets: false,
  alphaSearch: false,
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

const getErrorMessage = (err: unknown) => {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return '';
};

const normalizeModelEntries = (entries: ModelEntry[]) =>
  (entries ?? []).reduce<ModelEntry[]>((acc, entry) => {
    const name = String(entry?.name ?? '').trim();
    let alias = String(entry?.alias ?? '').trim();
    if (name && alias === name) {
      alias = '';
    }
    if (!name && !alias) return acc;
    acc.push({
      name,
      alias,
      displayName: entry.displayName?.trim() || undefined,
      maxContextLength: entry.maxContextLength,
      thinking: copyModelThinking(entry.thinking),
      isCompat: entry.isCompat === true,
      'support-configuration-update': entry['support-configuration-update'] === true,
    });
    return acc;
  }, []);

type CodexFormBaseline = {
  tiers: string;
  apiKey: string;
  priority: number | null;
  weight: number | null;
  requestRetry: number | null;
  requestScopedErrors: string;
  prefix: string;
  baseUrl: string;
  websockets: boolean;
  alphaSearch: boolean;
  disableImageGeneration: ProviderKeyConfig['disableImageGeneration'];
  proxyUrl: string;
  proxyRegion: string;
  headers: ReturnType<typeof normalizeHeaderEntries>;
  models: ReturnType<typeof normalizeModelEntries>;
  excludedModels: string[];
};

const buildCodexBaseline = (form: ProviderFormState): CodexFormBaseline => ({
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
  websockets: Boolean(form.websockets),
  alphaSearch: Boolean(form.alphaSearch),
  tiers: JSON.stringify(form.serviceTiers ?? {}),
  disableImageGeneration: form.disableImageGeneration ?? null,
  proxyUrl: String(form.proxyUrl ?? '').trim(),
  proxyRegion: JSON.stringify(form.proxyRegion ?? {}),
  headers: normalizeHeaderEntries(form.headers),
  models: normalizeModelEntries(form.modelEntries),
  excludedModels: parseExcludedModels(form.excludedText ?? ''),
});

export function AiProvidersCodexEditPage({
  provider = 'codex',
}: { provider?: 'codex' | 'xai' } = {}) {
  const regionSupported = useProxyRegionCapability();
  const configKey = provider === 'xai' ? 'xai-api-key' : 'codex-api-key';
  const { t } = useTranslation();
  const editorActive = useRef(true);
  useEffect(() => {
    editorActive.current = true;
    return () => {
      editorActive.current = false;
    };
  }, []);
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ index?: string }>();

  const { showNotification } = useNotificationStore();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const disableControls = connectionStatus !== 'connected';

  const workModesSupported = useConfigStore(state => state.config?.raw?.['codex-work-modes-supported'] === true);
  const tierSupported = useTierSupport();
  const imageSupported = useCodexImageSupport();
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const updateConfigValue = useConfigStore((state) => state.updateConfigValue);
  const clearCache = useConfigStore((state) => state.clearCache);

  const [configs, setConfigs] = useState<ProviderKeyConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<ProviderFormState>(() => buildEmptyForm());
  const [baseline, setBaseline] = useState(() => buildCodexBaseline(buildEmptyForm()));

  const [modelDiscoveryOpen, setModelDiscoveryOpen] = useState(false);
  const [modelDiscoveryEndpoint, setModelDiscoveryEndpoint] = useState('');
  const [discoveredModels, setDiscoveredModels] = useState<ModelInfo[]>([]);
  const [modelDiscoveryFetching, setModelDiscoveryFetching] = useState(false);
  const [modelDiscoveryError, setModelDiscoveryError] = useState('');
  const [modelDiscoverySearch, setModelDiscoverySearch] = useState('');
  const [modelDiscoverySelected, setModelDiscoverySelected] = useState<Set<string>>(new Set());
  const autoFetchSignatureRef = useRef<string>('');
  const modelDiscoveryRequestIdRef = useRef(0);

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
      ? t(`ai_providers.${provider}_edit_modal_title`)
      : t(`ai_providers.${provider}_add_modal_title`);

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromAiProviders) {
      navigate(-1);
      return;
    }
    navigate(provider === 'xai' ? '/ai-providers/xai' : '/ai-providers', { replace: true });
  }, [location.state, navigate, provider]);

  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });
  const focusSection = new URLSearchParams(location.search).get('section');
  useConfigFieldFocus(
    swipeRef,
    focusSection === 'models'
      ? 'codex-models'
      : focusSection === 'alpha-search'
        ? 'codex-alpha-search'
        : focusSection === 'image-generation'
          ? 'codex-image-generation'
          : undefined,
    !loading && !invalidIndexParam && !invalidIndex
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleBack]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    fetchConfig(configKey)
      .then((value) => {
        if (cancelled) return;
        setConfigs(Array.isArray(value) ? (value as ProviderKeyConfig[]) : []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : '';
        setError(message || t('notification.refresh_failed'));
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fetchConfig, t, configKey]);

  useEffect(() => {
    if (loading) return;

    if (initialData) {
      const nextForm: ProviderFormState = {
        ...initialData,
        websockets: Boolean(initialData.websockets),
        alphaSearch: Boolean(initialData.alphaSearch),
        serviceTiers: initialData.serviceTiers,
        disableImageGeneration: initialData.disableImageGeneration,
        headers: headersToEntries(initialData.headers),
        modelEntries: modelsToEntries(initialData.models),
        excludedText: excludedModelsToText(initialData.excludedModels),
      };
      setForm(nextForm);
      setBaseline(buildCodexBaseline(nextForm));
      return;
    }
    const nextForm = buildEmptyForm();
    if (provider === 'xai') nextForm.baseUrl = 'https://api.x.ai/v1';
    setForm(nextForm);
    setBaseline(buildCodexBaseline(nextForm));
  }, [initialData, loading, provider]);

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
    baseline.websockets !== Boolean(form.websockets) ||
    baseline.alphaSearch !== Boolean(form.alphaSearch) ||
    baseline.tiers !== JSON.stringify(form.serviceTiers ?? {}) ||
    baseline.disableImageGeneration !== (form.disableImageGeneration ?? null) ||
    baseline.proxyUrl !== String(form.proxyUrl ?? '').trim() ||
    baseline.proxyRegion !== JSON.stringify(form.proxyRegion ?? {}) ||
    isHeadersDirty ||
    isModelsDirty ||
    isExcludedModelsDirty;
  const tiers = provider === 'codex' && tierSupported ? {
    fields: form.serviceTiers ?? {}, priority: form.priority,disabled: saving || disableControls,
    onChange: (serviceTiers: TierFields) => setForm(prev => ({ ...prev, serviceTiers })),
  }:undefined;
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

  const canSave = !disableControls && !saving && !loading && !invalidIndexParam && !invalidIndex;

  const discoveredModelsFiltered = useMemo(() => {
    const filter = modelDiscoverySearch.trim().toLowerCase();
    if (!filter) return discoveredModels;
    return discoveredModels.filter((model) => {
      const name = (model.name || '').toLowerCase();
      const alias = (model.alias || '').toLowerCase();
      const description = (model.description || '').toLowerCase();
      return name.includes(filter) || alias.includes(filter) || description.includes(filter);
    });
  }, [discoveredModels, modelDiscoverySearch]);
  const visibleDiscoveredModelNames = useMemo(
    () => discoveredModelsFiltered.map((model) => model.name),
    [discoveredModelsFiltered]
  );
  const allVisibleDiscoveredSelected = useMemo(
    () =>
      visibleDiscoveredModelNames.length > 0 &&
      visibleDiscoveredModelNames.every((name) => modelDiscoverySelected.has(name)),
    [modelDiscoverySelected, visibleDiscoveredModelNames]
  );

  const mergeDiscoveredModels = useCallback(
    (selectedModels: ModelInfo[]) => {
      if (!selectedModels.length) return;

      let addedCount = 0;
      setForm((prev) => {
        const mergedMap = new Map<string, ModelEntry>();
        prev.modelEntries.forEach((entry) => {
          const name = entry.name.trim();
          if (!name) return;
          mergedMap.set(name.toLowerCase(), { ...entry, name, alias: entry.alias?.trim() || '' });
        });

        selectedModels.forEach((model) => {
          const name = String(model.name ?? '').trim();
          if (!name) return;
          const key = name.toLowerCase();
          if (mergedMap.has(key)) return;
          mergedMap.set(key, { name, alias: model.alias ?? '' });
          addedCount += 1;
        });

        const mergedEntries = Array.from(mergedMap.values());
        return {
          ...prev,
          modelEntries: mergedEntries.length ? mergedEntries : [{ name: '', alias: '' }],
        };
      });

      if (addedCount > 0) {
        showNotification(
          t(`ai_providers.${provider}_models_fetch_added`, { count: addedCount }),
          'success'
        );
      }
    },
    [provider, setForm, showNotification, t]
  );

  const fetchCodexModelDiscovery = useCallback(async () => {
    const requestId = (modelDiscoveryRequestIdRef.current += 1);
    setModelDiscoveryFetching(true);
    setModelDiscoveryError('');

    try {
      const headerObject = buildHeaderObject(form.headers);
      const hasCustomAuthorization = Object.keys(headerObject).some(
        (key) => key.toLowerCase() === 'authorization'
      );
      const apiKey = form.apiKey.trim() || undefined;
      const list = await modelsApi.fetchV1ModelsViaApiCall(
        form.baseUrl ?? '',
        hasCustomAuthorization ? undefined : apiKey,
        headerObject
      );
      if (modelDiscoveryRequestIdRef.current !== requestId) return;
      setDiscoveredModels(list);
    } catch (err: unknown) {
      if (modelDiscoveryRequestIdRef.current !== requestId) return;
      setDiscoveredModels([]);
      const message = getErrorMessage(err);
      setModelDiscoveryError(`${t(`ai_providers.${provider}_models_fetch_error`)}: ${message}`);
    } finally {
      if (modelDiscoveryRequestIdRef.current === requestId) {
        setModelDiscoveryFetching(false);
      }
    }
  }, [provider, form.apiKey, form.baseUrl, form.headers, t]);

  useEffect(() => {
    if (!modelDiscoveryOpen) {
      autoFetchSignatureRef.current = '';
      modelDiscoveryRequestIdRef.current += 1;
      setModelDiscoveryFetching(false);
      return;
    }

    const nextEndpoint = modelsApi.buildV1ModelsEndpoint(form.baseUrl ?? '');
    setModelDiscoveryEndpoint(nextEndpoint);
    setDiscoveredModels([]);
    setModelDiscoverySearch('');
    setModelDiscoverySelected(new Set());
    setModelDiscoveryError('');

    if (!nextEndpoint) return;

    const headerObject = buildHeaderObject(form.headers);
    const hasCustomAuthorization = Object.keys(headerObject).some(
      (key) => key.toLowerCase() === 'authorization'
    );
    const hasApiKeyField = Boolean(form.apiKey.trim());
    const canAutoFetch = hasApiKeyField || hasCustomAuthorization;

    if (!canAutoFetch) return;

    const headerSignature = Object.entries(headerObject)
      .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map(([key, value]) => `${key}:${value}`)
      .join('|');
    const signature = `${nextEndpoint}||${form.apiKey.trim()}||${headerSignature}`;
    if (autoFetchSignatureRef.current === signature) return;
    autoFetchSignatureRef.current = signature;

    void fetchCodexModelDiscovery();
  }, [fetchCodexModelDiscovery, form.apiKey, form.baseUrl, form.headers, modelDiscoveryOpen]);

  useEffect(() => {
    const availableNames = new Set(discoveredModels.map((model) => model.name));
    setModelDiscoverySelected((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((name) => {
        if (availableNames.has(name)) {
          next.add(name);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [discoveredModels]);

  const toggleModelDiscoverySelection = (name: string) => {
    setModelDiscoverySelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const handleSelectVisibleDiscoveredModels = useCallback(() => {
    setModelDiscoverySelected((prev) => {
      const next = new Set(prev);
      visibleDiscoveredModelNames.forEach((name) => next.add(name));
      return next;
    });
  }, [visibleDiscoveredModelNames]);

  const handleClearDiscoveredModelSelection = useCallback(() => {
    setModelDiscoverySelected(new Set());
  }, []);

  const handleApplyDiscoveredModels = () => {
    const selectedModels = discoveredModels.filter((model) =>
      modelDiscoverySelected.has(model.name)
    );
    if (selectedModels.length) {
      mergeDiscoveredModels(selectedModels);
    }
    setModelDiscoveryOpen(false);
  };

  const handleSave = useCallback(async () => {
    if (provider === 'codex' && !validProxyRegion(form.proxyRegion ?? {})) {
      showNotification(t('proxy_ip.manual_invalid'), 'error');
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
    if (!baseUrl) {
      showNotification(t(`notification.${provider}_base_url_required`), 'error');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload: ProviderKeyConfig = {
        ...initialData,
        weight: form.weight,
        requestRetry: form.requestRetry,
        requestScopedErrors: form.requestScopedErrors,
        apiKey: form.apiKey.trim(),
        priority: form.priority !== undefined ? Math.trunc(form.priority) : undefined,
        prefix: form.prefix?.trim() || undefined,
        baseUrl,
        websockets: Boolean(form.websockets),
        alphaSearch: Boolean(form.alphaSearch),
        serviceTiers: provider === 'codex' && tierSupported ? form.serviceTiers : undefined,
        ...(provider === 'codex' && imageSupported
          ? { disableImageGeneration: form.disableImageGeneration }
          : {}),
        proxyUrl: form.proxyUrl?.trim() || undefined,
        proxyRegion: form.proxyRegion,
        headers: buildHeaderObject(form.headers),
        models: entriesToModels(form.modelEntries),
        excludedModels: parseExcludedModels(form.excludedText),
      };

      const nextList =
        editIndex !== null
          ? configs.map((item, idx) => (idx === editIndex ? payload : item))
          : [...configs, payload];

      if (initialData?.credentialId && editIndex !== null)
        await (provider === 'xai'
          ? providersApi.updateXaiConfig(editIndex, payload)
          : providersApi.updateCodexConfig(editIndex, payload));
      else
        await (provider === 'xai'
          ? providersApi.saveXaiConfigs(nextList)
          : providersApi.saveCodexConfigs(nextList));
      if (!editorActive.current) return;
      updateConfigValue(configKey, nextList);
      clearCache(configKey);
      showNotification(
        editIndex !== null
          ? t(`notification.${provider}_config_updated`)
          : t(`notification.${provider}_config_added`),
        'success'
      );
      allowNextNavigation();
      setBaseline(buildCodexBaseline(form));
      handleBack();
    } catch (err: unknown) {
      if (!editorActive.current) return;
      const message = err instanceof Error ? err.message : '';
      setError(message);
      showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
    } finally {
      if (editorActive.current) setSaving(false);
    }
  }, [
    provider,
    configKey,
    allowNextNavigation,
    canSave,
    clearCache,
    configs,
    editIndex,
    form,
    imageSupported,
    tierSupported,
    initialData,
    handleBack,
    showNotification,
    t,
    updateConfigValue,
  ]);

  const canOpenModelDiscovery =
    !disableControls &&
    !saving &&
    !loading &&
    !invalidIndexParam &&
    !invalidIndex &&
    Boolean((form.baseUrl ?? '').trim());
  const canApplyModelDiscovery =
    !disableControls && !saving && !modelDiscoveryFetching && modelDiscoverySelected.size > 0;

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
              label={t(`ai_providers.${provider}_add_modal_key_label`)}
              value={form.apiKey}
              onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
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
              label={t('ai_providers.priority_label')}
              hint={t('ai_providers.priority_hint')}
              type="number"
              step={1}
              value={form.priority ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                const parsed = raw.trim() === '' ? undefined : Number(raw);
                setForm((prev) => ({
                  ...prev,
                  priority: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
                }));
              }}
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
            <Input
              label={t(`ai_providers.${provider}_add_modal_url_label`)}
              value={form.baseUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
              disabled={disableControls || saving}
            />
            <div className="form-group">
              <label>{t(`ai_providers.${provider}_websockets_label`)}</label>
              <ToggleSwitch
                checked={Boolean(form.websockets)}
                onChange={(value) => setForm((prev) => ({ ...prev, websockets: value }))}
                disabled={disableControls || saving}
                ariaLabel={t(`ai_providers.${provider}_websockets_label`)}
              />
              <div className="hint">{t(`ai_providers.${provider}_websockets_hint`)}</div>
            </div>
            {provider === 'codex' && (
              <div id="codex-alpha-search" className="form-group">
                <label>{t(`ai_providers.${provider}_alpha_search_label`)}</label>
                <ToggleSwitch
                  checked={Boolean(form.alphaSearch)}
                  onChange={(value) => setForm((prev) => ({ ...prev, alphaSearch: value }))}
                  disabled={disableControls || saving}
                  ariaLabel={t(`ai_providers.${provider}_alpha_search_label`)}
                />
                <div className="hint">{t(`ai_providers.${provider}_alpha_search_hint`)}</div>
              </div>
            )}
            {tiers && <TierEditor {...tiers} authName={initialData?.credentialId} configId={initialData?.credentialId} suggestions={[...form.modelEntries.map(m => m.name), ...discoveredModels.map(m => m.name)]} />}
            {provider === 'codex' && imageSupported && (
              <CodexImageGenerationSelect
                id="codex-image-generation"
                value={form.disableImageGeneration}
                onChange={(mode) => setForm((prev) => ({ ...prev, disableImageGeneration: mode }))}
                disabled={disableControls || saving}
              />
            )}
            <Input
              label={t(`ai_providers.${provider}_add_modal_proxy_label`)}
              value={form.proxyUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, proxyUrl: e.target.value }))}
              disabled={disableControls || saving}
            />
            {provider === 'codex' && (
              <div className="form-group">
                <ProxyRegionFields
                  value={form.proxyRegion}
                  onChange={(proxyRegion) => setForm((prev) => ({ ...prev, proxyRegion }))}
                  disabled={!regionSupported || disableControls || saving}
                />
              </div>
            )}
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

            <div id="codex-models" className={styles.modelConfigSection}>
              <div className={styles.modelConfigHeader}>
                <label className={styles.modelConfigTitle}>
                  {t(`ai_providers.${provider}_models_label`)}
                </label>
                <div className={styles.modelConfigToolbar}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        modelEntries: [...prev.modelEntries, { name: '', alias: '' }],
                      }))
                    }
                    disabled={disableControls || saving}
                  >
                    {t(`ai_providers.${provider}_models_add_btn`)}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setModelDiscoveryOpen(true)}
                    disabled={!canOpenModelDiscovery}
                  >
                    {t(`ai_providers.${provider}_models_fetch_button`)}
                  </Button>
                </div>
              </div>
              <div className={styles.sectionHint}>{t(`ai_providers.${provider}_models_hint`)}</div>

              <CompatibleModelInputList
                renderModelSetting={tiers ? model => <TierModelSelect {...tiers} model={model}/>:undefined}
                showDisplayName
                showContextLength
                showThinking
                showCodexOptions={provider === 'codex' && workModesSupported}
                entries={form.modelEntries}
                onChange={(entries) => setForm((prev) => ({ ...prev, modelEntries: entries }))}
                namePlaceholder={t('common.model_name_placeholder')}
                aliasPlaceholder={t('common.model_alias_placeholder')}
                disabled={disableControls || saving}
                hideAddButton
                className={styles.modelInputList}
                rowClassName={styles.modelInputRow}
                inputClassName={styles.modelInputField}
                removeButtonClassName={styles.modelRowRemoveButton}
                removeButtonTitle={t('common.delete')}
                removeButtonAriaLabel={t('common.delete')}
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

            <Modal
              open={modelDiscoveryOpen}
              title={t(`ai_providers.${provider}_models_fetch_title`)}
              onClose={() => setModelDiscoveryOpen(false)}
              width={720}
              footer={
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setModelDiscoveryOpen(false)}
                    disabled={modelDiscoveryFetching}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleApplyDiscoveredModels}
                    disabled={!canApplyModelDiscovery}
                  >
                    {t(`ai_providers.${provider}_models_fetch_apply`)}
                  </Button>
                </>
              }
            >
              <div className={styles.openaiModelsContent}>
                <div className={styles.sectionHint}>
                  {t(`ai_providers.${provider}_models_fetch_hint`)}
                </div>
                <div className={styles.openaiModelsEndpointSection}>
                  <label className={styles.openaiModelsEndpointLabel}>
                    {t(`ai_providers.${provider}_models_fetch_url_label`)}
                  </label>
                  <div className={styles.openaiModelsEndpointControls}>
                    <input
                      className={`input ${styles.openaiModelsEndpointInput}`}
                      readOnly
                      value={modelDiscoveryEndpoint}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void fetchCodexModelDiscovery()}
                      loading={modelDiscoveryFetching}
                      disabled={disableControls || saving}
                    >
                      {t(`ai_providers.${provider}_models_fetch_refresh`)}
                    </Button>
                  </div>
                </div>
                <Input
                  label={t(`ai_providers.${provider}_models_search_label`)}
                  placeholder={t(`ai_providers.${provider}_models_search_placeholder`)}
                  value={modelDiscoverySearch}
                  onChange={(e) => setModelDiscoverySearch(e.target.value)}
                  disabled={modelDiscoveryFetching}
                />
                {discoveredModels.length > 0 && (
                  <div className={styles.modelDiscoveryToolbar}>
                    <div className={styles.modelDiscoveryToolbarActions}>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleSelectVisibleDiscoveredModels}
                        disabled={
                          disableControls ||
                          saving ||
                          modelDiscoveryFetching ||
                          discoveredModelsFiltered.length === 0 ||
                          allVisibleDiscoveredSelected
                        }
                      >
                        {t('ai_providers.model_discovery_select_visible')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleClearDiscoveredModelSelection}
                        disabled={
                          disableControls ||
                          saving ||
                          modelDiscoveryFetching ||
                          modelDiscoverySelected.size === 0
                        }
                      >
                        {t('ai_providers.model_discovery_clear_selection')}
                      </Button>
                    </div>
                    <div className={styles.modelDiscoverySelectionSummary}>
                      {t('ai_providers.model_discovery_selected_count', {
                        count: modelDiscoverySelected.size,
                      })}
                    </div>
                  </div>
                )}
                {modelDiscoveryError && <div className="error-box">{modelDiscoveryError}</div>}
                {modelDiscoveryFetching ? (
                  <div className={styles.sectionHint}>
                    {t(`ai_providers.${provider}_models_fetch_loading`)}
                  </div>
                ) : discoveredModels.length === 0 ? (
                  <div className={styles.sectionHint}>
                    {t(`ai_providers.${provider}_models_fetch_empty`)}
                  </div>
                ) : discoveredModelsFiltered.length === 0 ? (
                  <div className={styles.sectionHint}>
                    {t(`ai_providers.${provider}_models_search_empty`)}
                  </div>
                ) : (
                  <div className={styles.modelDiscoveryList}>
                    {discoveredModelsFiltered.map((model) => {
                      const checked = modelDiscoverySelected.has(model.name);
                      return (
                        <SelectionCheckbox
                          key={model.name}
                          checked={checked}
                          onChange={() => toggleModelDiscoverySelection(model.name)}
                          disabled={disableControls || saving || modelDiscoveryFetching}
                          ariaLabel={model.name}
                          className={`${styles.modelDiscoveryRow} ${
                            checked ? styles.modelDiscoveryRowSelected : ''
                          }`}
                          labelClassName={styles.modelDiscoverySelectionLabel}
                          label={
                            <div className={styles.modelDiscoveryMeta}>
                              <div className={styles.modelDiscoveryName}>
                                {model.name}
                                {model.alias && (
                                  <span className={styles.modelDiscoveryAlias}>{model.alias}</span>
                                )}
                              </div>
                              {model.description && (
                                <div className={styles.modelDiscoveryDesc}>{model.description}</div>
                              )}
                            </div>
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </Modal>
          </>
        )}
      </Card>
    </SecondaryScreenShell>
  );
}
