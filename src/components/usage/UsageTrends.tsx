import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconSlidersHorizontal } from '@/components/ui/icons';
import { useChartData } from './hooks/useChartData';
import type { UseUsageDataReturn } from './hooks/useUsageData';
import { StatCards, type TrendMetric } from './StatCards';
import { ChartLineSelector } from './ChartLineSelector';
import { TokenBreakdownChart } from './TokenBreakdownChart';
import { CostTrendChart } from './CostTrendChart';
import { UsageChart } from './UsageChart';
import styles from '@/styles/views/UsagePage.module.scss';

type Props = Pick<
  UseUsageDataReturn,
  'summaryResource' | 'costsResource' | 'tokensResource' | 'querySnapshot'
> & {
  active: boolean;
  chartLines: string[];
  modelNames: string[];
  onLines: (lines: string[]) => void;
  onPrices: () => void;
  onRetry: () => void;
};

export function UsageTrends({
  active,
  chartLines,
  modelNames,
  onLines,
  onPrices,
  onRetry,
  summaryResource,
  costsResource,
  tokensResource,
  querySnapshot,
}: Props) {
  const { t } = useTranslation();
  const [metric, setMetric] = useState<TrendMetric>('requests');
  const [compare, setCompare] = useState(false);
  const [breakdown, setBreakdown] = useState(false);
  const selectorId = useId();
  const showBreakdown = metric === 'tokens' && breakdown;
  const byModel = !showBreakdown && metric !== 'cost';
  const { range, aggregateBucket } = querySnapshot;
  const chart = useChartData({
    chartLines,
    range,
    defaultPeriod: aggregateBucket,
    metric: metric === 'tokens' ? 'tokens' : 'requests',
    availabilityStatus: active && byModel ? summaryResource.status : 'idle',
  });
  const displayData = useMemo(
    () => ({
      ...chart.data,
      datasets: chart.data.datasets.map((dataset) =>
        dataset.label === 'all' ? { ...dataset, label: t('usage_workspace.all_models') } : dataset
      ),
    }),
    [chart.data, t]
  );
  if (!active || summaryResource.status !== 'ready' || !summaryResource.data) return null;

  const period = !byModel
    ? aggregateBucket
    : metric === 'requests'
      ? chart.requestsPeriod
      : chart.tokensPeriod;
  const setPeriod = metric === 'requests' ? chart.setRequestsPeriod : chart.setTokensPeriod;
  const resource = metric === 'cost' ? costsResource : showBreakdown ? tokensResource : chart;
  const title =
    metric === 'requests'
      ? t('usage_stats.requests_trend')
      : metric === 'cost'
        ? t('usage_stats.cost_trend')
        : t(showBreakdown ? 'usage_stats.token_breakdown' : 'usage_stats.tokens_trend');
  const tokens = tokensResource.status === 'ready' ? tokensResource.data?.tokens : null;
  const unavailable = resource.status === 'unsupported' || resource.status === 'disabled';
  const status =
    resource.status === 'loading' || resource.status === 'idle'
      ? t('common.loading')
      : resource.status === 'error'
        ? resource.error || t('usage_stats.state_error')
        : unavailable
          ? t('usage_stats.state_unsupported')
          : '';

  return (
    <>
      <StatCards
        usage={summaryResource.data}
        tokensResource={tokensResource}
        costsResource={costsResource}
        metric={metric}
        onSelect={setMetric}
      />
      <div className={styles.trend}>
        <div className={styles.chartControls}>
          <h3>{title}</h3>
          {metric === 'tokens' && (
            <button
              type="button"
              className={styles.subAction}
              aria-pressed={showBreakdown}
              onClick={() => setBreakdown(!breakdown)}
            >
              {t(showBreakdown ? 'usage_workspace.by_model' : 'usage_stats.token_breakdown')}
            </button>
          )}
          {byModel && (
            <button
              type="button"
              className={styles.subAction}
              aria-expanded={compare}
              aria-controls={selectorId}
              onClick={() => setCompare(!compare)}
            >
              <IconSlidersHorizontal size={15} aria-hidden="true" />
              {t('usage_workspace.compare')}
              {chartLines.length > 1 && ' (' + chartLines.length + ')'}
            </button>
          )}
          {byModel ? (
            <div className={styles.segment} role="group" aria-label={t('usage_workspace.bucket')}>
              {(['hour', 'day'] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={period === value}
                  onClick={() => setPeriod(value)}
                >
                  {t('usage_stats.by_' + value)}
                  {value === 'day' && ' UTC'}
                </button>
              ))}
            </div>
          ) : (
            <span>
              {t('usage_stats.by_' + period)}
              {period === 'day' && ' UTC'}
            </span>
          )}
        </div>
        {byModel && (
          <div id={selectorId} hidden={!compare}>
            {compare && (
              <ChartLineSelector
                chartLines={chartLines}
                modelNames={modelNames}
                onChange={onLines}
              />
            )}
          </div>
        )}
        {metric === 'tokens' && tokens && (
          <div className={styles.costSummaryRow}>
            <span>
              {t('usage_stats.cached_tokens')}{' '}
              {Math.max(tokens.cached_tokens ?? 0, tokens.cache_tokens ?? 0).toLocaleString()}
            </span>
            <span>
              {t('usage_stats.cache_creation_tokens')}{' '}
              {(tokens.cache_creation_tokens ?? 0).toLocaleString()}
            </span>
            <span>
              {t('usage_stats.reasoning_tokens')} {(tokens.reasoning_tokens ?? 0).toLocaleString()}
            </span>
          </div>
        )}
        {status ? (
          <div role="status" className={styles.hint}>
            {status}
            {resource.status === 'error' && (
              <Button size="sm" variant="secondary" onClick={byModel ? chart.retry : onRetry}>
                {t('usage_workspace.retry')}
              </Button>
            )}
          </div>
        ) : metric === 'cost' ? (
          <CostTrendChart resource={costsResource} range={range} onPrices={onPrices} />
        ) : showBreakdown ? (
          <TokenBreakdownChart resource={tokensResource} range={range} />
        ) : (
          <>
            {chart.truncated && (
              <p className={styles.costNotice}>{t('usage_stats.result_truncated')}</p>
            )}
            <UsageChart title={title} period={period} range={range} data={displayData} />
          </>
        )}
      </div>
    </>
  );
}
