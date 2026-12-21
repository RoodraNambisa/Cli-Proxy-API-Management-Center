import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useEditorEscape } from './useEditorSession';
import type { DiscoveryInput } from './modelDiscovery';
import type { ModelInfo } from '@/utils/models';
import { useModelDiscovery } from './useModelDiscovery';
import { ModelDiscoveryFields } from './ModelDiscoveryFields';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { useEdgeSwipeBack } from '@/hooks/useEdgeSwipeBack';
import layoutStyles from '@/styles/views/AiProvidersEditLayout.module.scss';

type PageProps = {
  provider: 'openai' | 'claude';
  input: DiscoveryInput;
  disableControls: boolean;
  invalidIndexParam: boolean;
  invalidIndex: boolean;
  loadFailure?: string;
  retryLoad?: () => void;
  loading: boolean;
  saving: boolean;
  mergeDiscoveredModels: (models: ModelInfo[]) => void;
};
export function ModelDiscoveryPage({
  provider,
  input,
  disableControls,
  invalidIndexParam,
  invalidIndex,
  loadFailure,
  retryLoad,
  loading: initialLoading,
  saving,
  mergeDiscoveredModels,
}: PageProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const invalid = invalidIndexParam || invalidIndex || !!loadFailure;
  const disabled = disableControls || invalid || initialLoading;
  const discovery = useModelDiscovery(provider, input, !disabled);
  const { models, selected, fetching } = discovery;
  const handleBack = useCallback(() => {
    navigate(-1);
  }, [navigate]);

  const swipeRef = useEdgeSwipeBack({ onBack: handleBack });

  useEditorEscape(handleBack);

  const handleApply = () => {
    const selectedModels = models.filter((model) => selected.has(model.name));
    if (selectedModels.length) {
      mergeDiscoveredModels(selectedModels);
    }
    handleBack();
  };

  const canApply = !disabled && !saving && !fetching && selected.size > 0;

  return (
    <SecondaryScreenShell
      ref={swipeRef}
      contentClassName={layoutStyles.content}
      title={t(`ai_providers.${provider}_models_fetch_title`)}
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
            onClick={handleApply}
            disabled={!canApply}
            className={layoutStyles.floatingSaveButton}
          >
            {t(`ai_providers.${provider}_models_fetch_apply`)}
          </Button>
        </div>
      }
      isLoading={initialLoading}
      loadingLabel={t('common.loading')}
    >
      <Card>
        {invalid ? (
          <div role="alert" className="error-box">
            {t(loadFailure || 'common.invalid_provider_index')}
            {loadFailure && retryLoad && (
              <Button variant="secondary" size="sm" onClick={retryLoad}>
                {t('provider_draft.retry')}
              </Button>
            )}
          </div>
        ) : (
          <ModelDiscoveryFields
            discovery={discovery}
            t={t}
            disabled={disabled || saving}
            provider={provider}
          />
        )}
      </Card>
    </SecondaryScreenShell>
  );
}
