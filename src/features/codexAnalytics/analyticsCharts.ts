import type { ChartOptions, TooltipItem } from 'chart.js';
import type { CodexAnalyticsSeriesDataset } from '@/types';
import { buildChartOptions } from '@/utils/usage/chartConfig';

const hexToRgba = (color: string, alpha: number): string => {
  const normalized = color.replace('#', '');
  if (normalized.length !== 6) return color;
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const formatNumber = (value: number, options?: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat(undefined, options).format(value);

const formatChartNumber = (value: unknown): string => {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return String(value ?? '');
  return formatNumber(numeric, {
    maximumFractionDigits: Math.abs(numeric) >= 10 ? 0 : 2,
  });
};

const formatChartLabel = (
  context: TooltipItem<'line'> | TooltipItem<'bar'>,
  valueSuffix: string
): string => {
  const dataset = context.dataset as { label?: string; description?: string };
  const name = dataset.description
    ? `${dataset.label ?? ''} (${dataset.description})`
    : dataset.label;
  const label = name ? `${name}: ` : '';
  return `${label}${formatChartNumber(context.parsed.y)}${valueSuffix}`;
};

export const buildChartMinWidth = (labelCount: number, isMobile: boolean): string | undefined => {
  if (labelCount <= 14) return undefined;
  return `${Math.min(labelCount * (isMobile ? 40 : 32), 3200)}px`;
};

type ChartSettings = {
  labels: string[];
  isDark: boolean;
  isMobile: boolean;
  valueSuffix?: string;
};

export const buildStackedLineOptions = ({
  labels,
  isDark,
  isMobile,
  valueSuffix = '',
}: ChartSettings): ChartOptions<'line'> => {
  const base = buildChartOptions({ period: 'day', labels, isDark, isMobile });
  const baseTooltip = typeof base.plugins?.tooltip === 'object' ? base.plugins.tooltip : {};
  const baseYScale = base.scales?.y ?? {};
  return {
    ...base,
    plugins: {
      ...base.plugins,
      tooltip: {
        ...baseTooltip,
        callbacks: {
          ...baseTooltip.callbacks,
          label: (context) => formatChartLabel(context, valueSuffix),
        },
      },
    },
    scales: {
      ...base.scales,
      y: {
        ...baseYScale,
        stacked: true,
        beginAtZero: true,
        ticks: {
          ...baseYScale.ticks,
          callback: (value) => `${formatChartNumber(value)}${valueSuffix}`,
        },
      },
    },
  };
};

export const buildStackedBarOptions = ({
  labels,
  isDark,
  isMobile,
  valueSuffix = '',
}: ChartSettings): ChartOptions<'bar'> => {
  const tickFontSize = isMobile ? 10 : 12;
  const maxTickLabelCount = isMobile ? 6 : 10;
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(17, 24, 39, 0.06)';
  const axisBorderColor = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(17, 24, 39, 0.10)';
  const tickColor = isDark ? 'rgba(255, 255, 255, 0.72)' : 'rgba(17, 24, 39, 0.72)';
  const tooltipBg = isDark ? 'rgba(17, 24, 39, 0.92)' : 'rgba(255, 255, 255, 0.98)';
  const tooltipTitle = isDark ? '#ffffff' : '#111827';
  const tooltipBody = isDark ? 'rgba(255, 255, 255, 0.86)' : '#374151';
  const tooltipBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(17, 24, 39, 0.10)';

  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: tooltipBg,
        titleColor: tooltipTitle,
        bodyColor: tooltipBody,
        borderColor: tooltipBorder,
        borderWidth: 1,
        padding: 10,
        displayColors: true,
        callbacks: {
          label: (context) => formatChartLabel(context, valueSuffix),
        },
      },
    },
    scales: {
      x: {
        stacked: true,
        grid: { color: gridColor, drawTicks: false },
        border: { color: axisBorderColor },
        ticks: {
          color: tickColor,
          font: { size: tickFontSize },
          autoSkip: true,
          maxRotation: isMobile ? 0 : 45,
          maxTicksLimit: maxTickLabelCount,
          callback: (value) => {
            const index = typeof value === 'number' ? value : Number(value);
            const raw = Number.isFinite(index) && labels[index] ? labels[index] : String(value);
            if (!isMobile) return raw;
            const parts = raw.split('-');
            return parts.length === 3 ? `${parts[1]}-${parts[2]}` : raw;
          },
        },
      },
      y: {
        stacked: true,
        beginAtZero: true,
        grid: { color: gridColor },
        border: { color: axisBorderColor },
        ticks: {
          color: tickColor,
          font: { size: tickFontSize },
          callback: (value) => `${formatChartNumber(value)}${valueSuffix}`,
        },
      },
    },
  };
};

export function buildBarData(
  labels: string[],
  series: CodexAnalyticsSeriesDataset[],
  stack: 'surface' | 'tokens'
) {
  const alpha = stack === 'surface' ? 0.82 : 0.76;
  return {
    labels,
    datasets: series.map((item) => ({
      label: item.label,
      description: item.description,
      data: item.values,
      stack,
      backgroundColor: hexToRgba(item.color, alpha),
      borderColor: item.color,
      borderWidth: 1,
      borderRadius: 3,
      maxBarThickness: 32,
    })),
  };
}

export function buildLineData(
  labels: string[],
  series: CodexAnalyticsSeriesDataset[],
  kind: 'model' | 'invocations',
  isMobile: boolean
) {
  const alpha = kind === 'model' ? 0.18 : 0.16;
  return {
    labels,
    datasets: series.map((item) => ({
      label: item.label,
      description: item.description,
      data: item.values,
      borderColor: item.color,
      backgroundColor: hexToRgba(item.color, alpha),
      fill: true,
      tension: 0.35,
      pointRadius: isMobile ? 0 : 2,
    })),
  };
}
