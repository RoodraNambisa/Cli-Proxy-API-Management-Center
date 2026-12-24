import { useTranslation } from 'react-i18next';
import { QuotaSection, type QuotaSectionProps } from '@/components/quota/QuotaSection';
import type { QuotaRenderHelpers } from '@/components/quota/renderTypes';
import type { QuotaConfig } from '@/components/quota/quotaConfigs';
import type { GoogleUltraQuotaState } from '@/types';
import styles from '@/styles/views/QuotaPage.module.scss';
import { GOOGLE_ULTRA_CONFIG } from './data';

function GoogleUltraQuotaBody({
  quota,
  helpers: { QuotaProgressBar },
}: {
  quota: GoogleUltraQuotaState;
  helpers: QuotaRenderHelpers;
}) {
  const { t, i18n } = useTranslation();
  return quota.groups.map((group) =>
    group.buckets.map((bucket) => {
      const rawPercent = bucket.remainingFraction * 100;
      const percent = Number(rawPercent.toFixed(2));
      const displayPercent = rawPercent > 0 && rawPercent < 0.01 ? '<0.01' : percent;
      return (
        <div key={bucket.id} className={styles.quotaRow}>
          <div className={styles.quotaRowHeader}>
            <span className={styles.quotaModel}>
              {group.id === 'legacy'
                ? t('google_ultra_quota.model_item', { type: bucket.label })
                : t(bucket.label)}
            </span>
            <div className={styles.quotaMeta}>
              <span className={styles.quotaPercent}>
                {t('google_ultra_quota.remaining', { percent: displayPercent })}
              </span>
              {bucket.resetTime && bucket.resetAtMs !== null && (
                <time className={styles.quotaReset} dateTime={bucket.resetTime}>
                  {t('google_ultra_quota.reset', {
                    time: new Date(bucket.resetAtMs).toLocaleString(i18n.language),
                  })}
                </time>
              )}
            </div>
          </div>
          <QuotaProgressBar percent={percent} highThreshold={70} mediumThreshold={30} />
        </div>
      );
    })
  );
}

const config: QuotaConfig<
  GoogleUltraQuotaState,
  Pick<GoogleUltraQuotaState, 'groups'>
> = {
  ...GOOGLE_ULTRA_CONFIG,
  storeSelector: (state) => state.googleUltraQuota,
  storeSetter: 'setGoogleUltraQuota',
  buildLoadingState: () => ({ status: 'loading', groups: [] }),
  buildSuccessState: ({ groups }) => ({ status: 'success', observedAtMs: Date.now(), groups }),
  buildErrorState: (error, errorStatus) => ({ status: 'error', groups: [], error, errorStatus }),
  cardClassName: styles.antigravityCard,
  controlsClassName: styles.antigravityControls,
  controlClassName: styles.antigravityControl,
  gridClassName: styles.antigravityGrid,
  renderQuotaItems: (quota, _, helpers) => <GoogleUltraQuotaBody quota={quota} helpers={helpers} />,
};

export function GoogleUltraQuotaSection(props: QuotaSectionProps) {
  return <QuotaSection {...props} config={config} />;
}
