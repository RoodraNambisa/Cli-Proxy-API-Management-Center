import type { UsageAggregateBucket, UsageMoney, UsageRangeQuery } from '@/types';
import { parseTimestampMs } from '@/utils/timestamp';

export type TrendData<Value extends number | null = number> = {
  timestamps: number[];
  datasets: { label: string; data: Value[] }[];
};

export const sameLocalDay = (start: Date, end: Date) =>
  start.getFullYear() === end.getFullYear() &&
  start.getMonth() === end.getMonth() &&
  start.getDate() === end.getDate();

export const bucketSize = (period: UsageAggregateBucket) =>
  period === 'day' ? 86_400_000 : 3_600_000;

// The series API omits inactive buckets and aligns days to midnight UTC.
// Keep timestamps numeric until display so year boundaries and repeated hours stay distinct.
export function bucketTimeline(
  timestamps: Iterable<number>,
  period: UsageAggregateBucket,
  range?: UsageRangeQuery,
  truncated = false
): number[] {
  const sorted = [...new Set(timestamps)].filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return [];
  const step = bucketSize(period);
  const from = parseTimestampMs(range?.from);
  const to = parseTimestampMs(range?.to);
  // All time uses the Unix epoch as a sentinel. Avoid padding decades of empty history.
  const pad = !truncated && from > 0 && to > from;
  const first = pad ? Math.floor(from / step) * step : sorted[0];
  const last = pad ? Math.floor((to - 1) / step) * step : sorted[sorted.length - 1];
  const length = (last - first) / step + 1;
  if (!Number.isInteger(length) || length > 10_000 || length < 1) return sorted;
  return Array.from({ length }, (_, index) => first + index * step);
}

export function readUsdAmount(cost?: UsageMoney) {
  if (cost?.currency && cost.currency.toUpperCase() !== 'USD') return null;
  if (cost?.amount_micros != null && Number.isFinite(Number(cost.amount_micros))) {
    return Number(cost.amount_micros) / 1_000_000;
  }
  return cost?.amount != null && Number.isFinite(Number(cost.amount)) ? Number(cost.amount) : null;
}

export function usdAmount(cost?: UsageMoney) {
  return readUsdAmount(cost) ?? 0;
}

export function formatCost(value: number, locale: string, maximumFractionDigits = 6) {
  return value.toLocaleString(locale, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits,
  });
}

export function formatCoverage(value?: number | null) {
  return value != null && Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—';
}
