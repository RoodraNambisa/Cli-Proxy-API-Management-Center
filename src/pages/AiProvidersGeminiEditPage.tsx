import {
  targetChanged,
  useEditorRoute,
  type EditorRoute,
} from '@/features/providers/useEditorSession';
import { useKeyEditor } from '@/features/providers/useKeyEditor';
import { useCallback, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useNotificationStore } from '@/stores';
import type { ModelInfo } from '@/utils/models';
import { ModelDiscoveryDialog } from '@/features/providers/ModelDiscoveryFields';
import { useModelDiscovery } from '@/features/providers/useModelDiscovery';
import {
  geminiBaseline,
  geminiEditForm,
  mergeGeminiModels,
  prepareGeminiSubmission,
  useGeminiDirty,
} from '@/features/providerEditors/gemini/geminiEditForm';
import { type GeminiProvider } from '@/features/providers/geminiSubmission';
import {
  ProviderEditScreen,
  ProviderRequestFields,
  ProviderModelFields,
  ProviderExcludedModels,
} from '@/features/providerEditors/shared/ProviderEditFields';

type LocationState = { fromAiProviders?: boolean } | null;
function useGeminiDraft(
  provider: GeminiProvider,
  route: EditorRoute,
  handleBack: () => void,
  t: TFunction
) {
  const showNotification = useNotificationStore((state) => state.showNotification);
  const { index: editIndex, invalid: invalidIndexParam } = route;
  const { initialData, disableControls, invalidIndex, loading, save, saving, error } = useKeyEditor(
    provider,
    route
  );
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
      isDirty &&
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

  const canSave = canGuard && !disableControls;
  const handleSave = async () => {
    if (!canSave) return;
    const prepared = prepareGeminiSubmission(form, initialData);
    if ('issue' in prepared) {
      showNotification(t(prepared.issue), 'error');
      return;
    }
    if (!(await save(prepared.payload))) return;
    showNotification(
      editIndex !== null
        ? t(`notification.${provider}_key_updated`)
        : t(`notification.${provider}_key_added`),
      'success'
    );
    allowNextNavigation();
    setBaseline(geminiBaseline(form));
    handleBack();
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
  const route = useEditorRoute(providerType);
  return <GeminiEditor key={route.key} route={route} providerType={providerType} />;
}
function GeminiEditor({
  route,
  providerType,
}: {
  route: EditorRoute;
  providerType: GeminiProvider;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { index: editIndex, invalid: invalidIndexParam } = route;

  const translationPrefix = providerType;
  const [modelDiscoveryOpen, setModelDiscoveryOpen] = useState(false);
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

  const draft = useGeminiDraft(translationPrefix, route, handleBack, t);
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
