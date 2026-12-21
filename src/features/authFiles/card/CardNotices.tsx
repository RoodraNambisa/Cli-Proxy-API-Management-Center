import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import { IconChevronRight, IconInfo, IconTimer } from '@/components/ui/icons';
import { formatDateTime } from '@/utils/format';
import { parseTimestampMs } from '@/utils/timestamp';
import { parseDisableCoolingValue } from '../constants';
import type { CardHealth, CardProvider, Lifecycle } from './cardState';
import type { AuthFileCardProps } from './types';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type CooldownProps = Pick<
  AuthFileCardProps,
  'file' | 'cooldownAsOfMs' | 'disableControls' | 'onShowModels'
>;

function activeUntil(active: unknown, until: unknown, asOf: number) {
  if (!parseDisableCoolingValue(active)) return;
  const timestamp = parseTimestampMs(until);
  if (Number.isFinite(timestamp) && timestamp > asOf) return formatDateTime(new Date(timestamp));
}

function renderRequestCooldown(
  { file, cooldownAsOfMs, disableControls, onShowModels }: CooldownProps,
  provider: CardProvider,
  lifecycle: Lifecycle,
  imageQuotaState: string | undefined,
  t: TFunction
) {
  if (
    lifecycle.critical ||
    lifecycle.sourceMissing ||
    lifecycle.tokenOnly ||
    provider.isRetainedCodex
  )
    return null;
  const scope = String(file.cooldownScope ?? file.cooldown_scope ?? '')
    .trim()
    .toLowerCase();
  if (scope === 'model' && imageQuotaState === 'exhausted') return null;
  const until = activeUntil(
    file.cooldownActive ?? file.cooldown_active,
    file.cooldownUntil ?? file.cooldown_until,
    cooldownAsOfMs
  );
  if (until === undefined) return null;

  const rawCount = file.cooldownModelCount ?? file.cooldown_model_count;
  const count =
    typeof rawCount === 'number' ? rawCount : Number.parseInt(String(rawCount ?? '0'), 10) || 0;
  const label =
    scope === 'auth'
      ? t('auth_files.cooldown_auth_until', { until })
      : t('auth_files.cooldown_models_until', { count, until });
  const content = (
    <>
      <IconTimer size={14} />
      <span className={styles.cooldownStatusText}>{label}</span>
    </>
  );
  if (scope !== 'model' || !provider.showModelsButton) {
    return <div className={styles.cooldownStatusNotice}>{content}</div>;
  }
  return (
    <button
      type="button"
      className={`${styles.cooldownStatusNotice} ${styles.cooldownStatusButton}`}
      onClick={() => onShowModels(file)}
      disabled={disableControls}
      title={t('auth_files.cooldown_models_view_details')}
    >
      {content}
      <IconChevronRight className={styles.cooldownStatusChevron} size={15} />
    </button>
  );
}

export function renderCooldowns(
  props: CooldownProps,
  provider: CardProvider,
  lifecycle: Lifecycle,
  imageQuotaState: string | undefined,
  t: TFunction
) {
  const { file, cooldownAsOfMs } = props;
  // Uploads can be paused independently of account or model availability.
  const uploadUntil = provider.isChatGptWeb
    ? activeUntil(
        file.uploadCooldownActive ?? file.upload_cooldown_active,
        file.uploadCooldownUntil ?? file.upload_cooldown_until,
        cooldownAsOfMs
      )
    : undefined;
  return (
    <>
      {renderRequestCooldown(props, provider, lifecycle, imageQuotaState, t)}
      {uploadUntil !== undefined && (
        <div className={styles.cooldownStatusNotice}>
          <IconTimer size={14} />
          <span className={styles.cooldownStatusText}>
            {t('auth_files.upload_cooldown_until', { until: uploadUntil })}
          </span>
        </div>
      )}
    </>
  );
}

export function renderHealthNotice(file: AuthFileItem, health: CardHealth, t: TFunction) {
  const { httpStatus, message } = health;
  if (!message && !httpStatus) return null;
  const title = [httpStatus ? `HTTP ${httpStatus}` : '', message].filter(Boolean).join(' ');
  return (
    <div className={styles.healthStatusMessage} title={title}>
      <IconInfo className={styles.messageIcon} size={14} />
      <span className={styles.healthStatusContent}>
        {httpStatus && <span className={styles.httpStatusBadge}>HTTP {httpStatus}</span>}
        {file.error_history?.current_model && (
          <span>
            {t('auth_error_history.model')}: <code>{file.error_history.current_model}</code>
          </span>
        )}
        {message && <span>{message}</span>}
      </span>
    </div>
  );
}
