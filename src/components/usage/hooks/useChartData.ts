import { useEffect, useMemo, useState } from 'react';
import { usageApi } from '@/services/api/usage';
import { buildChartDataFromSeries, buildUsageRangeKey } from '@/utils/usage';
import type { UsageAggregateBucket, UsageRangeQuery, UsageSeriesResponse } from '@/types';
import type { TrendData } from '@/utils/usage/trend';
import type { UsageResourceStatus } from './useUsageData';

type Period = UsageAggregateBucket;

export interface UseChartDataOptions {
  chartLines: string[];
  range: UsageRangeQuery;
  availabilityStatus: UsageResourceStatus;
  availabilityError?: string;
  defaultPeriod?: Period;
  metric?: 'requests' | 'tokens';
}

export interface UseChartDataReturn {
  requestsPeriod: Period;
  setRequestsPeriod: (period: Period) => void;
  tokensPeriod: Period;
  setTokensPeriod: (period: Period) => void;
  data: TrendData;
  truncated: boolean;
  status: UsageResourceStatus;
  error: string;
  retry: () => void;
}

type SeriesCache = {
  key: string;
  data: Partial<Record<Period, UsageSeriesResponse>>;
};

export function useChartData({
  chartLines,
  range,
  availabilityStatus,
  availabilityError = '',
  defaultPeriod = 'day',
  metric = 'requests',
}: UseChartDataOptions): UseChartDataReturn {
  const [requestBucket, setRequestsPeriod] = useState<Period>();
  const requestsPeriod = requestBucket ?? defaultPeriod;
  const [tokenBucket, setTokensPeriod] = useState<Period>();
  const tokensPeriod = tokenBucket ?? defaultPeriod;
  const period = metric === 'requests' ? requestsPeriod : tokensPeriod;
  const [cache, setCache] = useState<SeriesCache>({ key: '', data: {} });
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const key = buildUsageRangeKey(range);
  const { from, to } = range;
  const requestKey = `${key}:${period}`;
  const series = cache.key === key ? cache.data[period] : undefined;
  const failed = failure?.key === requestKey;
  const enabled = availabilityStatus === 'ready' && !unsupported && !failed && !series;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void usageApi
      .getUsageSeries(
        { from, to, bucket: period, group_by: 'model' },
        { signal: controller.signal }
      )
      .then((response) => {
        if (controller.signal.aborted) return;
        setCache((previous) => ({
          key,
          data: { ...(previous.key === key ? previous.data : {}), [period]: response },
        }));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (Number((error as { status?: number })?.status) === 404) {
          setUnsupported(true);
        } else {
          setFailure({ key: requestKey, message: error instanceof Error ? error.message : '' });
        }
      });
    return () => controller.abort();
  }, [enabled, from, key, period, requestKey, to]);

  const data = useMemo(
    () => buildChartDataFromSeries(series, period, metric, chartLines, { from, to }),
    [series, period, metric, chartLines, from, to]
  );
  const status =
    availabilityStatus !== 'ready'
      ? availabilityStatus
      : unsupported
        ? 'unsupported'
        : failed
          ? 'error'
          : !series
            ? 'loading'
            : data.timestamps.length
              ? 'ready'
              : 'empty';

  return {
    requestsPeriod,
    setRequestsPeriod,
    tokensPeriod,
    setTokensPeriod,
    data,
    truncated: series?.truncated === true,
    status,
    error: failed ? failure.message : availabilityError,
    retry: () => setFailure(null),
  };
}
