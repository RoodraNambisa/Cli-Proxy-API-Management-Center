import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { IconInfo } from '@/components/ui/icons';
import type { CodexAnalyticsSeriesDataset, CodexAnalyticsViewModel } from '@/types';
import { formatNumber } from './analyticsCharts';
import { SegmentedControl } from './SegmentedControl';
import type { AnalyticsChart, useAnalyticsCharts } from './useAnalyticsCharts';
import styles from '@/styles/views/CodexAnalyticsPage.module.scss';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
  Filler
);

const USD_PER_CREDIT = 0.04;
const formatCredits = (value: number): string =>
  formatNumber(value, { maximumFractionDigits: value >= 100 ? 0 : 2 });

const formatUsd = (value: number): string =>
  new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value);

function AnalyticsSummary({ totals }: { totals: CodexAnalyticsViewModel['totals'] }) {
  const { t } = useTranslation();
  const summaryCards = [
    {
      key: 'credits',
      label: t('codex_analytics.summary_credits'),
      value: formatCredits(totals.credits),
      detail: t('codex_analytics.summary_credits_usd', {
        amount: formatUsd(totals.credits * USD_PER_CREDIT),
      }),
      footnote: t('codex_analytics.summary_credits_rate'),
    },
    { key: 'turns', label: t('codex_analytics.summary_turns'), value: formatNumber(totals.turns) },
    {
      key: 'threads',
      label: t('codex_analytics.summary_threads'),
      value: formatNumber(totals.threads),
    },
    {
      key: 'tokens',
      label: t('codex_analytics.summary_tokens'),
      value: formatNumber(totals.textTotalTokens),
    },
  ];
  return (
    <dl className={styles.summaryGrid}>
      {summaryCards.map((card) => (
        <div className={styles.summaryItem} key={card.key}>
          <dt>{card.label}</dt>
          <dd className={styles.summaryValue}>{card.value}</dd>
          {card.detail && (
            <dd className={styles.summaryDetail}>
              <span>{card.detail}</span>
              <span>{card.footnote}</span>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function SeriesLegend({
  series,
  activeKey,
  onToggle,
}: {
  series: CodexAnalyticsSeriesDataset[];
  activeKey: string | null;
  onToggle: (key: string) => void;
}) {
  return (
    <div className={styles.chartLegend}>
      {series.map((item) => {
        const isActive = activeKey === item.key;
        const isMuted = Boolean(activeKey) && !isActive;
        const title = item.description ? `${item.label} (${item.description})` : item.label;
        return (
          <button
            type="button"
            className={[
              styles.legendItem,
              isActive ? styles.legendItemActive : '',
              isMuted ? styles.legendItemMuted : '',
            ]
              .filter(Boolean)
              .join(' ')}
            key={item.key}
            title={title}
            aria-pressed={isActive}
            onClick={() => onToggle(item.key)}
          >
            <span className={styles.legendDot} style={{ backgroundColor: item.color }} />
            <span className={styles.legendLabel}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function ChartFrame({
  title,
  description,
  action,
  chart,
  minWidth,
  emptyMessage,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  chart: AnalyticsChart;
  minWidth?: string;
  emptyMessage?: string;
}) {
  const { series, activeKey, onToggle } = chart;
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const [showInfo, setShowInfo] = useState(false);

  return (
    <section className={styles.chart} aria-labelledby={titleId}>
      <div className={styles.chartHeader}>
        <div className={styles.chartTitle}>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={`${title} · ${t('common.info')}`}
            aria-controls={descriptionId}
            aria-expanded={showInfo}
            title={t('common.info')}
            onClick={() => setShowInfo((open) => !open)}
          >
            <IconInfo size={15} aria-hidden />
          </button>
        </div>
        {action}
      </div>
      <p id={descriptionId} className={styles.description} hidden={!showInfo}>
        {description}
      </p>
      {series.length ? (
        <>
          <SeriesLegend series={series} activeKey={activeKey} onToggle={onToggle} />
          <div className={styles.chartScroller} tabIndex={minWidth ? 0 : undefined}>
            <div className={styles.chartCanvas} style={{ minWidth }}>
              {chart.kind === 'bar' ? (
                <Bar aria-label={title} data={chart.data} options={chart.options} />
              ) : (
                <Line aria-label={title} data={chart.data} options={chart.options} />
              )}
            </div>
          </div>
        </>
      ) : (
        <p className={styles.chartEmpty}>{emptyMessage ?? t('codex_analytics.no_data')}</p>
      )}
    </section>
  );
}

type ReportProps = {
  totals: CodexAnalyticsViewModel['totals'];
  loading: boolean;
  charts: ReturnType<typeof useAnalyticsCharts>;
};

export function CodexAnalyticsReport({ totals, loading, charts }: ReportProps) {
  const { t } = useTranslation();
  const {
    surfaceMetric,
    modelMetric,
    surface,
    model,
    tokens,
    skills,
    plugins,
    minWidth,
    hasTrends,
  } = charts;
  const modelActualCreditsEmpty =
    modelMetric.value === 'credits' && !model.series.length
      ? t('codex_analytics.model_actual_credits_empty')
      : undefined;
  return (
    <div className={styles.report} aria-busy={loading}>
      <AnalyticsSummary totals={totals} />
      {!hasTrends ? (
        <p className={styles.noTrends} role="status">
          {t('codex_analytics.no_data')}
        </p>
      ) : (
        <>
          <ChartFrame
            title={t('codex_analytics.surface_usage')}
            description={t(`codex_analytics.surface_metric_${surfaceMetric.value}_unit`)}
            chart={surface}
            minWidth={minWidth}
            action={
              <SegmentedControl
                {...surfaceMetric}
                ariaLabel={t('codex_analytics.surface_metric_label')}
              />
            }
          />
          <ChartFrame
            title={t('codex_analytics.model_usage')}
            description={t(`codex_analytics.model_metric_${modelMetric.value}_unit`)}
            chart={model}
            minWidth={minWidth}
            emptyMessage={modelActualCreditsEmpty}
            action={
              <SegmentedControl
                {...modelMetric}
                ariaLabel={t('codex_analytics.model_metric_label')}
              />
            }
          />
          <ChartFrame
            title={t('codex_analytics.token_breakdown')}
            description={t('codex_analytics.token_breakdown_unit')}
            chart={tokens}
            minWidth={minWidth}
          />
          <ChartFrame
            title={t('codex_analytics.skills_used')}
            description={t('codex_analytics.skills_used_unit')}
            chart={skills}
            minWidth={minWidth}
          />
          <ChartFrame
            title={t('codex_analytics.plugins_calls')}
            description={t('codex_analytics.plugins_calls_unit')}
            chart={plugins}
            minWidth={minWidth}
            emptyMessage={t('codex_analytics.no_plugin_data')}
          />
        </>
      )}
    </div>
  );
}
