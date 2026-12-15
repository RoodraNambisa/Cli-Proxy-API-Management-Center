import { useTranslation } from 'react-i18next';
import type { UsageCostsResponse, UsageTokensResponse } from '@/types';
import { formatCompactNumber } from '@/utils/usage';
import { totalCost } from '@/utils/usage/costs';
import { formatCost, formatCoverage } from '@/utils/usage/trend';
import type { UsagePayload, UsageResource } from './hooks/useUsageData';
import styles from '@/pages/UsagePage.module.scss';

export type TrendMetric = 'requests' | 'tokens' | 'cost';

export interface StatCardsProps {
  usage: UsagePayload;
  tokensResource: UsageResource<UsageTokensResponse>;
  costsResource: UsageResource<UsageCostsResponse>;
  metric: TrendMetric;
  onSelect: (metric: TrendMetric) => void;
}

export function StatCards({
  usage,
  tokensResource,
  costsResource,
  metric,
  onSelect,
}: StatCardsProps) {
  const { t, i18n } = useTranslation();
  const tokens = tokensResource.status === 'ready' ? tokensResource.data?.tokens : null;
  const costs = costsResource.status === 'ready' ? costsResource.data : null;
  const unpriced = costs?.unpriced_models?.length ?? 0;
  const { amount } = totalCost(costs);
  const hasCost = amount != null;
  const count = (value?: number) => value?.toLocaleString(i18n.language) ?? '—';
  const compact = (value: number) => (value < 1000 ? count(value) : formatCompactNumber(value));
  const totalTokens =
    usage.total_tokens ??
    (tokens && !tokensResource.data?.truncated ? tokensResource.data?.total_tokens : undefined);

  return (
    <div className={styles.statsGrid} role="group" aria-label={t('usage_workspace.trends')}>
      <button
        type="button"
        aria-pressed={metric === 'requests'}
        onClick={() => onSelect('requests')}
      >
        <span>{t('usage_stats.total_requests')}</span>
        <strong title={count(usage.total_requests)}>{count(usage.total_requests)}</strong>
        <span className={styles.statMeta}>
          <span>
            {t('stats.success')} {count(usage.success_count)}
          </span>
          <span className={usage.failure_count ? styles.statFailure : undefined}>
            {t('stats.failure')} {count(usage.failure_count)}
          </span>
        </span>
      </button>
      <button type="button" aria-pressed={metric === 'tokens'} onClick={() => onSelect('tokens')}>
        <span>{t('usage_workspace.tokens')}</span>
        <strong title={count(totalTokens)}>
          {totalTokens === undefined ? '—' : compact(totalTokens)}
        </strong>
        {tokens && (
          <span className={styles.statMeta}>
            <span>
              {t('usage_workspace.input')} {compact(tokens.input_tokens ?? 0)}
            </span>
            <span>
              {t('usage_workspace.output')} {compact(tokens.output_tokens ?? 0)}
            </span>
            {tokensResource.data?.truncated && <span>{t('usage_stats.result_truncated')}</span>}
          </span>
        )}
      </button>
      <button type="button" aria-pressed={metric === 'cost'} onClick={() => onSelect('cost')}>
        <span>{t('usage_workspace.cost')}</span>
        <strong title={hasCost ? formatCost(amount, i18n.language) : undefined}>
          {hasCost ? formatCost(amount, i18n.language, Math.abs(amount) >= 1 ? 2 : 6) : '—'}
        </strong>
        <span className={styles.statMeta}>
          {costsResource.status === 'loading'
            ? t('common.loading')
            : costsResource.status === 'error'
              ? t('usage_stats.state_error')
              : costsResource.status === 'unsupported'
                ? t('usage_stats.state_unsupported')
                : unpriced > 0
                  ? t('usage_stats.unpriced_models_count', { count: unpriced })
                  : costs?.uncalculated_models?.length
                    ? t('usage_stats.cost_no_data')
                    : costs
                      ? t('usage_stats.token_coverage') +
                        ' ' +
                        formatCoverage(
                          costs.coverage?.calculation_token_coverage ??
                            costs.coverage?.token_coverage
                        )
                      : t('usage_stats.cost_no_data')}
          {costs?.coverage?.estimated && <span>{t('usage_workspace.estimated')}</span>}
          {costs?.truncated && <span>{t('usage_stats.result_truncated')}</span>}
        </span>
      </button>
    </div>
  );
}
