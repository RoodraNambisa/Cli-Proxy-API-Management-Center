import { useTranslation } from 'react-i18next';
import type { UsagePerformance } from '@/types/usage';
import { formatTps, tpsCalculation } from '@/utils/usage/throughput';

export function AverageTps({ performance }: { performance?: UsagePerformance }) {
  const { t, i18n } = useTranslation();
  const value = formatTps(performance?.tps, i18n.language);
  if (value === '—') return <>—</>;
  const count = performance?.tps_samples;
  const title = [
    count && t('throughput.samples', { count }),
    tpsCalculation(
      performance?.tps_output_tokens,
      performance?.tps_duration_ms,
      i18n.language,
      performance?.tps
    ),
    t('throughput.hint'),
  ]
    .filter(Boolean)
    .join(' · ');
  return <span title={title}>{value}</span>;
}
