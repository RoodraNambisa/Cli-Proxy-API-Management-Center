import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import styles from './ProxyIPPanel.module.scss';

type Status = Awaited<ReturnType<typeof proxyIPApi.status>>;

export function ProxyIPStatus({
  connection,
  supported,
  busy,
}: {
  connection: ApiClientConnectionSnapshot;
  supported: boolean;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [offset, setOffset] = useState(0);
  const [revision, bump] = useState(0);
  useEffect(() => {
    if (!supported) return;
    const controller = new AbortController();
    const { signal } = controller;
    void proxyIPApi
      .status(connection, offset, signal)
      .then((value) => {
        if (signal.aborted) return;
        setStatus(value);
        setStatusError(false);
      })
      .catch(() => {
        if (!signal.aborted) setStatusError(true);
      });
    return () => controller.abort();
  }, [connection, offset, revision, supported]);
  function changePage(next: number) {
    setOffset(next);
    setStatus(null);
    setStatusError(false);
  }
  const formatTime = (value?: string) =>
    value && !value.startsWith('0001-') ? new Date(value).toLocaleString() : '—';

  return (
    <section className={styles.statusSection} aria-label={t('proxy_ip.cache')}>
      <div className={styles.sectionHeader}>
        <div>
          <h3>{t('proxy_ip.cache')}</h3>
          <p className={styles.hint}>
            {t('proxy_ip.counts', {
              routes: status?.route_count ?? '—',
              ips: status?.ip_count ?? '—',
            })}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={!supported || busy}
          onClick={() => bump((n) => n + 1)}
        >
          {t('common.refresh')}
        </Button>
      </div>
      <dl className={styles.stats}>
        {['active_ips', 'idle_ips', 'pending', 'running'].map((key) => (
          <div key={key}>
            <dt>{t(`proxy_ip.stat_${key}`)}</dt>
            <dd>{status ? (status.counts?.[key] ?? '—').toLocaleString() : '—'}</dd>
          </div>
        ))}
      </dl>
      {statusError && (
        <p role="alert" className="error-box">
          {t('proxy_ip.status_failed')}
        </p>
      )}
      {status?.entries.length ? (
        <>
          <div
            className={styles.scroll}
            tabIndex={0}
            role="region"
            aria-label={t('proxy_ip.cache')}
          >
            <table>
              <thead>
                <tr>
                  {[
                    'ip',
                    'region_details',
                    'cache_state',
                    'refresh_state',
                    'recent_activity',
                    'next_retry',
                  ].map((key) => (
                    <th key={key} scope="col">
                      {t(`proxy_ip.${key}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {status.entries.map((e) => (
                  <tr key={e.route_id}>
                    <td className={styles.ip}>{e.ip || '—'}</td>
                    <td>
                      <span>{e.timezone || '—'}</span>
                      <span className={styles.secondary}>{e.suggested_language || '—'}</span>
                    </td>
                    <td>
                      <span>{e.cache_state}</span>
                      <span className={styles.secondary}>
                        {t('proxy_ip.age')}: {e.cache_age_seconds}s
                      </span>
                    </td>
                    <td className={styles.reason}>
                      <span>{e.refresh_state}</span>
                      {e.reason && <span className={styles.secondary}>{e.reason}</span>}
                    </td>
                    <td>
                      <span className={styles.secondary}>
                        {t('proxy_ip.last_success')}: {formatTime(e.detected_at)}
                      </span>
                      <span className={styles.secondary}>
                        {t('proxy_ip.last_failure')}: {formatTime(e.last_failure)}
                      </span>
                    </td>
                    <td>
                      <span>{formatTime(e.next_retry)}</span>
                      {!!e.retry_after_seconds && (
                        <span className={styles.secondary}>{e.retry_after_seconds}s</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : status && !statusError ? (
        <EmptyState title={t('proxy_ip.empty_title')} description={t('proxy_ip.empty_hint')} />
      ) : !statusError && supported ? (
        <p className={styles.hint} role="status">
          {t('common.loading')}
        </p>
      ) : null}
      {(offset > 0 || (status && status.route_count > 50)) && (
        <div className={styles.pagination}>
          <Button
            variant="secondary"
            size="sm"
            disabled={offset === 0 || busy}
            onClick={() => changePage(Math.max(0, offset - 50))}
          >
            {t('proxy_ip.previous_page')}
          </Button>
          {status && (
            <span>
              {status.entries.length ? offset + 1 : 0}–
              {status.entries.length
                ? Math.min(offset + status.entries.length, status.route_count)
                : 0}{' '}
              / {status.route_count}
            </span>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={!status || offset + 50 >= status.route_count || busy}
            onClick={() => changePage(offset + 50)}
          >
            {t('proxy_ip.next_page')}
          </Button>
        </div>
      )}
    </section>
  );
}
