import type { LogGroup, LogStatus } from '@/services/api/logs';
import { formatUnixTimestamp } from '@/utils/format';
import { logBytes } from './logData';
import { useLogMessages } from './logMessages';
import styles from './RequestLogs.module.scss';

const groups: LogGroup[] = ['request', 'error', 'main', 'temporary', 'other'];
const mib = 1024 * 1024;

export function LogStorage({ status }: { status: LogStatus }) {
  const m = useLogMessages();
  const limit = status.max_total_size_mb * mib;
  const total = Math.max(limit, status.total_bytes, 1);
  const policy = (days: number, size: number, fallback: string) =>
    [days > 0 && days + ' ' + m('days'), size > 0 && logBytes(size * mib)]
      .filter(Boolean)
      .join(' · ') || fallback;
  return (
    <section className={styles.storage} aria-label={m('directory')}>
      <div className={styles.row}>
        <h2>{m('directory')}</h2>
        {status.available ? (
          <>
            <strong>
              {logBytes(status.total_bytes)}
              {limit > 0 && ' / ' + logBytes(limit)}
            </strong>
            {status.free_bytes != null && (
              <span className={styles.muted}>
                {m('free')} {logBytes(status.free_bytes)}
              </span>
            )}
            <time className={styles.muted} dateTime={status.scanned_at}>
              {formatUnixTimestamp(status.scanned_at)}
            </time>
          </>
        ) : status.directory_missing || status.indexing ? (
          <span className={styles.muted} role="status">
            {status.indexing ? m('indexing') : logBytes(0)}
          </span>
        ) : (
          <span className={styles.warning} role="status">
            {m('unavailable')}
          </span>
        )}
      </div>
      {status.available && (
        <>
          <div className={styles.meter} aria-hidden="true">
            {groups.map((kind) => (
              <span
                key={kind}
                data-kind={kind}
                style={{ width: ((status.groups[kind]?.bytes ?? 0) / total) * 100 + '%' }}
              />
            ))}
          </div>
          <div className={styles.row}>
            {groups.map((kind) => (
              <span key={kind} className={styles.group}>
                <i data-kind={kind} />
                {m(kind)} ({status.groups[kind]?.count ?? '—'}){' '}
                {logBytes(status.groups[kind]?.bytes)}
              </span>
            ))}
          </div>
        </>
      )}
      <div className={styles.row}>
        <strong>
          {status.commercial_mode
            ? m('commercial')
            : m('writing') + ' · ' + m(status.mode === 'all' ? 'allRequests' : status.mode)}
        </strong>
        <details className={styles.retention}>
          <summary>{m('retention')}</summary>
          <div>
            {m('directory')} ·{' '}
            {policy(status.retention_days, status.max_total_size_mb, m('unlimited'))}
          </div>
          <div>
            {m('files')} ·{' '}
            {policy(status.request_retention_days, status.request_max_total_size_mb, m('inherits'))}
          </div>
          <div>
            {m('error')} · {status.error_max_files || m('unlimited')}
          </div>
        </details>
      </div>
    </section>
  );
}
