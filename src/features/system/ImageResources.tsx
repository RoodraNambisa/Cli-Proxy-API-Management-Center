import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SystemMetricsSnapshot, SystemImageExecutionAdmissionSnapshot } from '@/types';
import { formatBytes } from '@/utils/format';
import { formatDate, formatDurationNanos } from './format';
import styles from './SystemMetrics.module.scss';

type Field = [string, string | number];

function Resource({
  name,
  scope,
  available,
  fields,
  children,
}: {
  name: string;
  scope: string;
  available: boolean;
  fields: Field[];
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <article className={styles.imageMetricPanel}>
      <div className={styles.imageMetricHeader}>
        <h4>{t('system_info.image_runtime.' + name)}</h4>
        <span>{t('system_info.image_runtime.' + scope)}</span>
      </div>
      {!available ? (
        <p className={styles.imageMetricUnavailable}>
          {t('system_info.image_runtime.group_unavailable')}
        </p>
      ) : (
        <>
          {children}
          <dl className={styles.imageMetricStats}>
            {fields.map(([key, value]) => (
              <div
                key={key}
                className={
                  key === 'long_running' || key === 'breaker_last_completion'
                    ? styles.imageMetricWide
                    : undefined
                }
              >
                <dt>{t('system_info.image_runtime.' + key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </article>
  );
}

function Admission({
  name,
  scope,
  value,
}: {
  name: 'memory_finalizers' | 'in_flight' | 'finalizers';
  scope: string;
  value: SystemImageExecutionAdmissionSnapshot;
}) {
  const { t } = useTranslation();
  const fields: Field[] = value?.available
    ? [
        ['active_limit', value.active + ' / ' + (value.limit || '-')],
        ['queue', value.queued + ' / ' + value.queue_limit],
        ['peak', value.peak_active + ' / ' + value.peak_queued],
        ['rejected', value.immediate_rejects + value.queue_rejects],
        ['timed_out', value.timed_out],
        ['oldest_active', formatDurationNanos(value.oldest_active_age_nanos)],
        [
          'long_running',
          [
            value.active_over_5_minutes,
            value.active_over_15_minutes,
            value.active_over_25_minutes,
          ].join(' / '),
        ],
      ]
    : [];
  if (value?.available && name === 'memory_finalizers')
    fields.push([
      'resize_state',
      t(
        value.shrinking ? 'system_info.image_runtime.shrinking' : 'system_info.image_runtime.stable'
      ),
    ]);
  if (value?.available && name === 'finalizers')
    fields.push(['max_wait', formatDurationNanos(value.max_wait_nanos)]);
  return <Resource name={name} scope={scope} available={value?.available} fields={fields} />;
}

export function ImageResources({ data }: { data: SystemMetricsSnapshot }) {
  const { t, i18n } = useTranslation();
  const {
    image_request_memory: memory,
    chatgpt_web_image_poll_slots: poll,
    chatgpt_web_image_poll_breaker: breaker,
    image_spool: spool,
  } = data;
  const slots: Field[] = poll?.available
    ? [
        ['active_limit', poll.active + ' / ' + (poll.limit || '-')],
        [
          'peak',
          poll.capacity_details_available
            ? poll.peak_active + ' / ' + poll.peak_queued
            : poll.peak_active,
        ],
        ['acquired_attempts', poll.acquired + ' / ' + poll.acquire_attempts],
        ['canceled', poll.canceled],
        ['max_wait', formatDurationNanos(poll.max_wait_nanos)],
      ]
    : [];
  if (poll?.capacity_details_available) {
    slots.push(
      ['queue', poll.queued + ' / ' + poll.queue_limit],
      ['rejected', poll.immediate_rejects + poll.queue_rejects],
      ['timed_out', poll.timed_out],
      [
        'resize_state',
        t(
          poll.shrinking
            ? 'system_info.image_runtime.shrinking'
            : 'system_info.image_runtime.stable'
        ),
      ]
    );
  }
  return (
    <div className={styles.imageRuntimeGrid}>
      <Resource
        name="memory"
        scope="shared"
        available={memory?.available}
        fields={
          memory?.available
            ? [
                ['processing', memory.processing_tasks],
                ['peak', formatBytes(memory.peak_processing_bytes)],
                [
                  'waiting',
                  memory.waiting_tasks +
                    ' / ' +
                    memory.queue_limit +
                    ' · ' +
                    formatBytes(memory.waiting_bytes),
                ],
                ['rejected', memory.immediate_rejected + memory.queue_rejected],
                ['completion_reservations', memory.completion_reservations],
                ['finalization', memory.finalization_active + ' / ' + memory.finalization_waiting],
                ['bypassed_reservations', memory.bypassed_completion_reservations],
                ['revoked_reservations', memory.revoked_completion_reservations],
              ]
            : []
        }
      >
        {memory?.available && (
          <>
            <div className={styles.imageMetricLead}>
              <strong>{formatBytes(memory.processing_bytes)}</strong>
              <span>/ {memory.capacity_bytes > 0 ? formatBytes(memory.capacity_bytes) : '-'}</span>
            </div>
            <div className={styles.imageCapacityTrack}>
              <span
                style={{
                  width:
                    (memory.capacity_bytes > 0
                      ? Math.min(100, (100 * memory.processing_bytes) / memory.capacity_bytes)
                      : 0) + '%',
                }}
              />
            </div>
          </>
        )}
      </Resource>
      <Admission
        name="memory_finalizers"
        scope="whole_workspace"
        value={data.chatgpt_web_image_memory_finalizers}
      />
      <Admission name="in_flight" scope="full_lifecycle" value={data.chatgpt_web_image_in_flight} />
      <Admission
        name="finalizers"
        scope="settled_staging"
        value={data.chatgpt_web_image_finalizers}
      />
      <Resource name="poll_slots" scope="poll_http" available={poll?.available} fields={slots} />
      <Resource
        name="poll_breaker"
        scope={breaker?.enabled ? 'breaker_enabled' : 'breaker_disabled'}
        available={breaker?.available}
        fields={
          breaker?.available
            ? [
                ['breaker_stall_window', breaker.stall_seconds + ' s'],
                ['breaker_no_completion_age', formatDurationNanos(breaker.no_completion_age_nanos)],
                ['breaker_opened_at', formatDate(breaker.opened_at, i18n.language)],
                ['breaker_full_since', formatDate(breaker.full_since, i18n.language)],
                ['breaker_last_completion', formatDate(breaker.last_completion_at, i18n.language)],
                ['breaker_rejected', breaker.rejected],
                ['breaker_completions', breaker.transport_completions],
                ['breaker_canceled_completions', breaker.canceled_completions],
              ]
            : []
        }
      >
        <div className={styles.imageBreakerLead} data-state={breaker?.open ? 'open' : 'closed'}>
          <span aria-hidden="true" />
          <strong>
            {t(
              breaker?.open
                ? 'system_info.image_runtime.breaker_open'
                : 'system_info.image_runtime.breaker_closed'
            )}
          </strong>
        </div>
      </Resource>
      <Resource
        name="spool"
        scope="temporary_files"
        available={spool?.available}
        fields={
          spool?.available
            ? [
                ['current_files', spool.current_files],
                ['current_bytes', formatBytes(spool.current_bytes)],
                ['peak_bytes_cumulative', formatBytes(spool.peak_bytes)],
                ['created_cumulative', spool.created_files],
                ['cleaned_cumulative', spool.cleaned_files],
                ['cleanup_failed_cumulative', spool.cleanup_failures],
              ]
            : []
        }
      />
    </div>
  );
}
