import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import type { CredentialQuotaSource } from '@/domain/traffic/types';
import { ProviderCredentialCard } from '@/features/authFiles/components/ProviderCredentialCard';
import { normalizeAuthIndex } from '@/utils/usage';
import type { ResolvedTheme } from '../constants';
import { AuthFileCard } from '../components/AuthFileCard';
import type { CodexRenewalActions } from '../card/types';
import {
  canToggleCredential,
  isBatchSelectableAuthFile,
  type UseAuthFilesDataResult,
} from '../hooks/useAuthFilesData';
import type { CredentialDesk } from '../hooks/useCredentialDesk';
import type { EditorActions } from './useCredentialEditors';
import type { DeskAccountRefresh, DeskBatch } from './useDeskBatch';
import type { VisibleMetrics } from './useDeskRefresh';
import type { DeskSession } from './useDeskSession';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type RowData = Pick<
  UseAuthFilesDataResult,
  | 'selectedFiles'
  | 'filesLoadedAtMs'
  | 'loading'
  | 'error'
  | 'statusUpdating'
  | 'batchStatusUpdating'
  | 'deleting'
  | 'restoring'
  | 'xaiFieldsUpdating'
  | 'chatGptWebReloginUpdating'
  | 'handleStatusToggle'
  | 'handleDownload'
  | 'handleDelete'
  | 'handleXaiFieldToggle'
  | 'handleChatGptWebRelogin'
  | 'handleRestore'
>;

type RowOptions = {
  session: Pick<DeskSession, 'disableControls' | 'isCurrentLayer'>;
  desk: Pick<CredentialDesk, 'apiSupported' | 'fillOrderSupported'>;
  data: RowData;
  queryPending: boolean;
  editors: EditorActions;
  batch: Pick<DeskBatch, 'identityVisible' | 'identity' | 'converting'>;
  renewal: {
    reauthorizing: boolean;
    getCodexRenewalActions: (file: AuthFileItem) => CodexRenewalActions;
  };
};

export function credentialRowActions({
  session: { disableControls, isCurrentLayer },
  desk: { apiSupported, fillOrderSupported },
  data,
  queryPending,
  editors,
  batch,
  renewal,
}: RowOptions) {
  const apiActionsDisabled = (file: AuthFileItem) =>
    disableControls || Boolean(data.statusUpdating[file.name]);
  const statusBlocked =
    !isCurrentLayer ||
    data.loading ||
    queryPending ||
    !!data.error ||
    data.batchStatusUpdating ||
    batch.converting ||
    renewal.reauthorizing;

  const getStatusAction = (file: AuthFileItem) => {
    if (!canToggleCredential(file) || (file.config_ref && !apiSupported)) return;
    return {
      pending: data.statusUpdating[file.name] === true,
      disabled:
        !!file.config_ref?.parent_disabled ||
        apiActionsDisabled(file) ||
        statusBlocked ||
        data.deleting === file.name ||
        !!data.restoring[file.name],
      setEnabled: (enabled: boolean) => void data.handleStatusToggle(file, enabled),
    };
  };

  const getEditAction = (file: AuthFileItem) => {
    if (!isBatchSelectableAuthFile(file) || file.capabilities?.edit === false) return;
    if (file.config_ref) {
      const { id } = file.config_ref;
      if (!apiSupported || !id?.trim()) return;
      return { disabled: apiActionsDisabled(file), open: () => editors.openApiEditor(id) };
    }
    if (file.entry_kind === 'api') return;
    return { disabled: disableControls, open: () => void editors.openPrefixProxyEditor(file) };
  };

  const onReorder = fillOrderSupported ? editors.onReorder : undefined;

  function renderCard(
    file: AuthFileItem,
    quota: CredentialQuotaSource,
    metrics: VisibleMetrics,
    { account, refreshingNames }: DeskAccountRefresh,
    theme: ResolvedTheme,
    t: TFunction
  ) {
    if (file.entry_kind === 'api' && !file.config_ref) {
      return <div className={styles.fileCard}>{t('common.quota_update_required')}</div>;
    }
    const { traffic, usageSummaryCache, usageLoading } = metrics;
    const index = normalizeAuthIndex(file.auth_index ?? file.authIndex) ?? '';
    const shared = {
      file,
      selected: data.selectedFiles.has(file.name),
      compact: false,
      quotaSource: quota,
      traffic: traffic.items[index],
      trafficStale: traffic.stale,
      trafficVisible: traffic.visible,
      trafficUnsupported: traffic.unsupported,
      resolvedTheme: theme,
      usageLoading,
      onDelete: data.handleDelete,
      onReorder,
    };
    if (file.config_ref) {
      return (
        <ProviderCredentialCard
          key={file.name}
          {...shared}
          readOnly={!apiSupported || !isBatchSelectableAuthFile(file)}
          disabled={apiActionsDisabled(file)}
          usageSummary={usageSummaryCache.get(index)}
          onEdit={editors.openApiEditor}
        />
      );
    }
    return (
      <AuthFileCard
        key={file.name}
        {...shared}
        cooldownAsOfMs={data.filesLoadedAtMs}
        disableControls={disableControls}
        deleting={data.deleting}
        statusUpdating={data.statusUpdating}
        xaiFieldsUpdating={data.xaiFieldsUpdating}
        chatGptWebReloginUpdating={data.chatGptWebReloginUpdating}
        chatGptWebAccountInfoRefreshing={refreshingNames.has(file.name)}
        chatGptWebAccountInfoRefreshBusy={account.manualRefreshing}
        chatGptWebAccountInfoRefreshUnsupported={account.unsupported}
        restoring={data.restoring}
        codexRenewalActions={renewal.getCodexRenewalActions(file)}
        codexIdentityConversionVisible={batch.identityVisible}
        codexIdentityConverting={batch.converting}
        quotaFilterType={null}
        keyStats={metrics.keyStats}
        statusBarCache={metrics.statusBarCache}
        usageSummaryCache={usageSummaryCache}
        onShowModels={editors.showModels}
        onTargetCredential={editors.onTargetCredential}
        onDownload={data.handleDownload}
        onOpenPrefixProxyEditor={editors.openPrefixProxyEditor}
        onToggleXaiField={data.handleXaiFieldToggle}
        onChatGptWebRelogin={data.handleChatGptWebRelogin}
        onChatGptWebAccountInfoRefresh={(target) =>
          void account.refreshNames([target.name], [target])
        }
        onRestore={data.handleRestore}
        onConvertCodexAuthMode={
          batch.identityVisible
            ? (target, targetMode) => batch.identity.openNames([target.name], targetMode)
            : undefined
        }
      />
    );
  }

  return {
    getStatusAction,
    getEditAction,
    getCodexRenewalActions: renewal.getCodexRenewalActions,
    onReorder: disableControls ? undefined : onReorder,
    renderCard,
  };
}
