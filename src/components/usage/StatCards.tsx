import { useTranslation } from 'react-i18next';
import type { UsageCostsResponse, UsageTokensResponse } from '@/types';
import { formatCompactNumber } from '@/utils/usage';
import { totalCost } from '@/utils/usage/costs';
import { formatCost, formatCoverage } from '@/utils/usage/trend';
import type { UsagePayload, UsageResource } from './hooks/useUsageData';
import styles from '@/styles/views/UsagePage.module.scss';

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
  const { amount, status } = totalCost(costs);
  const hasCost = amount != null;
  const partial = status === 'partial' || status === 'partial-estimated';
  const coverage = costs?.coverage;
  const tokenCoverage = coverage?.calculation_token_coverage ?? coverage?.token_coverage;
  const requestCoverage = coverage?.calculation_request_coverage ?? coverage?.request_coverage;
  const hasMedia = costs?.by_model?.some((item) => item.media_status);
  const costSummary = () => {
    if (costsResource.status === 'loading') return t('common.loading');
    if (costsResource.status === 'error') return t('usage_stats.state_error');
    if (costsResource.status === 'unsupported') return t('usage_stats.state_unsupported');
    if (unpriced > 0) return t('usage_stats.unpriced_models_count', { count: unpriced });
    if (!hasCost)
      return t(hasMedia ? 'usage_stats.media_billing.cost_unknown' : 'usage_stats.cost_no_data');
    if (requestCoverage != null && (hasMedia || tokenCoverage == null)) {
      return t('usage_stats.request_coverage') + ' ' + formatCoverage(requestCoverage);
    }
    return t('usage_stats.token_coverage') + ' ' + formatCoverage(tokenCoverage);
  };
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
          {costSummary()}
          {partial && <span>{t('usage_stats.media_billing.cost_partial')}</span>}
          {costs?.coverage?.estimated && <span>{t('usage_workspace.estimated')}</span>}
          {costs?.truncated && <span>{t('usage_stats.result_truncated')}</span>}
        </span>
      </button>
    </div>
  );
}
