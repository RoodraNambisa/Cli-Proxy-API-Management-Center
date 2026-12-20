import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useEditorEscape } from '@/features/providers/useEditorSession';
import { useOAuthMappings } from '@/features/oauth/useOAuthMappings';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { AutocompleteInput } from '@/components/ui/AutocompleteInput';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconInfo } from '@/components/ui/icons';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { useOAuthModelDefinitions } from '@/features/oauth/useOAuthModelDefinitions';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import { useAuthStore, useNotificationStore } from '@/stores';
import { authFilesApi } from '@/services/api';
import { isRetiredNativeProvider } from '@/utils/providers';
import { useAdditionalOAuthProviders } from '@/features/oauth/useAdditionalOAuthProviders';
import styles from './AuthFilesOAuthExcludedEditPage.module.scss';

type LocationState = { fromAuthFiles?: boolean } | null;

const OAUTH_PROVIDER_EXCLUDES = new Set(['all', 'unknown', 'empty']);

const normalizeProviderKey = (value: string) => value.trim().toLowerCase();

export function AuthFilesOAuthExcludedEditPage() {
  const key = useAuthStore(managementConnectionKey);
  return <BoundEditor key={key} />;
}

function BoundEditor() {
  const {
    swipeRef,
    title,
    handleBack,
    t,
    handleSave,
    saving,
    canSave,
    initialLoading,
    loadFailed,
    retry,
    excludedUnsupported,
    provider,
    updateProvider,
    providerOptions,
    disableControls,
    getTypeLabel,
    resolvedProviderKey,
    modelsLoading,
    modelsError,
    modelsList,
    selectedModels,
    toggleModel,
  } = useOAuthExclusionsEditor();

  return (
    <SecondaryScreenShell
      ref={swipeRef}
      title={title}
      onBack={handleBack}
      backLabel={t('common.back')}
      backAriaLabel={t('common.back')}
      contentClassName={styles.pageContent}
      rightAction={
        <Button size="sm" onClick={handleSave} loading={saving} disabled={!canSave}>
          {t('oauth_excluded.save')}
        </Button>
      }
      isLoading={initialLoading}
      loadingLabel={t('common.loading')}
    >
      {loadFailed ? (
        <Card>
          <div role="alert">{t('oauth_excluded.load_failed')}</div>
          <Button onClick={retry} size="sm" variant="secondary">
            {t('common.refresh')}
          </Button>
        </Card>
      ) : excludedUnsupported ? (
        <Card>
          <EmptyState
            title={t('oauth_excluded.upgrade_required_title')}
            description={t('oauth_excluded.upgrade_required_desc')}
          />
        </Card>
      ) : (
        <>
          <Card className={styles.settingsCard}>
            <div className={styles.settingsHeader}>
              <div className={styles.settingsHeaderTitle}>
                <IconInfo size={16} />
                <span>{t('oauth_excluded.title')}</span>
              </div>
              <div className={styles.settingsHeaderHint}>{t('oauth_excluded.description')}</div>
            </div>

            <div className={styles.settingsSection}>
              <div className={styles.settingsRow}>
                <div className={styles.settingsInfo}>
                  <div className={styles.settingsLabel}>{t('oauth_excluded.provider_label')}</div>
                  <div className={styles.settingsDesc}>{t('oauth_excluded.provider_hint')}</div>
                </div>
                <div className={styles.settingsControl}>
                  <AutocompleteInput
                    id="oauth-excluded-provider"
                    placeholder={t('oauth_excluded.provider_placeholder')}
                    value={provider}
                    onChange={updateProvider}
                    options={providerOptions}
                    disabled={disableControls || saving}
                    wrapperStyle={{ marginBottom: 0 }}
                  />
                </div>
              </div>

              {providerOptions.length > 0 && (
                <div className={styles.tagList}>
                  {providerOptions.map((option) => {
                    const isActive = normalizeProviderKey(provider) === option.toLowerCase();
                    return (
                      <button
                        key={option}
                        type="button"
                        className={`${styles.tag} ${isActive ? styles.tagActive : ''}`}
                        onClick={() => updateProvider(option)}
                        disabled={disableControls || saving}
                      >
                        {getTypeLabel(option)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

          <Card className={styles.settingsCard}>
            <div className={styles.settingsHeader}>
              <div className={styles.settingsHeaderTitle}>{t('oauth_excluded.models_label')}</div>
              {resolvedProviderKey && (
                <div className={styles.modelsHint}>
                  {modelsLoading ? (
                    <>
                      <LoadingSpinner size={14} />
                      <span>{t('oauth_excluded.models_loading')}</span>
                    </>
                  ) : modelsError === 'unsupported' ? (
                    <span>{t('oauth_excluded.models_unsupported')}</span>
                  ) : modelsList.length > 0 ? (
                    <span>{t('oauth_excluded.models_loaded', { count: modelsList.length })}</span>
                  ) : (
                    <span>{t('oauth_excluded.no_models_available')}</span>
                  )}
                </div>
              )}
            </div>

            {modelsLoading ? (
              <div className={styles.loadingModels}>
                <LoadingSpinner size={16} />
                <span>{t('common.loading')}</span>
              </div>
            ) : modelsList.length > 0 ? (
              <div className={styles.modelList}>
                {modelsList.map((model) => {
                  const checked = selectedModels.has(model.id);
                  return (
                    <SelectionCheckbox
                      key={model.id}
                      checked={checked}
                      disabled={disableControls || saving}
                      onChange={(value) => toggleModel(model.id, value)}
                      className={styles.modelItem}
                      labelClassName={styles.modelText}
                      label={
                        <>
                          <span className={styles.modelId}>{model.id}</span>
                          {model.display_name && model.display_name !== model.id && (
                            <span className={styles.modelDisplayName}>{model.display_name}</span>
                          )}
                        </>
                      }
                    />
                  );
                })}
              </div>
            ) : resolvedProviderKey ? (
              <div className={styles.emptyModels}>
                {modelsError === 'unsupported'
                  ? t('oauth_excluded.models_unsupported')
                  : t('oauth_excluded.no_models_available')}
              </div>
            ) : (
              <div className={styles.emptyModels}>{t('oauth_excluded.provider_required')}</div>
            )}
          </Card>
        </>
      )}
    </SecondaryScreenShell>
  );
}

function useOAuthExclusionsEditor() {
  const { t } = useTranslation();
  const { oauth } = useChannelProviders();
  const navigate = useNavigate();
  const location = useLocation();
  const { showNotification } = useNotificationStore();
  const {
    values: excluded,
    initialLoading,
    loadFailed,
    retry,
    disableControls,
    unsupported: excludedUnsupported,
    saving,
    canSave,
    commit,
  } = useOAuthMappings(authFilesApi.getOauthExcludedModels);

  const [searchParams, setSearchParams] = useSearchParams();
  const provider = searchParams.get('provider') ?? '';

  const extraNames = useAdditionalOAuthProviders();
  const providerOptions = useMemo(() => {
    const presets = oauth.map((channel) => channel.value);
    const extraProviders = new Set<string>();
    Object.keys(excluded).forEach((value) => extraProviders.add(value));
    extraNames.forEach((name) => extraProviders.add(name));

    const normalizedExtras = Array.from(extraProviders)
      .map((value) => value.trim())
      .filter(
        (value) =>
          value &&
          !OAUTH_PROVIDER_EXCLUDES.has(value.toLowerCase()) &&
          !isRetiredNativeProvider(value)
      );

    const baseSet = new Set(presets.map((value) => value.toLowerCase()));
    const extraList = normalizedExtras
      .filter((value) => !baseSet.has(value.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));

    return [...presets, ...extraList];
  }, [excluded, extraNames, oauth]);

  const getTypeLabel = useCallback(
    (type: string): string => {
      const key = `auth_files.filter_${type}`;
      const translated = t(key);
      if (translated !== key) return translated;
      const preset = oauth.find((option) => option.value === normalizeProviderKey(type));
      if (preset) return preset.label;
      return type.charAt(0).toUpperCase() + type.slice(1);
    },
    [t, oauth]
  );

  const resolvedProviderKey = useMemo(() => normalizeProviderKey(provider), [provider]);
  const { modelsList, modelsError, modelsLoading } = useOAuthModelDefinitions(
    resolvedProviderKey,
    excludedUnsupported || loadFailed || initialLoading || disableControls,
    t,
    showNotification
  );
  const seed = useMemo(
    () => new Set(excluded[resolvedProviderKey] ?? []),
    [excluded, resolvedProviderKey]
  );
  const [selection, setSelection] = useState({ seed, models: seed });
  const selectedModels = selection.seed === seed ? selection.models : seed;
  const isEditing = useMemo(() => {
    if (!resolvedProviderKey) return false;
    return Object.prototype.hasOwnProperty.call(excluded, resolvedProviderKey);
  }, [excluded, resolvedProviderKey]);

  const title = useMemo(() => {
    if (isEditing) {
      return t('oauth_excluded.edit_title', { provider: provider.trim() || resolvedProviderKey });
    }
    return t('oauth_excluded.add_title');
  }, [isEditing, provider, resolvedProviderKey, t]);

  const handleBack = useCallback(() => {
    const state = location.state as LocationState;
    if (state?.fromAuthFiles) {
      navigate(-1);
      return;
    }
    navigate('/auth-files', { replace: true });
  }, [location.state, navigate]);

  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });

  useEditorEscape(handleBack, saving);

  const updateProvider = useCallback(
    (value: string) => {
      const next = new URLSearchParams(searchParams);
      const trimmed = value.trim();
      if (trimmed) {
        next.set('provider', trimmed);
      } else {
        next.delete('provider');
      }
      setSearchParams(next, { replace: true, state: location.state });
    },
    [searchParams, setSearchParams, location.state]
  );

  const toggleModel = useCallback(
    (modelId: string, checked: boolean) => {
      setSelection((prev) => {
        const next = new Set(prev.seed === seed ? prev.models : seed);
        if (checked) {
          next.add(modelId);
        } else {
          next.delete(modelId);
        }
        return { seed, models: next };
      });
    },
    [seed]
  );

  const handleSave = useCallback(async () => {
    const normalizedProvider = normalizeProviderKey(provider);
    if (!normalizedProvider) {
      showNotification(t('oauth_excluded.provider_required'), 'error');
      return;
    }

    const models = [...selectedModels];
    try {
      if (
        !(await commit(normalizedProvider, () =>
          models.length
            ? authFilesApi.saveOauthExcludedModels(normalizedProvider, models)
            : authFilesApi.deleteOauthExcludedEntry(normalizedProvider)
        ))
      )
        return;
      showNotification(t('oauth_excluded.save_success'), 'success');
      handleBack();
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : '';
      showNotification(`${t('oauth_excluded.save_failed')}: ${errorMessage}`, 'error');
    }
  }, [commit, handleBack, provider, selectedModels, showNotification, t]);
  return {
    swipeRef,
    title,
    handleBack,
    t,
    handleSave,
    saving,
    canSave,
    initialLoading,
    loadFailed,
    retry,
    excludedUnsupported,
    provider,
    updateProvider,
    providerOptions,
    disableControls,
    getTypeLabel,
    resolvedProviderKey,
    modelsLoading,
    modelsError,
    modelsList,
    selectedModels,
    toggleModel,
  };
}
