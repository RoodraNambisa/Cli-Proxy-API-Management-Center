import { useTranslation } from 'react-i18next';
import type { SentinelSolverSnapshot } from '@/types/sentinelCompute';
import { sentinelEndpointURL } from '../sentinelRemote';
import styles from './ChatGptWebSentinelPanel.module.scss';

const counters = [
  'active',
  'queued',
  'sessions',
  'reserved_bytes',
  'go_success',
  'sdk_success',
  'failures',
] as const;

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : '—');

export function SolverRuntimeStatus({
  status,
  apiBase,
}: {
  status: SentinelSolverSnapshot['status'] | undefined;
  apiBase: string;
}) {
  const { t } = useTranslation();
  if (status === undefined) return null;
  if (!status?.runtime) return <p>{t('sentinel_compute.status_unavailable')}</p>;

  const flag = (value: boolean) =>
    typeof value === 'boolean' ? t(value ? 'common.yes' : 'common.no') : '—';
  const { runtime } = status;
  const capabilities = Array.isArray(runtime.capabilities)
    ? runtime.capabilities.filter((entry) => typeof entry === 'string' && entry.trim())
    : [];

  return (
    <>
      {status.restart_required && <p role="status">{t('sentinel_compute.restart_required')}</p>}
      <dl className={styles.statusGrid}>
        <div>
          <dt>{t('sentinel_compute.active_endpoint')}</dt>
          <dd>{sentinelEndpointURL(apiBase, status.access_path)}</dd>
        </div>
        <div>
          <dt>{t('sentinel_compute.running')}</dt>
          <dd>{flag(status.running)}</dd>
        </div>
        <div>
          <dt>{t('sentinel_compute.draining')}</dt>
          <dd>{flag(runtime.draining)}</dd>
        </div>
        {counters.map((key) => (
          <div key={key}>
            <dt>{t(`sentinel_compute.${key}`)}</dt>
            <dd>{Number.isFinite(runtime[key]) ? runtime[key] : '—'}</dd>
          </div>
        ))}
        <div>
          <dt>{t('sentinel_compute.rules_hash')}</dt>
          <dd>{text(runtime.rules_hash)}</dd>
        </div>
        <div>
          <dt>SDK</dt>
          <dd>{text(runtime.sdk?.sdk_version)}</dd>
        </div>
        {capabilities.length > 0 && (
          <div>
            <dt>{t('sentinel_compute.capabilities')}</dt>
            <dd>{capabilities.join(', ')}</dd>
          </div>
        )}
      </dl>
    </>
  );
}
