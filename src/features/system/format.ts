export const formatBytes = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
};

export const formatDurationNanos = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '0 ms';
  const milliseconds = value / 1_000_000;
  if (milliseconds < 1) return `${Math.round(value / 1000)} μs`;
  if (milliseconds < 1000) return `${milliseconds.toFixed(milliseconds < 10 ? 2 : 1)} ms`;
  const seconds = milliseconds / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
  const minutes = seconds / 60;
  return `${minutes.toFixed(minutes < 10 ? 2 : 1)} min`;
};

export const formatDurationMilliseconds = (value: number): string =>
  formatDurationNanos(value * 1_000_000);

export const formatPercent = (value: number): string =>
  Number.isFinite(value) ? `${value.toFixed(value >= 10 ? 1 : 2)}%` : '-';

export const formatBytesPerSecond = (value: number): string =>
  Number.isFinite(value) && value >= 0 ? `${formatBytes(value)}/s` : '-';

export const formatCyclesPerSecond = (value: number): string =>
  Number.isFinite(value) && value >= 0 ? `${value.toFixed(value >= 10 ? 1 : 2)}/s` : '-';

export const metricUtilizationPercent = (current: number, limit: number): number | null => {
  if (!Number.isFinite(current) || !Number.isFinite(limit) || current < 0 || limit <= 0) {
    return null;
  }
  const percent = (current / limit) * 100;
  return Number.isFinite(percent) ? percent : null;
};

export const formatMetricUtilization = (value: number | null): string =>
  value === null ? '-' : `${value.toFixed(value >= 10 ? 0 : 1)}%`;

export const metricPressureState = (
  value: number | null,
  available: boolean
): 'unavailable' | 'normal' | 'warning' | 'critical' => {
  if (!available || value === null) return 'unavailable';
  if (value >= 90) return 'critical';
  if (value >= 80) return 'warning';
  return 'normal';
};

export const getErrorStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== 'object') return undefined;
  const direct = (error as { status?: unknown }).status;
  if (typeof direct === 'number') return direct;
  const response = (error as { response?: { status?: unknown } }).response;
  return typeof response?.status === 'number' ? response.status : undefined;
};

export function formatDate(value: string | null | undefined, locale: string) {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString(locale);
}

export function errorText(error: unknown, fallback = '') {
  return (
    (error instanceof Error ? error.message : typeof error === 'string' ? error : '') || fallback
  );
}
