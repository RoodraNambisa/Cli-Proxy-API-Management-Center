import { useCallback } from 'react';
import type { TFunction } from 'i18next';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/Card';
import { OAuthExcludedCard } from '../components/OAuthExcludedCard';
import { OAuthModelAliasCard } from '../components/OAuthModelAliasCard';
import type { UseAuthFilesOauthOptions, UseAuthFilesOauthResult } from '../hooks/useAuthFilesOauth';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type ViewMode = UseAuthFilesOauthOptions['viewMode'];
type Props = {
  t: TFunction;
  oauth: UseAuthFilesOauthResult;
  filter: string;
  apiSource: boolean;
  disableControls: boolean;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
};

export function OAuthRules({
  oauth: {
    excluded,
    excludedError,
    modelAlias,
    modelAliasError,
    allProviderModels,
    deleteExcluded,
    deleteModelAlias,
    handleMappingUpdate,
    handleDeleteLink,
    handleToggleFork,
    handleRenameAlias,
    handleDeleteAlias,
  },
  filter,
  apiSource,
  disableControls,
  viewMode,
  onViewModeChange,
  t,
}: Props) {
  const navigate = useNavigate();
  const openEditor = useCallback(
    (path: 'oauth-excluded' | 'oauth-model-alias', provider?: string) => {
      const value = (provider || (filter !== 'all' ? filter : '')).trim();
      const params = value ? '?' + new URLSearchParams({ provider: value }).toString() : '';
      navigate(`/auth-files/${path}${params}`, { state: { fromAuthFiles: true } });
    },
    [filter, navigate]
  );
  const openExcludedEditor = useCallback(
    (provider?: string) => openEditor('oauth-excluded', provider),
    [openEditor]
  );
  const openModelAliasEditor = useCallback(
    (provider?: string) => openEditor('oauth-model-alias', provider),
    [openEditor]
  );

  const oauthCards = (
    <>
      <OAuthExcludedCard
        disableControls={disableControls}
        excludedError={excludedError}
        excluded={excluded}
        onAdd={() => openExcludedEditor()}
        onEdit={openExcludedEditor}
        onDelete={deleteExcluded}
      />

      <OAuthModelAliasCard
        disableControls={disableControls}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        onAdd={() => openModelAliasEditor()}
        onEditProvider={openModelAliasEditor}
        onDeleteProvider={deleteModelAlias}
        modelAliasError={modelAliasError}
        modelAlias={modelAlias}
        allProviderModels={allProviderModels}
        onUpdate={handleMappingUpdate}
        onDeleteLink={handleDeleteLink}
        onToggleFork={handleToggleFork}
        onRenameAlias={handleRenameAlias}
        onDeleteAlias={handleDeleteAlias}
      />
    </>
  );

  if (!apiSource) return oauthCards;
  return (
    <Card
      className={styles.apiOAuth}
      title={t('credential_actions.oauth_rules')}
      collapsible
      defaultOpen={false}
    >
      {oauthCards}
    </Card>
  );
}
