import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { UsageAuthCost } from '@/types';
import { formatCost } from '@/utils/usage/trend';
import styles from '@/styles/views/AuthFilesPage.module.scss';

export const CredentialUsageCost = memo(function CredentialUsageCost({
  cost,
  column = false,
}: {
  cost?: UsageAuthCost;
  column?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const amount =
    cost?.currency === 'USD' &&
    (cost.status === 'complete' || cost.status === 'partial') &&
    Number.isSafeInteger(cost.amount_micros) &&
    cost.amount_micros >= 0
      ? cost.amount_micros / 1_000_000
      : null;
  const formatted = amount === null ? null : formatCost(amount, i18n.language);
  const value =
    column && amount !== null && amount >= 1000 ? formatCost(amount, i18n.language, 2) : formatted;
  const partial = formatted !== null && cost?.status === 'partial';

  return (
    <span className={column ? styles.rowCost : styles.costLine}>
      <span className={column ? styles.metricLabel : styles.costLabel}>
        {t('credential_desk.cost')}{' '}
      </span>
      <span className={styles.costValue} data-known={formatted !== null}>
        <span title={formatted ?? undefined}>
          {value ?? (cost ? t('credential_desk.cost_unavailable') : '—')}
        </span>
        {partial && <small>{t('credential_desk.cost_partial')}</small>}
      </span>
    </span>
  );
});
