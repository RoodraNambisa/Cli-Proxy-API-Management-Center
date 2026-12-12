import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SystemMetricsSnapshot } from '@/types';
import {
  formatBytes,
  formatMetricUtilization,
  metricPressureState,
  metricUtilizationPercent,
} from './format';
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

function ImagePressure({ systemMetrics }: Props) {
  const { t } = useTranslation();
  const imageMemory = systemMetrics?.image_request_memory;
  const imageInFlight = systemMetrics?.chatgpt_web_image_in_flight;
  const imageMemoryFinalizers = systemMetrics?.chatgpt_web_image_memory_finalizers;
  const imagePollSlots = systemMetrics?.chatgpt_web_image_poll_slots;
  const imagePressureMetrics = [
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
    {
      key: 'in_flight',
      available: imageInFlight?.available === true && imageInFlight.limit > 0,
      detailsAvailable: imageInFlight?.available === true,
      utilization: metricUtilizationPercent(imageInFlight?.active ?? 0, imageInFlight?.limit ?? 0),
      current: imageInFlight?.active ?? 0,
      limit: imageInFlight?.limit || '-',
      queued: imageInFlight?.queued ?? 0,
      peak: imageInFlight?.peak_active ?? 0,
      rejected: (imageInFlight?.immediate_rejects ?? 0) + (imageInFlight?.queue_rejects ?? 0),
      timedOut: imageInFlight?.timed_out ?? 0,
    },
    {
      key: 'poll_slots',
      available: imagePollSlots?.available === true && imagePollSlots.limit > 0,
      detailsAvailable: imagePollSlots?.capacity_details_available === true,
      utilization: metricUtilizationPercent(
        imagePollSlots?.active ?? 0,
        imagePollSlots?.limit ?? 0
      ),
      current: imagePollSlots?.active ?? 0,
      limit: imagePollSlots?.limit || '-',
      queued: imagePollSlots?.queued ?? 0,
      peak: imagePollSlots?.peak_active ?? 0,
      rejected: (imagePollSlots?.immediate_rejects ?? 0) + (imagePollSlots?.queue_rejects ?? 0),
      timedOut: imagePollSlots?.timed_out ?? 0,
    },
    {
      key: 'memory_finalizers',
      available: imageMemoryFinalizers?.available === true && imageMemoryFinalizers.limit > 0,
      detailsAvailable: imageMemoryFinalizers?.available === true,
      utilization: metricUtilizationPercent(
        imageMemoryFinalizers?.active ?? 0,
        imageMemoryFinalizers?.limit ?? 0
      ),
      current: imageMemoryFinalizers?.active ?? 0,
      limit: imageMemoryFinalizers?.limit || '-',
      queued: imageMemoryFinalizers?.queued ?? 0,
      peak: imageMemoryFinalizers?.peak_active ?? 0,
      rejected:
        (imageMemoryFinalizers?.immediate_rejects ?? 0) +
        (imageMemoryFinalizers?.queue_rejects ?? 0),
      timedOut: imageMemoryFinalizers?.timed_out ?? 0,
    },
  ];
  const imageTuningHints: string[] = [];
  if (
    imageInFlight?.available &&
    imageInFlight.limit > 0 &&
    (metricUtilizationPercent(imageInFlight.active, imageInFlight.limit) ?? 0) >= 80 &&
    imageInFlight.queued > 0
  ) {
    imageTuningHints.push('lifecycle');
  }
  if (
    imagePollSlots?.available &&
    imagePollSlots.limit > 0 &&
    imagePollSlots.capacity_details_available &&
    (imagePollSlots.queued > 0 ||
      (metricUtilizationPercent(imagePollSlots.active, imagePollSlots.limit) ?? 0) >= 90)
  ) {
    imageTuningHints.push('poll');
  }
  const imageMemoryUtilization = metricUtilizationPercent(
    imageMemory?.processing_bytes ?? 0,
    imageMemory?.capacity_bytes ?? 0
  );
  if (
    imageMemoryFinalizers?.available &&
    imageMemoryFinalizers.limit > 0 &&
    imageMemoryFinalizers.queued > 0 &&
    imageMemoryUtilization !== null &&
    imageMemoryUtilization < 80
  ) {
    imageTuningHints.push('memory_finalizer');
  }
  if (
    imageMemory?.available &&
    imageMemory.capacity_bytes > 0 &&
    ((imageMemoryUtilization ?? 0) >= 85 || imageMemory.waiting_tasks > 0)
  ) {
    imageTuningHints.push('memory');
  }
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
