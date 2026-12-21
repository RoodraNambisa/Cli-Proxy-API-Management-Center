import { useTranslation } from 'react-i18next';
import type { AuthFileItem } from '@/types';
import styles from '@/styles/views/AuthFilesPage.module.scss';

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const percentage = (value: unknown) => (/^(?:100|[1-9]?\d)%$/.test(text(value)) ? text(value) : '');

export function ChannelAccountDetails({
  provider,
  file,
}: {
  provider: string;
  file: AuthFileItem;
}) {
  const { t } = useTranslation();
  const labels: string[] = [];
  if (provider === 'copilot' && file.account_type === 'oauth') labels.push(text(file.account));
  if (provider === 'devin') {
    labels.push(text(file.user_name), text(file.plan));
    const daily = percentage(file.quota_signals?.daily_quota_remaining_percent);
    const weekly = percentage(file.quota_signals?.weekly_quota_remaining_percent);
    if (daily) labels.push(t('auth_files.devin_daily_remaining', { value: daily }));
    if (weekly) labels.push(t('auth_files.devin_weekly_remaining', { value: weekly }));
  }
  if (provider === 'meta') {
    labels.push(text(file.subs_tier_name));
    if (typeof file.is_subs_active === 'boolean')
      labels.push(t(file.is_subs_active ? 'auth_files.meta_active' : 'auth_files.meta_inactive'));
  }
  const summary = labels.filter(Boolean).join(' · ');
  if (!summary) return null;
  return (
    <div className={styles.noteText} title={summary}>
      <span className={styles.noteValue}>{summary}</span>
    </div>
  );
}
