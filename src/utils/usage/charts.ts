import type { ScriptableContext } from 'chart.js';
import { buildHourlySeriesByModel, buildDailySeriesByModel } from './timeSeries';
import { isRecord } from './records';
import type { UsageRangeQuery } from './types';
import { type TrendData, bucketTimeline } from './trend';
import { parseTimestampMs } from '../timestamp';

export interface ChartDataset {
  label: string;
  data: number[];
  borderColor: string;
  backgroundColor:
    | string
    | CanvasGradient
    | ((context: ScriptableContext<'line'>) => string | CanvasGradient);
  pointBackgroundColor?: string;
  pointBorderColor?: string;
  fill: boolean;
  tension: number;
}

export interface ChartData {
  labels: string[];
  datasets: ChartDataset[];
}

const CHART_COLORS = [
  { borderColor: '#8b8680', backgroundColor: 'rgba(139, 134, 128, 0.15)' },
  { borderColor: '#22c55e', backgroundColor: 'rgba(34, 197, 94, 0.15)' },
  { borderColor: '#f59e0b', backgroundColor: 'rgba(245, 158, 11, 0.15)' },
  { borderColor: '#c65746', backgroundColor: 'rgba(198, 87, 70, 0.15)' },
  { borderColor: '#8b5cf6', backgroundColor: 'rgba(139, 92, 246, 0.15)' },
  { borderColor: '#06b6d4', backgroundColor: 'rgba(6, 182, 212, 0.15)' },
  { borderColor: '#ec4899', backgroundColor: 'rgba(236, 72, 153, 0.15)' },
  { borderColor: '#84cc16', backgroundColor: 'rgba(132, 204, 22, 0.15)' },
  { borderColor: '#f97316', backgroundColor: 'rgba(249, 115, 22, 0.15)' },
];

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const hexToRgb = (hex: string): { r: number; g: number; b: number } | null => {
  const normalized = hex.trim().replace('#', '');
  if (normalized.length !== 6) {
    return null;
  }
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  if (![r, g, b].every((channel) => Number.isFinite(channel))) {
    return null;
  }
  return { r, g, b };
};

const withAlpha = (hex: string, alpha: number) => {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return hex;
  }
  const clamped = clamp(alpha, 0, 1);
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamped})`;
};

const buildAreaGradient = (
  context: ScriptableContext<'line'>,
  baseHex: string,
  fallback: string
) => {
  const chart = context.chart;
  const ctx = chart.ctx;
  const area = chart.chartArea;

  if (!area) {
    return fallback;
  }

  const gradient = ctx.createLinearGradient(0, area.top, 0, area.bottom);
  gradient.addColorStop(0, withAlpha(baseHex, 0.28));
  gradient.addColorStop(0.6, withAlpha(baseHex, 0.12));
  gradient.addColorStop(1, withAlpha(baseHex, 0.02));
  return gradient;
};

/**
 * 构建图表数据
 */
export function buildChartData(
  usageData: unknown,
  period: 'hour' | 'day' = 'day',
  metric: 'requests' | 'tokens' = 'requests',
  selectedModels: string[] = [],
  options: { hourWindowHours?: number } = {}
): ChartData {
  const baseSeries =
    period === 'hour'
      ? buildHourlySeriesByModel(usageData, metric, options.hourWindowHours)
      : buildDailySeriesByModel(usageData, metric);

  const { labels, dataByModel } = baseSeries;

  // Build "All" series as sum of all models
  const getAllSeries = (): number[] => {
    const summed = new Array(labels.length).fill(0);
    dataByModel.forEach((values) => {
      values.forEach((value, idx) => {
        summed[idx] = (summed[idx] || 0) + value;
      });
    });
    return summed;
  };

  // Determine which models to show
  const modelsToShow = selectedModels.length > 0 ? selectedModels : ['all'];

  const datasets: ChartDataset[] = modelsToShow.map((model, index) => {
    const isAll = model === 'all';
    const data = isAll
      ? getAllSeries()
      : dataByModel.get(model) || new Array(labels.length).fill(0);
    const colorIndex = index % CHART_COLORS.length;
    const style = CHART_COLORS[colorIndex];
    const shouldFill = modelsToShow.length === 1 || (isAll && modelsToShow.length > 1);

    return {
      label: isAll ? 'All Models' : model,
      data,
      borderColor: style.borderColor,
      backgroundColor: shouldFill
        ? (ctx) => buildAreaGradient(ctx, style.borderColor, style.backgroundColor)
        : style.backgroundColor,
      pointBackgroundColor: style.borderColor,
      pointBorderColor: style.borderColor,
      fill: shouldFill,
      tension: 0.35,
    };
  });

  return { labels, datasets };
}

const getSeriesItems = (seriesResponse: unknown): Array<Record<string, unknown>> => {
  const record = isRecord(seriesResponse) ? seriesResponse : {};
  const directItems = Array.isArray(record.items)
    ? record.items
    : Array.isArray(record.buckets)
      ? record.buckets
      : [];

  const items: Array<Record<string, unknown>> = [];

  directItems.forEach((item) => {
    if (isRecord(item)) {
      items.push(item);
    }
  });

  if (Array.isArray(record.series)) {
    record.series.forEach((seriesItem) => {
      if (!isRecord(seriesItem)) return;
      const group =
        seriesItem.group ??
        seriesItem.key ??
        seriesItem.name ??
        seriesItem.model ??
        seriesItem.value ??
        seriesItem.label;
      const nestedItems = Array.isArray(seriesItem.items)
        ? seriesItem.items
        : Array.isArray(seriesItem.data)
          ? seriesItem.data
          : Array.isArray(seriesItem.buckets)
            ? seriesItem.buckets
            : [];
      nestedItems.forEach((nestedItem) => {
        if (isRecord(nestedItem)) {
          items.push({ group, ...nestedItem });
        }
      });
    });
  }

  return items;
};

const getSeriesTimestamp = (item: Record<string, unknown>): string => {
  const value =
    item.bucket ??
    item.timestamp ??
    item.time ??
    item.from ??
    item.start ??
    item.created_at ??
    item.date;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
};

const getSeriesGroup = (item: Record<string, unknown>): string => {
  const value =
    item.model ??
    item.group ??
    item.key ??
    item.name ??
    item.value ??
    item.label ??
    item.auth_index ??
    item.api ??
    item.source ??
    'all';
  const text = String(value ?? '').trim();
  return text || 'all';
};

const getSeriesMetricValue = (
  item: Record<string, unknown>,
  metric: 'requests' | 'tokens'
): number => {
  const value =
    metric === 'tokens'
      ? (item.total_tokens ??
        (isRecord(item.tokens) ? item.tokens.total_tokens : item.tokens) ??
        item.token_count ??
        item.totalTokens)
      : (item.total_requests ?? item.requests ?? item.request_count ?? item.count ?? item.total);
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

export function buildChartDataFromSeries(
  seriesResponse: unknown,
  period: 'hour' | 'day' = 'day',
  metric: 'requests' | 'tokens' = 'requests',
  selectedModels: string[] = [],
  range?: Partial<UsageRangeQuery>
): TrendData {
  const models = selectedModels.length ? selectedModels : ['all'];
  const values = new Map(models.map((model) => [model, new Map<number, number>()]));
  const timestamps = new Set<number>();
  const totals = values.get('all');

  for (const item of getSeriesItems(seriesResponse)) {
    const time = parseTimestampMs(getSeriesTimestamp(item));
    if (!Number.isFinite(time)) continue;
    timestamps.add(time);
    const value = getSeriesMetricValue(item, metric);
    if (totals) totals.set(time, (totals.get(time) ?? 0) + value);
    const model = values.get(getSeriesGroup(item));
    if (model && model !== totals) model.set(time, (model.get(time) ?? 0) + value);
  }

  const timeline = bucketTimeline(
    timestamps,
    period,
    range,
    isRecord(seriesResponse) && seriesResponse.truncated === true
  );
  return {
    timestamps: timeline,
    datasets: Array.from(values, ([label, byTime]) => ({
      label,
      data: timeline.map((time) => byTime.get(time) ?? 0),
    })),
  };
}
