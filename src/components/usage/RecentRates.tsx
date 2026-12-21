import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AverageTps } from '@/components/usage/AverageTps';
import { formatPerMinuteValue } from '@/utils/usage';
import type { UsageRatesResponse } from '@/types';
import { useSparklines } from './hooks/useSparklines';
import type { UsageResource } from './hooks/useUsageData';
import { UsageChart } from './UsageChart';
import styles from '@/styles/views/UsagePage.module.scss';

export function RecentRates({ resource }: { resource: UsageResource<UsageRatesResponse> }) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const rates = resource.data;
  const { labels, rpm, tpm } = useSparklines(rates, i18n.language);
  if (resource.status === 'error' || resource.status === 'unsupported') {
    return (
      <div className={styles.rateStatus}>
        {t('usage_stats.rate_30m')}{' '}
        {resource.error ||
          t(
            resource.status === 'error'
              ? 'usage_stats.state_error'
              : 'usage_stats.state_unsupported'
          )}
      </div>
    );
  }
  if (!rates || resource.status === 'disabled') return null;
  const rpmValue = rates.rpm == null ? '—' : formatPerMinuteValue(rates.rpm);
  const tpmValue = rates.tpm == null ? '—' : formatPerMinuteValue(rates.tpm);
  const tps = rates.performance?.tps ?? 0;
  return (
    <details className={styles.rates} onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>
        <span>{t('usage_workspace.recorded_rates', { minutes: rates.window_minutes ?? 30 })}</span>
        <span>
          RPM <b>{rpmValue}</b>
        </span>
        <span>
          TPM <b>{tpmValue}</b>
        </span>
        {Number.isFinite(tps) && tps > 0 && (
          <span>
            {t('throughput.average')}{' '}
            <b>
              <AverageTps performance={rates.performance} />
            </b>
          </span>
        )}
        {rates.truncated && (
          <span title={t('throughput.partial_hint')}>{t('throughput.partial')}</span>
        )}
        {rates.as_of && (
          <time dateTime={rates.as_of}>
            {t('usage_workspace.as_of', {
              time: new Date(rates.as_of).toLocaleTimeString(i18n.language),
            })}
          </time>
        )}
      </summary>
      {expanded && (
        <>
          <div className={styles.rateTotals}>
            <span>
              {t('traffic.requests')} {rates.request_count?.toLocaleString(i18n.language) ?? '—'}
            </span>
            <span>
              {t('usage_workspace.tokens')}{' '}
              {rates.token_count?.toLocaleString(i18n.language) ?? '—'}
            </span>
          </div>
          {rates.sparkline_truncated && <p>{t('throughput.partial_hint')}</p>}
          {[rpm, tpm].some((series) => series.datasets[0].data.some(Boolean)) && (
            <>
              <p>
                {t('usage_workspace.minute_series', { minutes: rates.sparkline_minutes ?? 60 })}
              </p>
              <div className={styles.rateCharts}>
                {[rpm, tpm].map((series) => {
                  const label = series.datasets[0].label;
                  return (
                    series.datasets[0].data.some(Boolean) && (
                      <div key={label}>
                        <b>{label}</b>
                        <UsageChart
                          title={label}
                          period="hour"
                          data={series}
                          compactLabels={labels}
                        />
                      </div>
                    )
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </details>
  );
}
