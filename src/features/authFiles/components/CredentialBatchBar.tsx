import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import type { AuthFileItem } from '@/types';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import type { useCodexAgentIdentityConversion } from '../hooks/useCodexAgentIdentityConversion';
import type { useChatGptWebAccountInfoRefresh } from '../hooks/useChatGptWebAccountInfoRefresh';
import { CredentialRecovery } from './CredentialRecovery';
import { CredentialAction, CredentialMenu } from './CredentialMenu';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type Props = {
  data: UseAuthFilesDataResult;
  disabled: boolean;
  selectable: AuthFileItem[];
  hasFiltered: boolean;
  selecting: boolean;
  onSelectFiltered: () => void;
  onDeselect: () => void;
  names: string[];
  downloadable: boolean;
  settingsSaving: boolean;
  openSettings: (names: string[]) => void;
  accountCount: number;
  account: ReturnType<typeof useChatGptWebAccountInfoRefresh>;
  identity: ReturnType<typeof useCodexAgentIdentityConversion>;
  targets: { toAgentIdentity: string[]; toOauth: string[] };
  recovery: boolean;
  reload: () => Promise<void>;
};

export function CredentialBatchBar({
  data,
  disabled,
  selectable,
  hasFiltered,
  selecting,
  onSelectFiltered,
  onDeselect,
  names,
  downloadable,
  settingsSaving,
  openSettings,
  accountCount,
  account,
  identity,
  targets,
  recovery,
  reload,
}: Props) {
  const { t } = useTranslation();
  const bar = useRef<HTMLDivElement>(null);
  const statusBusy = data.batchStatusUpdating || names.some((name) => data.statusUpdating[name]);
  useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    const root = document.documentElement.style;
    const measure = () =>
      root.setProperty(
        '--auth-files-action-bar-height',
        node.getBoundingClientRect().height + 'px'
      );
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      root.removeProperty('--auth-files-action-bar-height');
    };
  }, []);

  return createPortal(
    <div
      className={styles.batchActionContainer}
      ref={bar}
      role="group"
      aria-label={t('credential_desk.batch')}
    >
      <div className={styles.batchActionBar}>
        <div className={styles.batchActionLeft}>
          <CredentialMenu
            label={t('auth_files.batch_selected', { count: names.length })}
            busy={selecting}
          >
            <CredentialAction
              onClick={() => data.selectAllVisible(selectable)}
              disabled={!selectable.length}
            >
              {t('auth_files.batch_select_page')}
            </CredentialAction>
            <CredentialAction
              onClick={onSelectFiltered}
              disabled={!hasFiltered}
              loading={selecting}
            >
              {t('auth_files.batch_select_filtered')}
            </CredentialAction>
            <CredentialAction
              onClick={() => data.invertVisibleSelection(selectable)}
              disabled={!selectable.length}
            >
              {t('auth_files.batch_invert_page')}
            </CredentialAction>
          </CredentialMenu>
          <Button variant="ghost" size="sm" onClick={onDeselect}>
            {t('auth_files.batch_deselect')}
          </Button>
        </div>
        <div className={styles.batchActionRight}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openSettings(names)}
            disabled={disabled || settingsSaving}
          >
            {t('auth_files.batch_settings_button')}
          </Button>
          <Button
            size="sm"
            disabled={disabled || statusBusy}
            onClick={() => void data.batchSetStatus(names, true)}
          >
            {t('auth_files.batch_enable')}
          </Button>
          <CredentialMenu
            label={t('credential_desk.batch')}
            busy={
              data.archiveDownloadingSelected ||
              account.manualRefreshing ||
              data.clearingSelectedCooldowns ||
              data.batchStatusUpdating
            }
          >
            <CredentialAction
              disabled={disabled || !downloadable}
              onClick={() => void data.batchDownload(names)}
            >
              {t('auth_files.batch_download')}
            </CredentialAction>
            <CredentialAction
              disabled={disabled || !downloadable}
              loading={data.archiveDownloadingSelected}
              onClick={() => void data.batchArchiveDownload(names)}
            >
              {t('auth_files.archive_download_selected')}
            </CredentialAction>
            {accountCount > 0 && (
              <CredentialAction
                disabled={disabled || account.unsupported}
                loading={account.manualRefreshing}
                onClick={() => void account.refreshSelected()}
              >
                {account.unsupported
                  ? t('auth_files.chatgpt_web_account_refresh_unsupported')
                  : t('auth_files.chatgpt_web_account_refresh_selected', { count: accountCount })}
              </CredentialAction>
            )}
            {targets.toAgentIdentity.length > 0 && (
              <CredentialAction
                disabled={disabled || identity.state.open}
                onClick={() => identity.openNames(targets.toAgentIdentity, 'agentIdentity')}
              >
                {t('auth_files.codex_identity_batch_to_agent', {
                  count: targets.toAgentIdentity.length,
                })}
              </CredentialAction>
            )}
            {targets.toOauth.length > 0 && (
              <CredentialAction
                disabled={disabled || identity.state.open}
                onClick={() => identity.openNames(targets.toOauth, 'oauth')}
              >
                {t('auth_files.codex_identity_batch_to_oauth', { count: targets.toOauth.length })}
              </CredentialAction>
            )}
            {recovery && (
              <CredentialRecovery
                menuItem
                names={names}
                disabled={disabled || data.loading}
                reload={reload}
              />
            )}
            <hr role="separator" />
            <CredentialAction
              disabled={disabled}
              loading={data.clearingSelectedCooldowns}
              onClick={() => data.clearSelectedCooldowns(names)}
            >
              {t('auth_files.clear_cooldowns_selected_button')}
            </CredentialAction>
            <CredentialAction
              disabled={disabled || statusBusy}
              onClick={() => void data.batchSetStatus(names, false)}
            >
              {t('auth_files.batch_disable')}
            </CredentialAction>
            <CredentialAction
              variant="danger"
              disabled={disabled || statusBusy}
              onClick={() => data.batchDelete(names)}
            >
              {t('common.delete')}
            </CredentialAction>
          </CredentialMenu>
        </div>
      </div>
    </div>,
    document.body
  );
}
