import { useTranslation } from 'react-i18next';
import type { UsageCostsResponse } from '@/types';
import { parseTimestamp } from '@/utils/timestamp';
import { hasMediaCostGap } from '@/utils/usage/costs';
import type { UsageResource } from './hooks/useUsageData';
import styles from '@/styles/views/UsagePage.module.scss';

export function CostScopeNotice({ resource }: { resource: UsageResource<UsageCostsResponse> }) {
  const { t, i18n } = useTranslation();
  if (resource.status === 'unsupported' || resource.status === 'error') {
    return (
      <p role="status" className={styles.costNotice}>
        {t('usage_workspace.cost')} ·{' '}
        {t(
          resource.status === 'unsupported'
            ? 'usage_stats.state_unsupported'
            : 'usage_stats.state_error'
        )}
      </p>
    );
  }
  if (resource.status !== 'ready' && resource.status !== 'empty') return null;
  const costs = resource.data;
  const media = costs?.by_model?.some((item) => item.media_status);
  const textEstimate =
    costs?.coverage?.estimated &&
    (!media || costs.by_model?.some((item) => !item.media_status && item.estimated));
  if (!costs || (!costs.truncated && !costs.coverage?.estimated && !media)) return null;

  const from = parseTimestamp(costs.from);
  const to = parseTimestamp(costs.to);
  const date = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });
  return (
    <p role="status" className={styles.costNotice}>
      {costs.truncated && (
        <span>
          {from && to && from < to
            ? t('usage_workspace.cost_window', { from: date.format(from), to: date.format(to) })
            : t('usage_workspace.cost_truncated')}
        </span>
      )}{' '}
      {textEstimate && <span>{t('usage_workspace.estimated_hint')}</span>}{' '}
      {media && <span>{t('usage_stats.media_billing.estimate_hint')}</span>}{' '}
      {hasMediaCostGap(costs) && <span>{t('usage_stats.media_billing.cost_hint')}</span>}
    </p>
  );
}
