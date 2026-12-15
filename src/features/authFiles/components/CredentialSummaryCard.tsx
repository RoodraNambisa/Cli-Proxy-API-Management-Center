import { useTranslation } from 'react-i18next';
import type { ReactNode, Ref } from 'react';
import { IconChevronDown } from '@/components/ui/icons';
import { codexPlanLabel, type CredentialRow } from '../credentialPresentation';
import type { CredentialQuotaSource, TrafficSnapshot } from '@/features/traffic/types';
import { formatCompactNumber } from '@/utils/usage';
import { resolveCodexPlanType } from '@/utils/quota';
import {
  credentialSuccessRate,
  type AuthFileUsageSummary,
} from '../hooks/useAuthFilesUsageSummary';
import { credentialProxyRoute } from '../proxyRoute';
import { CredentialUsageCost } from './CredentialUsageCost';
import { CredentialQuota } from './CredentialQuota';
import styles from './CredentialSummary.module.scss';

type Props = {
  row: CredentialRow;
  nameId: string;
  compact: boolean;
  asOf: number;
  summary?: AuthFileUsageSummary;
  showCost: boolean;
  live: boolean;
  point?: TrafficSnapshot;
  quota: CredentialQuotaSource;
  selection: ReactNode;
  toggle: ReactNode;
  actions: ReactNode;
  expanded: boolean;
  detailId: string;
  triggerRef?: Ref<HTMLButtonElement>;
  onExpand: () => void;
  onReorder?: () => void;
};

export function CredentialSummaryCard({
  row,
  nameId,
  compact,
  asOf,
  summary,
  showCost,
  live,
  point,
  quota,
  selection,
  toggle,
  actions,
  expanded,
  detailId,
  triggerRef,
  onExpand,
  onReorder,
}: Props) {
  const { t } = useTranslation();
  const { file, name, shortName, identifier, icon, providerLabel, priority, status, needsSignIn } =
    row;
  const plan = row.provider === 'codex' && !file.config_ref ? resolveCodexPlanType(file) : null;
  const hint =
    file.config_ref && file.models_count != null
      ? t('credential_desk.models', { count: file.models_count })
      : codexPlanLabel(plan, t);
  const proxy = file.proxy_route;
  const address = proxy ? credentialProxyRoute(proxy, t).address : '';
  const position = file.fill_order?.position;
  const statusText = needsSignIn ? t('credential_desk.sign_in') : status.warning || status.label;
  const success = credentialSuccessRate(summary);

  return (
    <>
      <div className={styles.top}>
        {selection}
        <span className={styles.provider} title={[providerLabel, hint].filter(Boolean).join(' · ')}>
          {icon && <img src={icon} alt="" />}
          <span>{providerLabel}</span>
          {hint && !compact && <span className={styles.hint}>{hint}</span>}
        </span>
        <span className={styles.state} data-warning={!!status.warning} title={status.title}>
          {statusText}
        </span>
        {toggle}
      </div>
      <div className={styles.title} id={nameId} title={name}>
        <span>{shortName}</span>
        {identifier && <span className={styles.identifier}>{identifier}</span>}
      </div>
      {(live || !compact) && (
        <dl className={styles.metrics}>
          {live && (
            <>
              <div>
                <dt title={t('traffic.concurrency')}>{t('credential_desk.active')}</dt>
                <dd>
                  {point?.active ?? '—'}
                  {point && <small> / {point.concurrency_limit || t('traffic.unlimited')}</small>}
                </dd>
              </div>
              <div>
                <dt>RPM · 60s</dt>
                <dd>{point?.rpm_60s ?? '—'}</dd>
              </div>
            </>
          )}
          {!compact && (
            <>
              <div>
                <dt>{t('auth_files.usage_stats_requests')}</dt>
                <dd title={summary?.requestCount.toLocaleString()}>
                  {summary
                    ? summary.requestCount < 1000
                      ? summary.requestCount
                      : formatCompactNumber(summary.requestCount)
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>{t('auth_files.usage_stats_success_rate')}</dt>
                <dd
                  title={
                    summary
                      ? [
                          t('stats.success') + ' ' + summary.successCount,
                          t('stats.failure') + ' ' + summary.failureCount,
                        ].join(' · ')
                      : undefined
                  }
                >
                  {success}
                </dd>
              </div>
            </>
          )}
        </dl>
      )}
      {showCost && <CredentialUsageCost cost={summary?.cost} />}
      <div className={styles.quotaLine}>
        <span>{t('credential_desk.remaining')}</span>
        <CredentialQuota file={file} source={quota} asOf={asOf} inline={compact} />
      </div>
      {!compact && (
        <div className={styles.proxy}>
          <span>{t('credential_proxy.label')}</span>
          <span
            title={[proxy?.pool, address, proxy?.ip, proxy?.loc].filter(Boolean).join(' · ')}
            data-failed={proxy?.ok === false || proxy?.mode === 'invalid'}
          >
            {address || '—'}
          </span>
          {proxy?.loc && <span className={styles.location}>{proxy.loc}</span>}
        </div>
      )}
      <div className={styles.foot}>
        <span>
          {t('common.priority')} <b>{priority}</b>
        </span>
        {position &&
          (onReorder ? (
            <button
              type="button"
              className={styles.position}
              onClick={onReorder}
              aria-label={t('fill_order.adjust')}
              aria-describedby={nameId}
              aria-haspopup="dialog"
              title={t('fill_order.adjust')}
            >
              {t('credential_desk.position')} <b>{position}</b>
            </button>
          ) : (
            <span>
              {t('credential_desk.position')} <b>{position}</b>
            </span>
          ))}
        <div className={styles.actions}>
          {actions}
          <button
            type="button"
            className={styles.more}
            ref={triggerRef}
            aria-expanded={expanded}
            aria-controls={expanded ? detailId : undefined}
            title={t(expanded ? 'credential_desk.collapse' : 'credential_desk.details')}
            aria-label={t('credential_desk.details_for', { name })}
            onClick={onExpand}
          >
            <span>{t(expanded ? 'credential_desk.collapse' : 'credential_desk.details')}</span>
            <IconChevronDown size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </>
  );
}
