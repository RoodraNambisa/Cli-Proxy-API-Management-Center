import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { attemptSocketFields } from '@/utils/usage/execution';
import { formatDurationMs } from '@/utils/usage';
import type { RequestEventRow } from './rows';
import styles from './Inspector.module.scss';

export function AttemptHistory({ row }: { row: RequestEventRow }) {
  const { t } = useTranslation();
  const steps = row.attempts;
  if (!steps?.length) return null;
  const title = t('detail_desk.attempt_detail');
  const total = row.evidence?.attempts ?? steps.length;
  return (
    <section>
      <h4>
        {title}
        <span className={styles.traceCount}>
          {t('detail_desk.trace_count', {
            retries: total - 1,
            switches: row.evidence?.credential_switches ?? 0,
          })}
        </span>
      </h4>
      <ol className={styles.trace} aria-label={title}>
        {steps.map((step, i) => {
          const name = row.attemptNames?.[i];
          const gap = step.number - (steps[i - 1]?.number ?? 0) - 1;
          const status =
            step.outcome === 'success'
              ? t('stats.success')
              : step.outcome === 'failed'
                ? t('stats.failure')
                : t('detail_desk.unknown');
          const ms = step.duration_ms;
          return (
            <Fragment key={step.number}>
              {gap > 0 && (
                <li className={styles.traceGap}>{t('detail_desk.trace_gap', { n: gap })}</li>
              )}
              <li className={styles.attempt} data-result={step.outcome} value={step.number}>
                <span aria-hidden="true">{step.number}</span>
                <div>
                  <b title={step.auth_index}>{name || t('detail_desk.unknown')}</b>
                  <small>
                    <strong>
                      {status} {step.status_code}
                    </strong>
                    {step.error_code && step.error_code !== 'http_' + step.status_code && (
                      <span>{step.error_code}</span>
                    )}
                    {step.upstream_status_code && (
                      <span>
                        {t('usage_stats.error_details.upstream_status')} {step.upstream_status_code}
                      </span>
                    )}
                  </small>
                  {(step.upstream_transport || attemptSocketFields.some((key) => step[key])) && (
                    <small>
                      {step.upstream_transport && (
                        <span>
                          {step.upstream_transport === 'sse'
                            ? 'HTTP (SSE)'
                            : step.upstream_transport === 'websocket'
                              ? 'WebSocket'
                              : 'HTTP'}
                        </span>
                      )}
                      {attemptSocketFields.map(
                        (key) =>
                          step[key] && (
                            <span key={key}>{t('detail_desk.' + key + '_' + step[key])}</span>
                          )
                      )}
                    </small>
                  )}
                  {step.upstream_target && <small>{step.upstream_target}</small>}
                </div>
                <span>{ms === undefined ? '—' : ms === 0 ? '<1 ms' : formatDurationMs(ms)}</span>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </section>
  );
}
