import { useMemo } from 'react';
import type { UsageRatesResponse } from '@/types';
import { parseTimestampMs } from '@/utils/timestamp';

export function useSparklines(rates: UsageRatesResponse | null, locale: string) {
  return useMemo(() => {
    const items = (rates?.items ?? []).filter((item) =>
      Number.isFinite(parseTimestampMs(item.bucket))
    );
    const timestamps = items.map((item) => parseTimestampMs(item.bucket));
    const time = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const labels = timestamps.map((timestamp) => time.format(timestamp));
    // Each bucket is a single minute. Older servers only return the raw counts.
    const series = (key: 'rpm' | 'tpm', fallback: 'requests' | 'total_tokens') => ({
      timestamps,
      datasets: [
        {
          label: key.toUpperCase(),
          data: items.map((item) => Math.max(0, Number(item[key] ?? item[fallback]) || 0)),
        },
      ],
    });
    return { labels, rpm: series('rpm', 'requests'), tpm: series('tpm', 'total_tokens') };
  }, [locale, rates]);
}
