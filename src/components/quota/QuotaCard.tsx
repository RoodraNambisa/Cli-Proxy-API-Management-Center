/**
 * Generic quota card component.
 */

import { useTranslation } from 'react-i18next';
import type { ReactElement, ReactNode } from 'react';
import type { TFunction } from 'i18next';
import type { AuthFileItem, CodexRateLimitResetCredit } from '@/types';
import { IconRefreshCw } from '@/components/ui/icons';
import styles from '@/styles/views/QuotaPage.module.scss';

type QuotaStatus = 'idle' | 'loading' | 'success' | 'error';

export interface QuotaStatusState {
  status: QuotaStatus;
  error?: string;
  errorStatus?: number;
}

export interface QuotaProgressBarProps {
  percent: number | null;
  highThreshold: number;
  mediumThreshold: number;
}

export function QuotaProgressBar({
  percent,
  highThreshold,
  mediumThreshold,
}: QuotaProgressBarProps) {
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const normalized = percent === null ? null : clamp(percent, 0, 100);
  const fillClass =
    normalized === null
      ? styles.quotaBarFillMedium
      : normalized >= highThreshold
        ? styles.quotaBarFillHigh
        : normalized >= mediumThreshold
          ? styles.quotaBarFillMedium
          : styles.quotaBarFillLow;
  const widthPercent = Math.round(normalized ?? 0);

  return (
    <div className={styles.quotaBar}>
      <div
        className={`${styles.quotaBarFill} ${fillClass}`}
        style={{ width: `${widthPercent}%` }}
      />
    </div>
  );
}

export interface QuotaRenderHelpers {
  styles: typeof styles;
  QuotaProgressBar: (props: QuotaProgressBarProps) => ReactElement;
  renderResetCreditAction?: (credit: CodexRateLimitResetCredit) => ReactNode;
}

interface QuotaCardProps<TState extends QuotaStatusState> {
  item: AuthFileItem;
  quota?: TState;
  i18nPrefix: string;
  cardIdleMessageKey?: string;
  cardClassName: string;
  canRefresh?: boolean;
  onRefresh?: () => void;
  renderResetCreditAction?: (credit: CodexRateLimitResetCredit) => ReactNode;
  renderQuotaItems: (quota: TState, t: TFunction, helpers: QuotaRenderHelpers) => ReactNode;
}

export function QuotaCard<TState extends QuotaStatusState>({
  item,
  quota,
  i18nPrefix,
  cardIdleMessageKey,
  cardClassName,
  canRefresh = false,
  onRefresh,
  renderResetCreditAction,
  renderQuotaItems,
}: QuotaCardProps<TState>) {
  const { t } = useTranslation();

  const quotaStatus = quota?.status ?? 'idle';
  const quotaErrorMessage = resolveQuotaErrorMessage(
    t,
    quota?.errorStatus,
    quota?.error || t('common.unknown_error')
  );
  const refreshLabel = t('console_overview.refresh_one', { name: item.name });

  return (
    <div className={`${styles.fileCard} ${cardClassName}`}>
      <div className={styles.cardHeader}>
        <span className={styles.fileName}>{item.name}</span>
        {onRefresh && (
          <button
            type="button"
            className={styles.quotaMessageAction}
            onClick={onRefresh}
            disabled={!canRefresh}
            aria-label={refreshLabel}
            title={refreshLabel}
          >
            <IconRefreshCw size={15} />
            {quotaStatus === 'idle' && <span>{t('common.refresh')}</span>}
          </button>
        )}
      </div>
      {(quotaStatus !== 'idle' || !onRefresh) && (
        <div className={styles.quotaSection}>
          {quotaStatus === 'loading' ? (
            <div className={styles.quotaMessage} role="status">
              {t(`${i18nPrefix}.loading`)}
            </div>
          ) : quotaStatus === 'error' ? (
            <div className={styles.quotaError}>
              {t(`${i18nPrefix}.load_failed`, {
                message: quotaErrorMessage,
              })}
            </div>
          ) : quotaStatus === 'success' && quota ? (
            renderQuotaItems(quota, t, {
              styles,
              QuotaProgressBar,
              renderResetCreditAction,
            })
          ) : (
            <div className={styles.quotaMessage}>
              {t(cardIdleMessageKey ?? `${i18nPrefix}.idle`)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const resolveQuotaErrorMessage = (
  t: TFunction,
  status: number | undefined,
  fallback: string
): string => {
  if (status === 404) return t('common.quota_update_required');
  if (status === 403) return t('common.quota_check_credential');
  return fallback;
};
