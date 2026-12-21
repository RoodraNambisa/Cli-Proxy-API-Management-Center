import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { UsageCostsResponse, UsageRangeQuery } from '@/types';
import { bucketCost, formatDetailCost, type DetailCost } from '@/utils/usage/costs';
import { bucketTimeline, formatCoverage } from '@/utils/usage/trend';
import { parseTimestampMs } from '@/utils/timestamp';
import { Button } from '@/components/ui/Button';
import type { UsageResource } from './hooks/useUsageData';
import { CostScopeNotice } from './CostScopeNotice';
import { UsageChart } from './UsageChart';
import styles from '@/styles/views/UsagePage.module.scss';

export interface CostTrendChartProps {
  resource: UsageResource<UsageCostsResponse>;
  range: UsageRangeQuery;
  onPrices: () => void;
}

export function CostTrendChart({ resource, range, onPrices }: CostTrendChartProps) {
  const { t, i18n } = useTranslation();
  const costs = resource.data;
  const period = costs?.bucket ?? 'hour';
  const unpriced = costs?.unpriced_models ?? [];
  const uncalculated = costs?.uncalculated_models ?? [];
  const chartRange = costs?.truncated
    ? { from: costs.from ?? range.from, to: costs.to ?? range.to }
    : range;
  const data = useMemo(() => {
    const values = new Map<number, DetailCost | undefined>();
    const series = costs?.series ?? [];
    // A report-wide subtotal cannot establish coverage for individual buckets.
    const fallback = series.length === 1 && !costs?.truncated ? costs?.coverage : undefined;
    for (const item of series) {
      const time = parseTimestampMs(item.bucket);
      if (Number.isFinite(time)) values.set(time, bucketCost(item, fallback));
    }
    const timestamps = bucketTimeline(values.keys(), period, range, costs?.truncated);
    const points = timestamps.map((time) => values.get(time));
    if (!points.some((point) => point?.amount != null)) return null;
    return {
      timestamps,
      datasets: [
        {
          label: t('usage_workspace.cost'),
          data: points.map((point) => (point ? point.amount : 0)),
        },
      ],
      formatPoint: (amount: number | null, index: number) =>
        formatDetailCost(amount, points[index]?.status, i18n.language, t),
    };
  }, [costs, period, range, i18n.language, t]);

  return (
    <>
      <div className={styles.costSummaryRow}>
        <span>
          {t('usage_stats.request_coverage')}{' '}
          {formatCoverage(
            costs?.coverage?.calculation_request_coverage ?? costs?.coverage?.request_coverage
          )}
        </span>
        <span>
          {t('usage_stats.token_coverage')}{' '}
          {formatCoverage(
            costs?.coverage?.calculation_token_coverage ?? costs?.coverage?.token_coverage
          )}
        </span>
        <Button variant="secondary" size="sm" onClick={onPrices}>
          {t('usage_stats.model_price_title')}
        </Button>
      </div>
      <CostScopeNotice resource={resource} />
      {unpriced.length > 0 && (
        <p className={styles.costNotice}>
          {t('usage_stats.unpriced_models')} {unpriced.map((item) => item.model).join(', ')}
        </p>
      )}
      {uncalculated.length > 0 && (
        <p className={styles.costNotice}>
          {t('usage_stats.uncalculated_models')} {uncalculated.map((item) => item.model).join(', ')}
        </p>
      )}
      {data ? (
        <UsageChart
          title={t('usage_stats.cost_trend')}
          data={data}
          period={period}
          range={chartRange}
          formatPoint={data.formatPoint}
          currency
        />
      ) : (
        <div role="status" className={styles.hint}>
          {t(unpriced.length ? 'usage_stats.cost_need_price' : 'usage_stats.cost_no_data')}
        </div>
      )}
    </>
  );
}
