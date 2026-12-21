import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { UsageRangeQuery, UsageTokensResponse } from '@/types';
import { bucketTimeline } from '@/utils/usage/trend';
import { parseTimestampMs } from '@/utils/timestamp';
import type { UsageResource } from './hooks/useUsageData';
import { UsageChart } from './UsageChart';
import styles from '@/styles/views/UsagePage.module.scss';

export interface TokenBreakdownChartProps {
  resource: UsageResource<UsageTokensResponse>;
  range: UsageRangeQuery;
}

const fields = [
  'input_tokens',
  'output_tokens',
  'cached_tokens',
  'cache_creation_tokens',
  'reasoning_tokens',
] as const;

export function TokenBreakdownChart({ resource, range }: TokenBreakdownChartProps) {
  const { t } = useTranslation();
  const period = resource.data?.bucket ?? 'hour';
  const data = useMemo(() => {
    const items = new Map(
      (resource.data?.items ?? []).map((item) => [parseTimestampMs(item.bucket), item.tokens])
    );
    const timestamps = bucketTimeline(items.keys(), period, range, resource.data?.truncated);
    return {
      timestamps,
      datasets: fields.map((field) => ({
        label: t('usage_stats.' + field),
        data: timestamps.map((time) => {
          const tokens = items.get(time);
          return Math.max(
            0,
            Number(tokens?.[field]) || 0,
            field === 'cached_tokens' ? Number(tokens?.cache_tokens) || 0 : 0
          );
        }),
      })),
    };
  }, [period, range, resource.data, t]);

  return (
    <>
      {resource.data?.truncated && (
        <p className={styles.costNotice}>{t('usage_stats.result_truncated')}</p>
      )}
      <UsageChart
        title={t('usage_stats.token_breakdown')}
        data={data}
        period={period}
        range={range}
      />
    </>
  );
}
