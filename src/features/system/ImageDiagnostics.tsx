import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SystemMetricsSnapshot } from '@/types';
import { formatDurationNanos } from './format';
import styles from './SystemMetrics.module.scss';

const IMAGE_PHASE_ORDER = [
  'route_request_total',
  'route_input_admission',
  'route_input_parse',
  'web_execution_admission',
  'route_credential_selection',
  'route_request_slot',
  'web_input_upload',
  'web_requirements',
  'web_requirements_bootstrap',
  'web_requirements_bootstrap_http',
  'web_requirements_bootstrap_body',
  'web_requirements_bootstrap_retry_wait',
  'web_requirements_local_prepare',
  'web_requirements_prepare',
  'web_requirements_parse',
  'web_requirements_observer_init',
  'web_requirements_proof',
  'web_requirements_turnstile',
  'web_requirements_finalize',
  'web_requirements_observer_snapshot',
  'web_requirements_observer_cleanup',
  'web_conversation_prepare',
  'web_upstream_initial',
  'web_stream_settle',
  'web_poll_slot_wait',
  'web_poll_request',
  'web_finalizer_wait',
  'web_download',
  'web_response_encode',
  'route_response_encode',
  'route_response_write_operation',
];

const phaseOrder = new Map(IMAGE_PHASE_ORDER.map((name, index) => [name, index]));

const sortImagePhaseEntries = <T,>(entries: Array<[string, T]>): Array<[string, T]> => {
  return entries.sort(([left], [right]) => {
    const leftIndex = phaseOrder.get(left) ?? IMAGE_PHASE_ORDER.length;
    const rightIndex = phaseOrder.get(right) ?? IMAGE_PHASE_ORDER.length;
    return leftIndex === rightIndex ? left.localeCompare(right) : leftIndex - rightIndex;
  });
};

export function ImageDetails({
  summary,
  testId,
  children,
}: {
  summary: ReactNode;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className={styles.imagePhaseDetails}
      data-testid={testId}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{summary}</summary>
      {open && children}
    </details>
  );
}

type Props = { systemMetrics: SystemMetricsSnapshot };

export function ImageDiagnostics({ systemMetrics }: Props) {
  const { t, i18n } = useTranslation();
  const { image_request_phases: phases, chatgpt_web_image_protocol: protocol } = systemMetrics;
  const rolling = phases.rolling;
  const sample = rolling?.available ? rolling.sample_seconds : 0;
  const sampling = rolling?.requested_window_seconds > sample;
  const seconds =
    sample < 0.1
      ? '<' + (0.1).toLocaleString(i18n.language)
      : (Math.floor(sample * 10) / 10).toLocaleString(i18n.language);
  return (
    <>
      {protocol.available && (
        <ImageDetails
          testId="image-protocol-convergence"
          summary={
            <>
              <span>{t('system_info.image_runtime.protocol_convergence')}</span>
              <span>{t('system_info.image_runtime.cumulative_counters')}</span>
            </>
          }
        >
          <ProtocolMetrics systemMetrics={systemMetrics} />
        </ImageDetails>
      )}
      {phases.available && (
        <ImageDetails
          summary={
            <>
              <span>{t('system_info.image_runtime.phases')}</span>
              <span>
                {t('system_info.image_runtime.phase_count', {
                  count: Object.keys(phases.metrics).length,
                })}
                {sample > 0 && <> · {t('system_info.image_runtime.rolling_window', { seconds })}</>}
                {sampling && <> · {t('system_workspace.sampling')}</>}
              </span>
            </>
          }
        >
          <PhaseMetrics systemMetrics={systemMetrics} />
        </ImageDetails>
      )}
    </>
  );
}

function ProtocolMetrics({ systemMetrics }: Props) {
  const { t } = useTranslation();
  const imageProtocol = systemMetrics.chatgpt_web_image_protocol;
  const imageProtocolEntries: Array<[string, number]> = [
    ['task_ids_observed', imageProtocol.task_ids_observed],
    ['exact_streams_started', imageProtocol.exact_streams_started],
    ['exact_streams_completed', imageProtocol.exact_streams_completed],
    ['exact_stream_fallbacks', imageProtocol.exact_stream_fallbacks],
    ['final_messages_captured', imageProtocol.final_messages_captured],
    ['task_pages_fetched', imageProtocol.task_pages_fetched],
    ['hidden_outputs_ignored', imageProtocol.hidden_outputs_ignored],
    ['incomplete_pointers_observed', imageProtocol.incomplete_pointers_observed],
    ['all_sources_exhausted_without_output', imageProtocol.all_sources_exhausted_without_output],
  ];
  return (
    <>
      <dl className={styles.imageProtocolGrid}>
        {imageProtocolEntries.map(([key, value]) => (
          <div key={key}>
            <dt>{t(`system_info.image_runtime.protocol_metrics.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.imagePhaseNote}>{t('system_info.image_runtime.protocol_note')}</p>
      {imageProtocol.task_diagnostics ? (
        <>
          <h4>{t('system_info.image_runtime.task_diagnostics_title')}</h4>
          <dl className={styles.imageProtocolGrid} data-testid="image-task-page-diagnostics">
            {Object.entries(imageProtocol.task_diagnostics).map(([key, value]) => (
              <div key={key}>
                <dt>{t(`system_info.image_runtime.task_diagnostics.${key}`)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.imagePhaseNote}>
            {t('system_info.image_runtime.task_diagnostics_note')}
          </p>
        </>
      ) : null}
    </>
  );
}

function PhaseMetrics({ systemMetrics }: Props) {
  const { t } = useTranslation();
  const imagePhaseEntries = sortImagePhaseEntries(
    Object.entries(systemMetrics.image_request_phases.metrics)
  );
  const imagePhaseRolling = systemMetrics.image_request_phases.rolling;
  return (
    <>
      {systemMetrics.chatgpt_web_image_bootstrap ? (
        <dl className={styles.imageProtocolGrid}>
          {Object.entries(systemMetrics.chatgpt_web_image_bootstrap).map(([key, value]) => (
            <div key={key}>
              <dt>{t(`system_info.image_runtime.bootstrap_counters.${key}`)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className={styles.imagePhaseNote}>{t('system_info.image_runtime.bootstrap_note')}</p>
      {imagePhaseEntries.length === 0 ? (
        <p className={styles.imageMetricUnavailable}>
          {t('system_info.image_runtime.no_phase_samples')}
        </p>
      ) : (
        <div
          className={styles.imagePhaseTableWrap}
          role="region"
          tabIndex={0}
          aria-label={t('system_info.image_runtime.phases')}
        >
          <table className={styles.imagePhaseTable}>
            <thead>
              <tr>
                <th>{t('system_info.image_runtime.phase')}</th>
                <th>{t('system_info.image_runtime.count')}</th>
                <th>{t('system_info.image_runtime.average')}</th>
                <th>{t('system_info.image_runtime.maximum')}</th>
                <th>{t('system_info.image_runtime.over_10_seconds')}</th>
                <th>{t('system_info.image_runtime.rolling_count')}</th>
                <th>{t('system_info.image_runtime.rolling_average')}</th>
                <th>{t('system_info.image_runtime.rolling_over_10_seconds')}</th>
              </tr>
            </thead>
            <tbody>
              {imagePhaseEntries.map(([name, metric]) => {
                const rollingMetric = imagePhaseRolling?.metrics[name];
                const rollingAvailable =
                  imagePhaseRolling?.available === true && rollingMetric !== undefined;
                return (
                  <tr key={name}>
                    <td>
                      {t(`system_info.image_runtime.phase_names.${name}`, {
                        defaultValue: name,
                      })}
                    </td>
                    <td>{metric.count}</td>
                    <td>
                      {formatDurationNanos(
                        metric.count > 0 ? metric.total_nanos / metric.count : 0
                      )}
                    </td>
                    <td>{formatDurationNanos(metric.max_nanos)}</td>
                    <td>{metric.over_10_seconds}</td>
                    <td>{rollingAvailable ? rollingMetric.count : '-'}</td>
                    <td>
                      {rollingAvailable ? formatDurationNanos(rollingMetric.average_nanos) : '-'}
                    </td>
                    <td>{rollingAvailable ? rollingMetric.over_10_seconds : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.imagePhaseNote}>{t('system_info.image_runtime.phase_note')}</p>
    </>
  );
}
