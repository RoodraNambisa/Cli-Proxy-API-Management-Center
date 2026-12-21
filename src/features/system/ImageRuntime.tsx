import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SystemMetricsSnapshot } from '@/types';
import { formatBytes } from '@/utils/format';
import { formatMetricUtilization, metricPressureState, metricUtilizationPercent } from './format';
import { ImageResources } from './ImageResources';
import { ImageDetails, ImageDiagnostics } from './ImageDiagnostics';
import styles from './SystemMetrics.module.scss';

type Props = { systemMetrics: SystemMetricsSnapshot };

export function ImageRuntime({
  systemMetrics,
  available: hasImageRuntimeMetrics,
}: Props & { available: boolean }) {
  const { t } = useTranslation();
  const [imageRuntimeOpen, setImageRuntimeOpen] = useState(true);
  return (
    <details
      className={styles.imageRuntimeSection}
      data-testid="image-runtime-metrics"
      open={imageRuntimeOpen}
      onToggle={(event) => setImageRuntimeOpen(event.currentTarget.open)}
    >
      <summary className={styles.imageRuntimeHeader}>
        <span className={styles.imageRuntimeHeading}>
          <span className={styles.imageRuntimeTitle}>{t('system_info.image_runtime.title')}</span>
          <span className={styles.imageRuntimeDescription}>
            {t('system_info.image_runtime.description')}
          </span>
        </span>
        <span className={styles.sectionChevron} aria-hidden="true" />
      </summary>
      {imageRuntimeOpen &&
        (!hasImageRuntimeMetrics ? (
          <div className="hint">{t('system_info.image_runtime.unavailable')}</div>
        ) : (
          <>
            <ImagePressure systemMetrics={systemMetrics} />
            <ImageDetails summary={<span>{t('system_workspace.image_capacity')}</span>}>
              <ImageResources data={systemMetrics} />
            </ImageDetails>
            <ImageDiagnostics systemMetrics={systemMetrics} />
          </>
        ))}
    </details>
  );
}

function admissionMetric(
  key: 'in_flight' | 'poll_slots' | 'memory_finalizers',
  group:
    | SystemMetricsSnapshot['chatgpt_web_image_in_flight' | 'chatgpt_web_image_poll_slots']
    | undefined
) {
  return {
    key,
    available: group?.available === true && group.limit > 0,
    detailsAvailable:
      key === 'poll_slots'
        ? Boolean(
            group && 'capacity_details_available' in group && group.capacity_details_available
          )
        : group?.available === true,
    utilization: metricUtilizationPercent(group?.active ?? 0, group?.limit ?? 0),
    current: group?.active ?? 0,
    limit: group?.limit || '-',
    queued: group?.queued ?? 0,
    peak: group?.peak_active ?? 0,
    rejected: (group?.immediate_rejects ?? 0) + (group?.queue_rejects ?? 0),
    timedOut: group?.timed_out ?? 0,
  };
}

function pressureMetrics(systemMetrics: SystemMetricsSnapshot) {
  const imageMemory = systemMetrics?.image_request_memory;
  const imageInFlight = systemMetrics?.chatgpt_web_image_in_flight;
  const imageMemoryFinalizers = systemMetrics?.chatgpt_web_image_memory_finalizers;
  const imagePollSlots = systemMetrics?.chatgpt_web_image_poll_slots;
  return [
    {
      key: 'memory',
      available: imageMemory?.available === true && imageMemory.capacity_bytes > 0,
      detailsAvailable: imageMemory?.available === true,
      utilization: metricUtilizationPercent(
        imageMemory?.processing_bytes ?? 0,
        imageMemory?.capacity_bytes ?? 0
      ),
      current: imageMemory ? formatBytes(imageMemory.processing_bytes) : '-',
      limit: imageMemory?.capacity_bytes ? formatBytes(imageMemory.capacity_bytes) : '-',
      queued: imageMemory?.waiting_tasks ?? 0,
      peak: imageMemory ? formatBytes(imageMemory.peak_processing_bytes) : '-',
      rejected: (imageMemory?.immediate_rejected ?? 0) + (imageMemory?.queue_rejected ?? 0),
      timedOut: null,
    },
    admissionMetric('in_flight', imageInFlight),
    admissionMetric('poll_slots', imagePollSlots),
    admissionMetric('memory_finalizers', imageMemoryFinalizers),
  ];
}

function tuningHints([memory, active, polls, finalizers]: ReturnType<typeof pressureMetrics>) {
  const hints: string[] = [];
  if (active.available && (active.utilization ?? 0) >= 80 && active.queued > 0)
    hints.push('lifecycle');
  if (
    polls.available &&
    polls.detailsAvailable &&
    (polls.queued > 0 || (polls.utilization ?? 0) >= 90)
  )
    hints.push('poll');
  if (
    finalizers.available &&
    finalizers.queued > 0 &&
    memory.utilization !== null &&
    memory.utilization < 80
  )
    hints.push('memory_finalizer');
  if (memory.available && ((memory.utilization ?? 0) >= 85 || memory.queued > 0))
    hints.push('memory');
  return hints;
}

function ImagePressure({ systemMetrics }: Props) {
  const { t } = useTranslation();
  const imagePressureMetrics = pressureMetrics(systemMetrics);
  const imageTuningHints = tuningHints(imagePressureMetrics);
  return (
    <section className={styles.imagePressureOverview} data-testid="image-resource-pressure">
      <div className={styles.imagePressureHeader}>
        <div>
          <h4>{t('system_info.image_runtime.pressure_title')}</h4>
          <p>{t('system_info.image_runtime.pressure_description')}</p>
        </div>
        <span>{t('system_info.image_runtime.no_cpu_automation')}</span>
      </div>
      <div className={styles.imagePressureGrid}>
        {imagePressureMetrics.map((metric) => (
          <article
            key={metric.key}
            className={styles.imagePressureTile}
            data-state={metricPressureState(metric.utilization, metric.available)}
            aria-label={`${t(`system_info.image_runtime.${metric.key}`)}: ${formatMetricUtilization(metric.utilization)}, ${t(
              `system_info.image_runtime.pressure_${metricPressureState(
                metric.utilization,
                metric.available
              )}`
            )}`}
          >
            <div className={styles.imagePressureTileHeader}>
              <span>{t(`system_info.image_runtime.${metric.key}`)}</span>
              <strong>{formatMetricUtilization(metric.utilization)}</strong>
            </div>
            {!metric.available ? (
              <p className={styles.imageMetricUnavailable}>
                {t('system_info.image_runtime.group_unavailable')}
              </p>
            ) : (
              <>
                <div className={styles.imageCapacityTrack}>
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(0, metric.utilization ?? 0))}%`,
                    }}
                  />
                </div>
                <div className={styles.imagePressureCurrent}>
                  {metric.current} / {metric.limit}
                </div>
                <dl className={styles.imagePressureStats}>
                  <div>
                    <dt>{t('system_info.image_runtime.peak_cumulative')}</dt>
                    <dd>{metric.peak}</dd>
                  </div>
                  {metric.detailsAvailable ? (
                    <>
                      <div>
                        <dt>{t('system_info.image_runtime.current_queue')}</dt>
                        <dd>{metric.queued}</dd>
                      </div>
                      <div>
                        <dt>{t('system_info.image_runtime.rejected_cumulative')}</dt>
                        <dd>{metric.rejected}</dd>
                      </div>
                      {metric.timedOut !== null ? (
                        <div>
                          <dt>{t('system_info.image_runtime.timed_out_cumulative')}</dt>
                          <dd>{metric.timedOut}</dd>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </dl>
              </>
            )}
          </article>
        ))}
      </div>
      <div className={styles.imageTuningHints}>
        <strong>{t('system_info.image_runtime.tuning_title')}</strong>
        {imageTuningHints.length > 0 ? (
          <ul>
            {imageTuningHints.map((hint) => (
              <li key={hint}>{t(`system_info.image_runtime.tuning_${hint}`)}</li>
            ))}
          </ul>
        ) : (
          <p>{t('system_info.image_runtime.tuning_observe')}</p>
        )}
      </div>
    </section>
  );
}
