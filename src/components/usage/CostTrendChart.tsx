import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { UsageCostsResponse, UsageRangeQuery } from '@/types';
import { bucketTimeline, formatCoverage, usdAmount } from '@/utils/usage/trend';
import { parseTimestampMs } from '@/utils/timestamp';
import { Button } from '@/components/ui/Button';
import type { UsageResource } from './hooks/useUsageData';
import { CostScopeNotice } from './CostScopeNotice';
import { UsageChart } from './UsageChart';
import styles from '@/pages/UsagePage.module.scss';

export interface CostTrendChartProps {
  resource: UsageResource<UsageCostsResponse>;
  range: UsageRangeQuery;
  onPrices: () => void;
}

export function CostTrendChart({ resource, range, onPrices }: CostTrendChartProps) {
  const { t } = useTranslation();
  const costs = resource.data;
  const period = costs?.bucket ?? 'hour';
  const unpriced = costs?.unpriced_models ?? [];
  const uncalculated = costs?.uncalculated_models ?? [];
  const chartRange = costs?.truncated
    ? { from: costs.from ?? range.from, to: costs.to ?? range.to }
    : range;
  const data = useMemo(() => {
    const values = new Map(
      (costs?.series ?? []).map((item) => [parseTimestampMs(item.bucket), usdAmount(item.cost)])
    );
    const timestamps = bucketTimeline(values.keys(), period, range, costs?.truncated);
    return {
      timestamps,
      datasets: [
        { label: t('usage_workspace.cost'), data: timestamps.map((time) => values.get(time) ?? 0) },
      ],
    };
  }, [costs, period, range, t]);

  return (
    <>
      <div className={styles.costSummaryRow}>
        <span>
          {t('usage_stats.request_coverage')} {formatCoverage(costs?.coverage?.request_coverage)}
        </span>
        <span>
          {t('usage_stats.token_coverage')} {formatCoverage(costs?.coverage?.token_coverage)}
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
      {data.datasets[0].data.some((value) => value > 0) ? (
        <UsageChart
          title={t('usage_stats.cost_trend')}
          data={data}
          period={period}
          range={chartRange}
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
