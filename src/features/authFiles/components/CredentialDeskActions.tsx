import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconPlus, IconRefreshCw, IconUpload } from '@/components/ui/icons';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import { CredentialAction, CredentialMenu } from './CredentialMenu';
import { SessionBindings } from './SessionBindings';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type Props = {
  data: UseAuthFilesDataResult;
  disabled: boolean;
  sessionBindings: boolean;
  selectedIndex?: string;
  onAddApi?: () => void;
  onConvertTokens?: () => void;
  converting: boolean;
  planActive: boolean;
  usageBusy: boolean;
  resetBusy: boolean;
  hasCodex: boolean;
  refresh: () => void;
  refreshUsage: () => void;
  refreshCredits: () => void;
  deleteLabel: string;
  deleteBusy: boolean;
  onDeleteAll: () => void;
};

export function CredentialDeskActions({
  data,
  disabled,
  sessionBindings,
  selectedIndex,
  onAddApi,
  onConvertTokens,
  converting,
  planActive,
  usageBusy,
  resetBusy,
  hasCodex,
  refresh,
  refreshUsage,
  refreshCredits,
  deleteLabel,
  deleteBusy,
  onDeleteAll,
}: Props) {
  const { t } = useTranslation();
  const { fileInputRef, handleFileChange } = data;
  return (
    <div className={styles.headerActions}>
      <CredentialMenu
        label={t('common.refresh')}
        icon={<IconRefreshCw size={14} aria-hidden="true" />}
        busy={data.loading || usageBusy || resetBusy || data.codexPlanRefreshStarting}
      >
        <CredentialAction onClick={refresh} disabled={data.loading}>
          {t('credential_desk.refresh')}
        </CredentialAction>
        <CredentialAction onClick={refreshUsage} disabled={disabled} loading={usageBusy}>
          {t('auth_files.refresh_page_usage_stats')}
        </CredentialAction>
        <CredentialAction
          onClick={refreshCredits}
          disabled={disabled || !hasCodex}
          loading={resetBusy}
        >
          {t('auth_files.refresh_page_reset_credits')}
        </CredentialAction>
        <CredentialAction
          onClick={() => void data.startCodexPlanTypeRefresh()}
          disabled={disabled || data.codexPlanRefreshLoading || planActive}
          loading={data.codexPlanRefreshStarting}
        >
          {t('auth_files.codex_plan_refresh_button')}
        </CredentialAction>
      </CredentialMenu>
      <CredentialMenu
        label={t('auth_files.more_actions')}
        busy={data.archiveDownloadingAll || data.clearingAllCooldowns || data.deletingAll}
      >
        {onConvertTokens && (
          <CredentialAction onClick={onConvertTokens} disabled={disabled || converting}>
            {t('auth_files.codex_identity_token_button')}
          </CredentialAction>
        )}
        <CredentialAction
          onClick={() => void data.downloadAllArchive()}
          disabled={disabled}
          loading={data.archiveDownloadingAll}
        >
          {t('auth_files.archive_download_all')}
        </CredentialAction>
        {sessionBindings && <SessionBindings menuItem disabled={disabled} index={selectedIndex} />}
        <hr role="separator" />
        <CredentialAction
          onClick={data.clearAllCooldowns}
          disabled={disabled || data.loading}
          loading={data.clearingAllCooldowns}
        >
          {t('auth_files.clear_cooldowns_all_button')}
        </CredentialAction>
        <CredentialAction
          onClick={onDeleteAll}
          variant="danger"
          disabled={disabled || data.loading || deleteBusy}
          loading={data.deletingAll}
        >
          {deleteLabel}
        </CredentialAction>
      </CredentialMenu>
      {onAddApi && (
        <Button size="sm" variant="secondary" onClick={onAddApi} disabled={disabled}>
          <IconPlus size={15} aria-hidden="true" />
          {t('api_credentials.add')}
        </Button>
      )}
      <Button
        size="sm"
        onClick={data.handleUploadClick}
        disabled={disabled}
        loading={data.uploading}
      >
        <IconUpload size={15} aria-hidden="true" />
        {t('auth_files.upload_button')}
      </Button>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={handleFileChange}
      />
    </div>
  );
}
