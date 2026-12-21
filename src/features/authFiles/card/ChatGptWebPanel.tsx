import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import { Button } from '@/components/ui/Button';
import { IconInfo, IconRefreshCw } from '@/components/ui/icons';
import { formatDateTime } from '@/utils/format';
import { parseTimestampMs } from '@/utils/timestamp';
import { shortCredentialId } from '@/domain/credentials/labels';
import type { WebLifecycle } from './cardState';
import type { AuthFileCardProps } from './types';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type WebProps = Pick<
  AuthFileCardProps,
  | 'file'
  | 'compact'
  | 'disableControls'
  | 'chatGptWebAccountInfoRefreshing'
  | 'chatGptWebAccountInfoRefreshBusy'
  | 'chatGptWebAccountInfoRefreshUnsupported'
  | 'onChatGptWebAccountInfoRefresh'
  | 'onChatGptWebRelogin'
>;

type RefreshAction = {
  loading: boolean;
  disabled: boolean;
  unsupported: boolean;
  onClick: () => void;
};

const metadataTime = (value: unknown) => {
  const timestamp = parseTimestampMs(value);
  return Number.isFinite(timestamp) ? formatDateTime(new Date(timestamp)) : '-';
};

function renderAccountDetails(
  file: AuthFileItem,
  credentialMode: string,
  chatGptWebAccountType: string,
  t: TFunction
) {
  const refreshStrategy = String(file.refresh_strategy ?? '')
    .trim()
    .toLowerCase();
  const sourceAuthId = String(file.source_auth_id ?? '').trim();
  const credentialModeKey = credentialMode
    ? `auth_files.chatgpt_web_credential_modes.${credentialMode}`
    : '';
  const translatedCredentialMode = credentialModeKey ? t(credentialModeKey) : '';
  const credentialModeLabel =
    translatedCredentialMode && translatedCredentialMode !== credentialModeKey
      ? translatedCredentialMode
      : credentialMode || '-';
  const refreshStrategyKey = refreshStrategy
    ? `auth_files.chatgpt_web_refresh_strategies.${refreshStrategy}`
    : '';
  const translatedRefreshStrategy = refreshStrategyKey ? t(refreshStrategyKey) : '';
  const refreshStrategyLabel =
    translatedRefreshStrategy && translatedRefreshStrategy !== refreshStrategyKey
      ? translatedRefreshStrategy
      : refreshStrategy || '-';
  const lifecycleUpdatedAt = metadataTime(file.lifecycle_updated_at);
  const tokenExpiresAt = metadataTime(file.token_expires_at);
  const lastLoginAt = metadataTime(file.last_login_at);
  const lastRefreshAt = metadataTime(file.last_refresh_at);
  const lastReloginAt = metadataTime(file.last_relogin_at);
  const chatGptWebPlanType = String(file.plan_type ?? file.planType ?? '').trim();
  return (
    <div className={styles.chatGptWebLifecycleGrid}>
      <div>
        <span>{t('auth_files.chatgpt_web_credential_mode')}</span>
        <strong>{credentialModeLabel}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_refresh_strategy')}</span>
        <strong>{refreshStrategyLabel}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_account_type')}</span>
        <strong>{chatGptWebAccountType || '-'}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_plan_type')}</span>
        <strong>{chatGptWebPlanType || '-'}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_source_auth')}</span>
        <strong title={sourceAuthId || undefined}>
          {/\.json$/i.test(sourceAuthId) ? sourceAuthId : shortCredentialId(sourceAuthId) || '-'}
        </strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_lifecycle_updated')}</span>
        <strong>{lifecycleUpdatedAt}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_token_expires')}</span>
        <strong>{tokenExpiresAt}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_token_status')}</span>
        <strong>
          {typeof file.token_expired !== 'boolean' && typeof file.token_refreshable !== 'boolean'
            ? t('auth_files.chatgpt_web_token_unknown')
            : file.token_expired
              ? t('auth_files.chatgpt_web_token_expired')
              : file.token_refreshable
                ? t('auth_files.chatgpt_web_token_refreshable')
                : t('auth_files.chatgpt_web_token_active')}
        </strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_last_login')}</span>
        <strong>{lastLoginAt}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_last_refresh')}</span>
        <strong>{lastRefreshAt}</strong>
      </div>
      <div>
        <span>{t('auth_files.chatgpt_web_last_relogin')}</span>
        <strong>{lastReloginAt}</strong>
      </div>
    </div>
  );
}

function renderRecovery(
  {
    file,
    compact,
    disableControls,
    onChatGptWebRelogin,
  }: Pick<WebProps, 'file' | 'compact' | 'disableControls' | 'onChatGptWebRelogin'>,
  {
    recovery: accountInfoRecoveryState,
    recoveryLabel: accountInfoRecoveryStateLabel,
  }: WebLifecycle,
  refresh: RefreshAction,
  chatGptWebReloginBusy: boolean,
  t: TFunction
) {
  const recoveryAttempts = Math.max(0, Number(file.account_info_recovery_attempts) || 0);
  const recoveryMaxAttempts = Math.max(
    recoveryAttempts,
    Number(file.account_info_recovery_max_attempts) || 0
  );
  const consecutiveFailures = Math.max(0, Number(file.account_info_consecutive_failures) || 0);
  const recoveryStopReason = String(file.account_info_recovery_stop_reason ?? '').trim();
  const accountInfoLastFailure = String(file.account_info_last_failure ?? '').trim();
  const accountInfoLastFailureAt = metadataTime(file.account_info_last_failure_at);
  const accountInfoLastSuccessAt = metadataTime(file.account_info_last_success_at);
  const accountInfoManualRecheckable = file.account_info_manual_recheckable === true;
  const recoveryNeedsRelogin =
    accountInfoRecoveryState === 'relogin_pending' ||
    accountInfoRecoveryState === 'reauth_required';
  const showAccountInfoRecovery =
    accountInfoRecoveryState !== 'idle' ||
    recoveryAttempts > 0 ||
    consecutiveFailures > 0 ||
    Boolean(accountInfoLastFailure);

  if (!showAccountInfoRecovery) return null;
  return (
    <div
      className={`${styles.chatGptWebRecoveryPanel} ${
        accountInfoRecoveryState === 'manual_recovery_required' ||
        accountInfoRecoveryState === 'interaction_required' ||
        accountInfoRecoveryState === 'reauth_required'
          ? styles.chatGptWebRecoveryAttention
          : ''
      }`}
      role="status"
    >
      <div className={styles.chatGptWebRecoveryHeader}>
        <div>
          <span>{t('auth_files.chatgpt_web_recovery_label')}</span>
          <strong>{accountInfoRecoveryStateLabel}</strong>
        </div>
        {recoveryMaxAttempts > 0 ? (
          <span>
            {t('auth_files.chatgpt_web_recovery_attempts', {
              current: recoveryAttempts,
              max: recoveryMaxAttempts,
            })}
          </span>
        ) : null}
      </div>
      {!compact ? (
        <div className={styles.chatGptWebRecoveryGrid}>
          <div>
            <span>{t('auth_files.chatgpt_web_consecutive_failures')}</span>
            <strong>{consecutiveFailures}</strong>
          </div>
          <div>
            <span>{t('auth_files.chatgpt_web_last_failure_at')}</span>
            <strong>{accountInfoLastFailureAt}</strong>
          </div>
          <div>
            <span>{t('auth_files.chatgpt_web_last_success_at')}</span>
            <strong>{accountInfoLastSuccessAt}</strong>
          </div>
          <div>
            <span>{t('auth_files.chatgpt_web_recovery_next_action')}</span>
            <strong>{accountInfoRecoveryStateLabel}</strong>
          </div>
          {recoveryStopReason ? (
            <div className={styles.chatGptWebRecoveryWide}>
              <span>{t('auth_files.chatgpt_web_recovery_stop_reason')}</span>
              <strong>{recoveryStopReason}</strong>
            </div>
          ) : null}
          {accountInfoLastFailure ? (
            <div className={styles.chatGptWebRecoveryWide}>
              <span>{t('auth_files.chatgpt_web_last_failure')}</span>
              <strong>{accountInfoLastFailure}</strong>
            </div>
          ) : null}
        </div>
      ) : null}
      {accountInfoManualRecheckable || recoveryNeedsRelogin ? (
        <div className={styles.chatGptWebRecoveryActions}>
          {accountInfoManualRecheckable ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={refresh.onClick}
              disabled={refresh.disabled}
              loading={refresh.loading}
            >
              {!refresh.loading ? <IconRefreshCw size={13} /> : null}
              {t('auth_files.chatgpt_web_manual_recheck')}
            </Button>
          ) : null}
          {recoveryNeedsRelogin ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onChatGptWebRelogin?.(file)}
              disabled={disableControls || chatGptWebReloginBusy}
              loading={chatGptWebReloginBusy}
            >
              {!chatGptWebReloginBusy ? <IconRefreshCw size={13} /> : null}
              {t('auth_files.chatgpt_web_relogin')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function renderImageQuota(
  { file, compact }: Pick<WebProps, 'file' | 'compact'>,
  imageQuotaState: string,
  chatGptWebAccountType: string,
  refresh: RefreshAction,
  t: TFunction
) {
  const imageQuotaRemainingRaw = file.image_quota_remaining;
  const imageQuotaRemaining =
    typeof imageQuotaRemainingRaw === 'number' && Number.isFinite(imageQuotaRemainingRaw)
      ? imageQuotaRemainingRaw
      : null;
  const imageQuotaExhausted = imageQuotaState === 'exhausted';
  const imageQuotaStale = file.quota_stale === true;
  const imageQuotaRefreshing = file.quota_refreshing === true;
  const imageQuotaResetAt = metadataTime(file.image_quota_reset_at);
  const imageQuotaUpdatedAt = metadataTime(file.quota_updated_at);
  const imageQuotaNextRefreshAt = metadataTime(file.quota_next_refresh_at);
  const imageQuotaLastError = String(file.quota_last_error ?? '').trim();
  const imageQuotaStateKey = `auth_files.chatgpt_web_image_quota_${imageQuotaState}`;
  const translatedImageQuotaState = t(imageQuotaStateKey);
  const imageQuotaStateLabel =
    translatedImageQuotaState !== imageQuotaStateKey
      ? translatedImageQuotaState
      : imageQuotaState || t('auth_files.chatgpt_web_image_quota_unknown');
  return (
    <div
      className={`${styles.chatGptWebImageQuota} ${
        imageQuotaExhausted
          ? styles.chatGptWebImageQuotaExhausted
          : imageQuotaState === 'available'
            ? styles.chatGptWebImageQuotaAvailable
            : styles.chatGptWebImageQuotaUnknown
      }`}
    >
      <div className={styles.chatGptWebImageQuotaHeader}>
        <div>
          <span>{t('auth_files.chatgpt_web_image_quota_label')}</span>
          <strong>{imageQuotaStateLabel}</strong>
        </div>
        <div className={styles.chatGptWebImageQuotaFlags}>
          {chatGptWebAccountType ? <span>{chatGptWebAccountType}</span> : null}
          {imageQuotaRefreshing || refresh.loading ? (
            <span>{t('auth_files.chatgpt_web_image_quota_refreshing')}</span>
          ) : null}
          {imageQuotaStale ? <span>{t('auth_files.chatgpt_web_image_quota_stale')}</span> : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={refresh.onClick}
            className={styles.chatGptWebImageQuotaRefreshButton}
            title={
              refresh.unsupported
                ? t('auth_files.chatgpt_web_account_refresh_unsupported')
                : t('auth_files.chatgpt_web_account_refresh_one')
            }
            aria-label={t('auth_files.chatgpt_web_account_refresh_one')}
            disabled={refresh.disabled}
            loading={refresh.loading}
          >
            {!refresh.loading ? <IconRefreshCw size={13} /> : null}
          </Button>
        </div>
      </div>
      {!compact ? (
        <div className={styles.chatGptWebImageQuotaGrid}>
          <div>
            <span>{t('auth_files.chatgpt_web_image_quota_remaining')}</span>
            <strong>{imageQuotaRemaining ?? '-'}</strong>
          </div>
          <div>
            <span>{t('auth_files.chatgpt_web_image_quota_reset')}</span>
            <strong>{imageQuotaResetAt}</strong>
          </div>
          <div>
            <span>{t('auth_files.chatgpt_web_image_quota_updated')}</span>
            <strong>{imageQuotaUpdatedAt}</strong>
          </div>
          <div>
            <span>{t('auth_files.chatgpt_web_image_quota_next_refresh')}</span>
            <strong>{imageQuotaNextRefreshAt}</strong>
          </div>
        </div>
      ) : (
        <span className={styles.chatGptWebImageQuotaCompact}>
          {t('auth_files.chatgpt_web_image_quota_compact', {
            remaining: imageQuotaRemaining ?? '-',
            reset: imageQuotaResetAt,
          })}{' '}
          · {t('auth_files.chatgpt_web_image_quota_updated')}: {imageQuotaUpdatedAt}
        </span>
      )}
      {imageQuotaLastError ? (
        <span className={styles.chatGptWebImageQuotaError}>{imageQuotaLastError}</span>
      ) : null}
    </div>
  );
}

function renderDiagnostics(file: AuthFileItem, t: TFunction) {
  const lastDiagnostic = file.last_diagnostic ?? file.last_error?.diagnostic;
  if (!lastDiagnostic) return null;
  const diagnosticStatus = lastDiagnostic?.http_status ?? file.last_error?.http_status ?? 0;
  const diagnosticCode = lastDiagnostic?.code ?? file.last_error?.code ?? '';
  const diagnosticSummary = [
    diagnosticStatus ? `HTTP ${diagnosticStatus}` : '',
    diagnosticCode,
    lastDiagnostic?.stage,
    lastDiagnostic?.retryable === true
      ? t('auth_files.chatgpt_web_diagnostic_retryable')
      : lastDiagnostic?.retryable === false
        ? t('auth_files.chatgpt_web_diagnostic_terminal')
        : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const diagnosticRows = [
    ['stage', lastDiagnostic.stage],
    ['code', diagnosticCode],
    ['provider', lastDiagnostic.provider],
    ['auth_index', lastDiagnostic.auth_index],
    ['response_type', lastDiagnostic.response_type],
    ['content_type', lastDiagnostic.content_type],
    ['target', [lastDiagnostic.target_host, lastDiagnostic.target_path].filter(Boolean).join('')],
    ['cf_ray', lastDiagnostic.cf_ray],
    ['cloudflare', lastDiagnostic.cloudflare ? 'true' : ''],
    ['persona', lastDiagnostic.persona],
    ['ua', lastDiagnostic.ua_major],
    ['platform', lastDiagnostic.platform],
    ['attempts', lastDiagnostic.attempts ? String(lastDiagnostic.attempts) : ''],
    ['response_bytes', lastDiagnostic.response_bytes ? String(lastDiagnostic.response_bytes) : ''],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  return (
    <details className={styles.chatGptWebDiagnostic}>
      <summary>
        <IconInfo size={13} />
        <span>{t('auth_files.chatgpt_web_diagnostic_title')}</span>
        <strong>{diagnosticSummary || '-'}</strong>
      </summary>
      <div className={styles.chatGptWebDiagnosticGrid}>
        {diagnosticRows.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {lastDiagnostic.response_body ? (
        <div className={styles.chatGptWebDiagnosticBody}>
          <span>
            {t('auth_files.chatgpt_web_diagnostic_response_body')}
            {lastDiagnostic.response_body_truncated
              ? ` · ${t('auth_files.chatgpt_web_diagnostic_truncated')}`
              : ''}
          </span>
          <pre>{lastDiagnostic.response_body}</pre>
        </div>
      ) : null}
    </details>
  );
}

export function renderChatGptWebPanel(
  props: WebProps,
  web: WebLifecycle,
  reloginBusy: boolean,
  t: TFunction
) {
  const { file, compact } = props;
  const { credentialMode, sourceMissing, tokenOnly } = web.lifecycle;
  const lifecycleReason = String(file.lifecycle_reason ?? '').trim();
  const proxyBinding = file.proxy_route ? undefined : file.proxy_binding;
  const chatGptWebAccountType = String(file.account_type ?? '').trim();
  const unsupported = props.chatGptWebAccountInfoRefreshUnsupported ?? false;
  const refresh: RefreshAction = {
    loading: props.chatGptWebAccountInfoRefreshing ?? false,
    disabled: props.disableControls || !!props.chatGptWebAccountInfoRefreshBusy || unsupported,
    unsupported,
    onClick: () => props.onChatGptWebAccountInfoRefresh?.(file),
  };
  return (
    <>
      <div className={styles.chatGptWebLifecyclePanel}>
        <div className={styles.chatGptWebLifecycleHeader}>
          <div>
            <span className={styles.chatGptWebLifecycleLabel}>
              {t('auth_files.chatgpt_web_lifecycle_label')}
            </span>
            <strong>{web.heading}</strong>
          </div>
          {lifecycleReason ? (
            <span>
              {lifecycleReason === 'password_reset_required' || lifecycleReason === 'incorrect_code'
                ? t(`chatgpt_web.errors.${lifecycleReason}`)
                : lifecycleReason}
            </span>
          ) : null}
        </div>

        {!compact && renderAccountDetails(file, credentialMode, chatGptWebAccountType, t)}
        {renderRecovery(props, web, refresh, reloginBusy, t)}
        {renderImageQuota(props, web.imageQuotaState, chatGptWebAccountType, refresh, t)}
        {proxyBinding ? (
          <div className={styles.chatGptWebProxyBinding}>
            <span>{t('auth_files.chatgpt_web_proxy_binding')}</span>
            <strong>
              {[proxyBinding.pool, proxyBinding.entry, proxyBinding.port]
                .filter((value) => value !== undefined && value !== '')
                .join(' / ') || '-'}
            </strong>
            {!compact ? (
              <span>
                {[proxyBinding.ip, proxyBinding.loc].filter(Boolean).join(' / ') || '-'} ·{' '}
                {proxyBinding.elapsed_ms ?? '-'} ms ·{' '}
                {proxyBinding.healthy === true
                  ? t('auth_files.chatgpt_web_proxy_healthy')
                  : proxyBinding.healthy === false
                    ? t('auth_files.chatgpt_web_proxy_unhealthy')
                    : t('auth_files.chatgpt_web_proxy_unknown')}
              </span>
            ) : null}
          </div>
        ) : null}

        {!compact && renderDiagnostics(file, t)}
      </div>
      {sourceMissing || tokenOnly ? (
        <div className={styles.chatGptWebCredentialNotice} role="status">
          <IconInfo size={14} />
          <span>
            {sourceMissing
              ? t('auth_files.chatgpt_web_source_missing_hint')
              : t('auth_files.chatgpt_web_token_only_hint')}
          </span>
        </div>
      ) : null}
    </>
  );
}
