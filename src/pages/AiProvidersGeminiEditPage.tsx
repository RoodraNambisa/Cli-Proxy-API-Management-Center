import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import type { GeminiKeyConfig } from '@/types';
import type { ModelInfo } from '@/utils/models';
import { ModelDiscoveryDialog } from '@/features/providers/ModelDiscoveryFields';
import { useModelDiscovery } from '@/features/providers/useModelDiscovery';
import {
  geminiBaseline,
  geminiEditForm,
  mergeGeminiModels,
  persistGeminiSubmission,
  prepareGeminiSubmission,
  useGeminiDirty,
  type GeminiProvider,
} from '@/features/providerEditors/gemini/geminiEditForm';
import {
  ProviderEditScreen,
  ProviderRequestFields,
  ProviderModelFields,
  ProviderExcludedModels,
} from '@/features/providerEditors/shared/ProviderEditFields';

type LocationState = { fromAiProviders?: boolean } | null;
const parseIndexParam = (value: string | undefined) => {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
};

function useGeminiSource(provider: GeminiProvider, t: TFunction) {
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const request = useMemo(() => ({ fetchConfig, provider, t }), [fetchConfig, provider, t]);
  const [source, setSource] = useState<{ request: typeof request; configs: GeminiKeyConfig[] }>();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const pending =
      request.provider === 'interactions'
        ? providersApi.getInteractionsKeys()
        : request.fetchConfig('gemini-api-key');
    void pending
      .then((value) => {
        if (cancelled) return;
        setSource({ request, configs: Array.isArray(value) ? (value as GeminiKeyConfig[]) : [] });
        setError('');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : '';
        setError(message || request.t('notification.refresh_failed'));
        setSource((previous) => ({ request, configs: previous?.configs ?? [] }));
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  return { configs: source?.configs ?? [], loading: source?.request !== request, error, setError };
}

function useGeminiDraft(
  provider: GeminiProvider,
  editIndex: number | null,
  invalidIndexParam: boolean,
  handleBack: () => void,
  t: TFunction
) {
  const showNotification = useNotificationStore((state) => state.showNotification);
  const disableControls = useAuthStore((state) => state.connectionStatus !== 'connected');
  const updateConfigValue = useConfigStore((state) => state.updateConfigValue);
  const clearCache = useConfigStore((state) => state.clearCache);
  const { configs, loading, error, setError } = useGeminiSource(provider, t);
  const initialData = editIndex === null ? undefined : configs[editIndex];
  const invalidIndex = editIndex !== null && !initialData;
  const [saving, setSaving] = useState(false);
  const seed = useMemo(
    () => (loading ? undefined : geminiEditForm(initialData)),
    [loading, initialData]
  );
  const [previousSeed, setPreviousSeed] = useState(seed);
  const [form, setForm] = useState(() => seed ?? geminiEditForm());
  const [baseline, setBaseline] = useState(() => geminiBaseline(form));

  if (seed && seed !== previousSeed) {
    setPreviousSeed(seed);
    setForm(seed);
    setBaseline(geminiBaseline(seed));
  }
  const isDirty = useGeminiDirty(form, baseline);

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

  const canSave = canGuard && !disableControls;
  const handleSave = async () => {
    if (!canSave) return;
    try {
      const prepared = prepareGeminiSubmission(form, initialData);
      if ('issue' in prepared) {
        showNotification(t(prepared.issue), 'error');
        return;
      }
      setSaving(true);
      setError('');
      const nextList = await persistGeminiSubmission(
        provider,
        configs,
        editIndex,
        prepared.payload
      );
      const configSection = provider === 'interactions' ? 'interactions-api-key' : 'gemini-api-key';
      updateConfigValue(configSection, nextList);
      clearCache(configSection);
      showNotification(
        editIndex !== null
          ? t(`notification.${provider}_key_updated`)
          : t(`notification.${provider}_key_added`),
        'success'
      );
      allowNextNavigation();
      setBaseline(geminiBaseline(form));
      handleBack();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      setError(message);
      showNotification(`${t('notification.update_failed')}: ${message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const addDiscoveredModels = (selected: ModelInfo[]) => {
    if (!selected.length) return;
    const { entries, added } = mergeGeminiModels(form.modelEntries, selected);
    setForm((prev) => ({ ...prev, modelEntries: entries }));
    if (added)
      showNotification(t('ai_providers.gemini_models_fetch_added', { count: added }), 'success');
  };

  return {
    form,
    setForm,
    disabled: disableControls || saving,
    handleBack,
    handleSave,
    loading,
    saving,
    error,
    canSave,
    invalidIndex,
    addDiscoveredModels,
  };
}

interface AiProvidersGeminiEditPageProps {
  providerType?: 'gemini' | 'interactions';
}

export function AiProvidersGeminiEditPage({
  providerType = 'gemini',
}: AiProvidersGeminiEditPageProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ index?: string }>();

  const translationPrefix = providerType === 'interactions' ? 'interactions' : 'gemini';
  const [modelDiscoveryOpen, setModelDiscoveryOpen] = useState(false);
  const hasIndexParam = typeof params.index === 'string';
  const editIndex = useMemo(() => parseIndexParam(params.index), [params.index]);
  const invalidIndexParam = hasIndexParam && editIndex === null;
  const title =
    editIndex !== null
      ? t(`ai_providers.${translationPrefix}_edit_modal_title`)
      : t(`ai_providers.${translationPrefix}_add_modal_title`);

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromAiProviders) {
      navigate(-1);
      return;
    }
    navigate('/ai-providers', { replace: true });
  }, [location.state, navigate]);

  const draft = useGeminiDraft(translationPrefix, editIndex, invalidIndexParam, handleBack, t);
  const { form, setForm, disabled, error, invalidIndex } = draft;
  const fields = { form, setForm, disabled, t };
  const picker = useModelDiscovery(
    'gemini',
    form,
    modelDiscoveryOpen && !disabled && !invalidIndex && !invalidIndexParam
  );
  return (
    <ProviderEditScreen
      editor={draft}
      t={t}
      title={title}
      canSave={draft.canSave}
      discoveryOpen={modelDiscoveryOpen}
    >
      {error && <div className="error-box">{error}</div>}
      {invalidIndexParam || invalidIndex ? (
        <div className="hint">{t('common.invalid_provider_index')}</div>
      ) : (
        <>
          <Input
            label={t(`ai_providers.${translationPrefix}_add_modal_key_label`)}
            placeholder={t(`ai_providers.${translationPrefix}_add_modal_key_placeholder`)}
            value={form.apiKey}
            onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
            disabled={disabled}
          />

          <ProviderRequestFields {...fields} scope="credential">
            <Input
              label={t('ai_providers.gemini_base_url_label')}
              placeholder={t('ai_providers.gemini_base_url_placeholder')}
              value={form.baseUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
              disabled={disabled}
            />
            <Input
              label={t('ai_providers.gemini_add_modal_proxy_label')}
              placeholder={t('ai_providers.gemini_add_modal_proxy_placeholder')}
              value={form.proxyUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, proxyUrl: e.target.value }))}
              disabled={disabled}
            />
          </ProviderRequestFields>
          <ProviderModelFields
            {...fields}
            provider="gemini"
            onDiscover={() => setModelDiscoveryOpen(true)}
          />
          <ProviderExcludedModels {...fields} />
          <ModelDiscoveryDialog
            provider="gemini"
            open={modelDiscoveryOpen}
            onClose={() => setModelDiscoveryOpen(false)}
            onApply={draft.addDiscoveredModels}
            disabled={disabled}
            discovery={picker}
            t={t}
          />
        </>
      )}
    </ProviderEditScreen>
  );
}
