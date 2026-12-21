import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  IconDownload,
  IconEye,
  IconModelCluster,
  IconRefreshCw,
  IconSettings,
  IconTrash2,
} from '@/components/ui/icons';
import type { CardProvider } from './cardState';
import type { AuthFileCardProps } from './types';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type ActionProps = Pick<
  AuthFileCardProps,
  | 'file'
  | 'disableControls'
  | 'deleting'
  | 'restoring'
  | 'statusUpdating'
  | 'onShowModels'
  | 'onDownload'
  | 'onOpenPrefixProxyEditor'
  | 'onDelete'
  | 'onChatGptWebRelogin'
  | 'onRestore'
  | 'onToggleStatus'
>;

export function renderCardActions(
  {
    file,
    disableControls,
    deleting,
    restoring,
    statusUpdating,
    onShowModels,
    onDownload,
    onOpenPrefixProxyEditor,
    onDelete,
    onChatGptWebRelogin,
    onRestore,
    onToggleStatus,
  }: ActionProps,
  {
    isRuntimeOnly,
    isRetiredGeminiCli,
    isRetainedCodex,
    isChatGptWeb,
    showModelsButton,
  }: CardProvider,
  chatGptWebReloginBusy: boolean,
  t: TFunction
) {
  const restoreBusy = restoring?.[file.name] === true;
  return (
    <div className={styles.cardActions}>
      <div className={styles.cardActionsMain}>
        {showModelsButton && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onShowModels(file)}
            className={`${styles.primaryActionButton} ${styles.modelsActionButton}`}
            title={t('auth_files.models_button', { defaultValue: '模型' })}
            disabled={disableControls}
          >
            <>
              <span className={styles.modelsActionIconWrap}>
                <IconModelCluster className={styles.actionIcon} size={16} />
              </span>
              <span className={styles.actionButtonLabel}>
                {t('auth_files.models_button', { defaultValue: '模型' })}
              </span>
            </>
          </Button>
        )}
        {(!isRuntimeOnly || isRetiredGeminiCli) && (
          <div className={styles.cardUtilityActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onDownload(file.name)}
              className={styles.iconButton}
              title={t('auth_files.download_button')}
              disabled={disableControls}
            >
              <IconDownload className={styles.actionIcon} size={16} />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenPrefixProxyEditor(file)}
              className={styles.iconButton}
              title={
                isRetiredGeminiCli
                  ? t('auth_files.view_button')
                  : t('auth_files.prefix_proxy_button')
              }
              disabled={disableControls}
            >
              {isRetiredGeminiCli ? (
                <IconEye className={styles.actionIcon} size={16} />
              ) : (
                <IconSettings className={styles.actionIcon} size={16} />
              )}
            </Button>
            {isChatGptWeb && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onChatGptWebRelogin?.(file)}
                className={styles.iconButton}
                title={t('auth_files.chatgpt_web_relogin')}
                aria-label={t('auth_files.chatgpt_web_relogin')}
                disabled={disableControls || chatGptWebReloginBusy}
                loading={chatGptWebReloginBusy}
              >
                {!chatGptWebReloginBusy && (
                  <IconRefreshCw className={styles.actionIcon} size={16} />
                )}
              </Button>
            )}
            <Button
              variant="danger"
              size="sm"
              onClick={() => onDelete(file.name)}
              className={styles.iconButton}
              title={t('auth_files.delete_button')}
              disabled={disableControls || deleting === file.name}
            >
              {deleting === file.name ? (
                <LoadingSpinner size={14} />
              ) : (
                <IconTrash2 className={styles.actionIcon} size={16} />
              )}
            </Button>
          </div>
        )}
      </div>
      {!isRuntimeOnly && !isRetiredGeminiCli && isRetainedCodex ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onRestore?.(file)}
          loading={restoreBusy}
          disabled={disableControls || restoreBusy}
          className={styles.restoreCodexButton}
        >
          <IconRefreshCw className={styles.actionIcon} size={16} />
          {t('auth_files.retained_codex_restore')}
        </Button>
      ) : onToggleStatus && !isRuntimeOnly && !isRetiredGeminiCli ? (
        <div className={styles.statusToggle}>
          <span className={styles.statusToggleLabel}>{t('auth_files.status_toggle_label')}</span>
          <ToggleSwitch
            ariaLabel={t('auth_files.status_toggle_label')}
            checked={!file.disabled}
            disabled={disableControls || statusUpdating[file.name] === true}
            onChange={(value) => onToggleStatus(file, value)}
          />
        </div>
      ) : null}
    </div>
  );
}
