import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useThemeStore } from '@/stores';
import type { CodexAnalyticsSeriesDataset, CodexAnalyticsViewModel } from '@/types';
import {
  buildBarData,
  buildChartMinWidth,
  buildLineData,
  buildStackedBarOptions,
  buildStackedLineOptions,
} from './analyticsCharts';

const SURFACE_METRIC_STORAGE_KEY = 'cli-proxy-codex-analytics-surface-metric-v1';
const MODEL_METRIC_STORAGE_KEY = 'cli-proxy-codex-analytics-model-metric-v1';
const SURFACE_METRICS = ['credits', 'tokens', 'turns', 'threads', 'percent'] as const;
const MODEL_METRICS = ['percent', 'credits', 'turns', 'threads'] as const;
type SurfaceMetric = (typeof SURFACE_METRICS)[number];
type ModelMetric = (typeof MODEL_METRICS)[number];

const SURFACE_FIELDS = {
  credits: 'clientCreditSeries',
  tokens: 'clientTokenSeries',
  turns: 'clientTurnSeries',
  threads: 'clientThreadSeries',
  percent: 'surfacePercentSeries',
} as const satisfies Record<SurfaceMetric, keyof CodexAnalyticsViewModel>;

const MODEL_FIELDS = {
  credits: 'modelActualCreditSeries',
  turns: 'modelTurnSeries',
  threads: 'modelThreadSeries',
  percent: 'modelPercentSeries',
} as const satisfies Record<ModelMetric, keyof CodexAnalyticsViewModel>;

const EMPTY_SERIES: CodexAnalyticsSeriesDataset[] = [];
const EMPTY_LABELS: string[] = [];

const getStoredChoice = <T extends string>(
  key: string,
  allowedValues: readonly T[],
  fallback: T
): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw && allowedValues.includes(raw as T) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
};

const storeChoice = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore unavailable localStorage.
  }
};

function useMetric<T extends string>(
  storageKey: string,
  metrics: readonly T[],
  fallback: T,
  t: TFunction
) {
  const [value, onChange] = useState<T>(() => getStoredChoice(storageKey, metrics, fallback));
  const options = useMemo(
    () => metrics.map((value) => ({ value, label: t(`codex_analytics.metric_${value}`) })),
    [metrics, t]
  );
  useEffect(() => {
    storeChoice(storageKey, value);
  }, [storageKey, value]);
  return { value, options, onChange };
}

function useSeriesSelection(series: CodexAnalyticsSeriesDataset[]) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const visible = useMemo(() => {
    if (activeKey === null) return series;
    const matches = series.filter((item) => item.key === activeKey);
    if (!matches.length) return null;
    return activeKey ? matches : series;
  }, [activeKey, series]);
  // Discard a missing selection before passing the new series to Chart.js.
  if (visible === null) setActiveKey(null);
  const onToggle = useCallback(
    (key: string) => setActiveKey((current) => (current === key ? null : key)),
    []
  );
  return { visible: visible ?? series, activeKey, onToggle };
}

type ChartDisplay = {
  labels: string[];
  isMobile: boolean;
  isDark: boolean;
};

function useBarChart(
  series: CodexAnalyticsSeriesDataset[],
  stack: 'surface' | 'tokens',
  { labels, isDark, isMobile }: ChartDisplay,
  valueSuffix: string
) {
  const { visible, activeKey, onToggle } = useSeriesSelection(series);
  const data = useMemo(() => buildBarData(labels, visible, stack), [labels, visible, stack]);
  const options = useMemo(
    () => buildStackedBarOptions({ labels, isDark, isMobile, valueSuffix }),
    [labels, isDark, isMobile, valueSuffix]
  );
  return { kind: 'bar' as const, series, activeKey, onToggle, data, options };
}

function useLineChart(
  series: CodexAnalyticsSeriesDataset[],
  kind: 'model' | 'invocations',
  { labels, isMobile }: ChartDisplay,
  options: ReturnType<typeof buildStackedLineOptions>
) {
  const { visible, activeKey, onToggle } = useSeriesSelection(series);
  const data = useMemo(
    () => buildLineData(labels, visible, kind, isMobile),
    [labels, visible, kind, isMobile]
  );
  return { kind: 'line' as const, series, activeKey, onToggle, data, options };
}

export type AnalyticsChart = ReturnType<typeof useBarChart> | ReturnType<typeof useLineChart>;

// Check all available metrics, including those hidden by the current selection.
function hasTrends(data: CodexAnalyticsViewModel) {
  return (
    SURFACE_METRICS.some((metric) => data[SURFACE_FIELDS[metric]].length > 0) ||
    MODEL_METRICS.some((metric) => data[MODEL_FIELDS[metric]].length > 0) ||
    (data.tokenBreakdownSeries?.length ?? 0) > 0 ||
    data.skillInvocationSeries.length > 0 ||
    data.pluginInvocationSeries.length > 0
  );
}

// The page keeps the selections mounted when a different date range temporarily hides the report.
export function useAnalyticsCharts(data: CodexAnalyticsViewModel | null, t: TFunction) {
  const isMobile = useMediaQuery('(max-width: 768px)');
  const isDark = useThemeStore((state) => state.resolvedTheme) === 'dark';
  const labels = data?.labels ?? EMPTY_LABELS;
  const display = { labels, isMobile, isDark };
  const surfaceMetric = useMetric(SURFACE_METRIC_STORAGE_KEY, SURFACE_METRICS, 'credits', t);
  const modelMetric = useMetric(MODEL_METRIC_STORAGE_KEY, MODEL_METRICS, 'turns', t);
  const tokenBreakdownSeries = useMemo(
    () =>
      (data?.tokenBreakdownSeries ?? []).map((series) => ({
        ...series,
        label: t(`codex_analytics.${series.key}`),
      })),
    [data?.tokenBreakdownSeries, t]
  );
  const surfaceSeries = data?.[SURFACE_FIELDS[surfaceMetric.value]] ?? EMPTY_SERIES;
  const modelSeries = data?.[MODEL_FIELDS[modelMetric.value]] ?? EMPTY_SERIES;

  const suffixes = useMemo(() => {
    const count = t('codex_analytics.count_suffix');
    return {
      percent: '%',
      credits: t('codex_analytics.credits_suffix'),
      tokens: t('codex_analytics.tokens_suffix'),
      turns: count,
      threads: count,
    };
  }, [t]);
  const countSuffix = suffixes.turns;
  const modelSuffix = suffixes[modelMetric.value];
  const countOptions = useMemo(
    () => buildStackedLineOptions({ labels, isDark, isMobile, valueSuffix: countSuffix }),
    [labels, isDark, isMobile, countSuffix]
  );
  const modelOptions = useMemo(
    () =>
      modelSuffix === countSuffix
        ? countOptions
        : buildStackedLineOptions({ labels, isDark, isMobile, valueSuffix: modelSuffix }),
    [labels, isDark, isMobile, countSuffix, countOptions, modelSuffix]
  );

  const surface = useBarChart(surfaceSeries, 'surface', display, suffixes[surfaceMetric.value]);
  const model = useLineChart(modelSeries, 'model', display, modelOptions);
  const tokens = useBarChart(tokenBreakdownSeries, 'tokens', display, suffixes.tokens);
  const skills = useLineChart(
    data?.skillInvocationSeries ?? EMPTY_SERIES,
    'invocations',
    display,
    countOptions
  );
  const plugins = useLineChart(
    data?.pluginInvocationSeries ?? EMPTY_SERIES,
    'invocations',
    display,
    countOptions
  );

  return {
    surfaceMetric,
    modelMetric,
    surface,
    model,
    tokens,
    skills,
    plugins,
    minWidth: buildChartMinWidth(labels.length, isMobile),
    hasTrends: !!data && hasTrends(data),
  };
}
