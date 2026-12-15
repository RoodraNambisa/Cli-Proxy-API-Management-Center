import { memo } from 'react';
import { IconTimer } from '@/components/ui/icons';
import { useTranslation } from 'react-i18next';
import type { AuthFileItem } from '@/types';
import type { CredentialQuotaSource } from '@/features/traffic/types';
import { useCredentialQuota } from '../hooks/useCredentialQuota';
import styles from './CredentialSummary.module.scss';

export const CredentialQuota = memo(function CredentialQuota({
  file,
  source,
  asOf,
  inline = false,
}: {
  file: AuthFileItem;
  source: CredentialQuotaSource;
  asOf: number;
  inline?: boolean;
}) {
  const { t } = useTranslation();
  const items = useCredentialQuota(file, asOf, source);
  return (
    <span className={styles.quota} data-inline={inline}>
      {!items.length ? (
        <span className={styles.missing} title={t('credential_desk.no_quota')}>
          —
        </span>
      ) : (
        items.map(({ id, label, value, title, remaining, stale }) => (
          <span
            key={id}
            className={styles.window}
            data-stale={stale}
            title={[title, stale && t('credential_desk.stale')].filter(Boolean).join(' · ')}
          >
            <span className={styles.period}>{label}</span>
            {!inline && remaining != null && (
              <span aria-hidden="true" className={styles.meter}>
                <span
                  data-level={remaining < 10 ? 'low' : remaining < 30 ? 'medium' : 'high'}
                  style={{ width: remaining + '%' }}
                />
              </span>
            )}
            <span className={styles.amount}>{value}</span>
            {stale && (
              <IconTimer
                size={13}
                role="img"
                className={styles.stale}
                aria-label={t('credential_desk.stale')}
              />
            )}
          </span>
        ))
      )}
    </span>
  );
});
