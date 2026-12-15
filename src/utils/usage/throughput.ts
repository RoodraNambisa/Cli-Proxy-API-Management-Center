import type { UsagePerformance } from '@/types/usage';

export function getTps({ performance }: { performance?: UsagePerformance }) {
  const value = performance?.tps ?? 0;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function makeFormats(locale?: string) {
  return {
    locale,
    speed: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
    quantity: new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }),
  };
}

let cached: ReturnType<typeof makeFormats> | undefined;

function formats(locale?: string) {
  if (!cached || locale !== cached.locale) cached = makeFormats(locale);
  return cached;
}

export function formatTps(value: unknown, locale?: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '—';
  const { speed } = formats(locale);
  return value < 0.01 ? '<' + speed.format(0.01) : speed.format(value);
}

// Display the exact seconds used for the calculation, even below one second.
export function tpsCalculation(
  output?: number,
  durationMs?: number | null,
  locale?: string,
  tps?: number
) {
  if (!output || !durationMs || output <= 0 || durationMs <= 0) return '';
  // Do not imply a formula if an older or third-party server reports a different rate.
  if (tps !== undefined && (output * 1000) / durationMs !== tps) {
    return '';
  }
  const { quantity } = formats(locale);
  return quantity.format(output) + ' Token ÷ ' + quantity.format(durationMs / 1000) + ' s';
}
