import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import type { SystemFilesystemSnapshot, SystemMetricsSnapshot } from '@/types';
import { formatBytes } from '@/utils/format';
import { formatBytesPerSecond, formatCyclesPerSecond, formatDate, formatPercent } from './format';
import { ImageRuntime } from './ImageRuntime';
import { ImageTasks } from './ImageTasks';
import { useSystemMetrics } from './useSystemMetrics';
import styles from './SystemMetrics.module.scss';

function RuntimeDetails({ systemMetrics }: { systemMetrics: SystemMetricsSnapshot }) {
  const { t, i18n } = useTranslation();
  const formatMetricDate = (value: string | null) => formatDate(value, i18n.language);
  return (
    <>
      <div className={styles.metricsCollectedAt}>
        {t('system_info.metrics_collected_at')}: {formatMetricDate(systemMetrics.collected_at)}
      </div>
      <dl className={styles.metricsGrid}>
        {[
          ['heap_alloc', formatBytes(systemMetrics.runtime.heap_alloc_bytes)],
          ['heap_inuse', formatBytes(systemMetrics.runtime.heap_inuse_bytes)],
          ['runtime_sys', formatBytes(systemMetrics.runtime.runtime_sys_bytes)],
          [
            'resident_set',
            systemMetrics.runtime.resident_set_available
              ? formatBytes(systemMetrics.runtime.resident_set_bytes)
              : '-',
          ],
          ['total_alloc', formatBytes(systemMetrics.runtime.total_alloc_bytes)],
          [
            'allocation_rate',
            systemMetrics.runtime.rates_available
              ? formatBytesPerSecond(systemMetrics.runtime.allocation_bytes_per_second)
              : '-',
          ],
          ['stack_inuse', formatBytes(systemMetrics.runtime.stack_inuse_bytes)],
          ['goroutines', systemMetrics.runtime.goroutines],
          ['gc_cycles', systemMetrics.runtime.gc_cycles],
          [
            'gc_rate',
            systemMetrics.runtime.rates_available
              ? formatCyclesPerSecond(systemMetrics.runtime.gc_cycles_per_second)
              : '-',
          ],
          [
            'gc_pause',
            systemMetrics.runtime.rates_available
              ? formatPercent(systemMetrics.runtime.gc_pause_percent)
              : '-',
          ],
          [
            'process_cpu',
            systemMetrics.runtime.process_cpu_available && systemMetrics.runtime.rates_available
              ? formatPercent(systemMetrics.runtime.process_cpu_percent)
              : '-',
          ],
          [
            'process_cpu_normalized',
            systemMetrics.runtime.process_cpu_available && systemMetrics.runtime.rates_available
              ? formatPercent(systemMetrics.runtime.process_cpu_normalized_percent)
              : '-',
          ],
          [
            'gomaxprocs',
            `${systemMetrics.runtime.gomaxprocs} / ${systemMetrics.runtime.logical_cpus}`,
          ],
          [
            'runtime',
            `${systemMetrics.runtime.go_version} · ${systemMetrics.runtime.goos}/${systemMetrics.runtime.goarch}`,
          ],
          ['last_gc', formatMetricDate(systemMetrics.runtime.last_gc_at)],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{t(`system_info.metrics.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Filesystems({ systemMetrics }: { systemMetrics: SystemMetricsSnapshot }) {
  const { t } = useTranslation();
  const [workingDirectoryOpen, setWorkingDirectoryOpen] = useState(true);
  const filesystemEntries: Array<{
    key: 'working_directory' | 'auth_directory' | 'usage_cache';
    value: SystemFilesystemSnapshot;
  }> = systemMetrics
    ? [
        { key: 'working_directory', value: systemMetrics.filesystems.working_directory },
        { key: 'auth_directory', value: systemMetrics.filesystems.auth_directory },
        { key: 'usage_cache', value: systemMetrics.filesystems.usage_cache },
      ]
    : [];
  return (
    <div className={styles.filesystemList}>
      {filesystemEntries.map(({ key, value }) => {
        const ready = value.status === 'ok' && value.total_bytes > 0;
        const usedPercent = ready ? Math.min(100, Math.max(0, value.used_percent)) : 0;
        const header = (
          <>
            <span className={styles.filesystemHeading}>
              <h3>{t(`system_info.filesystems.${key}`)}</h3>
              <span>{value.path || '-'}</span>
            </span>
            {!ready ? (
              <span className={styles.filesystemStatus}>
                {t(
                  value.status === 'unavailable'
                    ? 'system_info.filesystem_unavailable'
                    : 'system_info.filesystem_unsupported'
                )}
              </span>
            ) : null}
          </>
        );
        const body = ready ? (
          <>
            <div
              className={styles.filesystemTrack}
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={usedPercent}
              aria-label={t(`system_info.filesystems.${key}`)}
            >
              <span style={{ width: `${usedPercent}%` }} />
            </div>
            <dl className={styles.filesystemStats}>
              <div>
                <dt>{t('system_info.filesystem_used')}</dt>
                <dd>{formatBytes(value.used_bytes)}</dd>
              </div>
              <div>
                <dt>{t('system_info.filesystem_available')}</dt>
                <dd>{formatBytes(value.available_bytes)}</dd>
              </div>
              <div>
                <dt>{t('system_info.filesystem_total')}</dt>
                <dd>{formatBytes(value.total_bytes)}</dd>
              </div>
            </dl>
          </>
        ) : null;
        if (key === 'working_directory') {
          return (
            <details
              key={key}
              className={`${styles.filesystemItem} ${styles.filesystemCollapsible}`}
              open={workingDirectoryOpen}
              onToggle={(event) => setWorkingDirectoryOpen(event.currentTarget.open)}
            >
              <summary className={styles.filesystemHeader}>
                {header}
                <span className={styles.sectionChevron} aria-hidden="true" />
              </summary>
              <div className={styles.filesystemCollapsibleContent}>{body}</div>
            </details>
          );
        }
        return (
          <section key={key} className={styles.filesystemItem}>
            <div className={styles.filesystemHeader}>{header}</div>
            {body}
          </section>
        );
      })}
    </div>
  );
}

export function SystemMetricsPanel({
  connected,
  canWrite,
}: {
  connected: boolean;
  canWrite: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { metrics, tasks, tasksOpen, setTasksOpen, hasImages } = useSystemMetrics(connected);
  const data = metrics.snapshot;
  const runtime = data?.runtime;
  const message = metrics.unsupported
    ? t('system_info.metrics_unsupported')
    : metrics.error !== null
      ? [t('system_info.metrics_load_failed'), metrics.error].filter(Boolean).join(' · ')
      : !data
        ? t(metrics.loading ? 'system_info.metrics_loading' : 'system_info.metrics_unavailable')
        : '';
  return (
    <>
      <details
        className="card card-collapsible"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="card-header card-collapsible-summary">
          <span className="title">
            <span>{t('system_info.metrics_title')}</span>
            {message ? (
              <span className={styles.summary} data-alert={metrics.error !== null}>
                {message}
              </span>
            ) : (
              runtime && (
                <span className={styles.summary}>
                  {runtime.rates_available && runtime.process_cpu_available && (
                    <span>CPU {formatPercent(runtime.process_cpu_percent)}</span>
                  )}
                  {runtime.resident_set_available && (
                    <span>RSS {formatBytes(runtime.resident_set_bytes)}</span>
                  )}
                  <span>Heap {formatBytes(runtime.heap_alloc_bytes)}</span>
                  <span>
                    {t('system_info.metrics.goroutines')} {runtime.goroutines}
                  </span>
                </span>
              )
            )}
          </span>
          <span className="card-collapsible-extra">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void metrics.refresh();
              }}
              loading={metrics.loading}
              disabled={!connected}
            >
              {t('common.refresh')}
            </Button>
          </span>
          <span className="card-collapsible-chevron" aria-hidden="true" />
        </summary>
        {open && data && (
          <div className="card-collapsible-content">
            <div className={styles.metricsContent}>
              <RuntimeDetails systemMetrics={data} />
              <Filesystems systemMetrics={data} />
              <ImageRuntime systemMetrics={data} available={hasImages} />
            </div>
          </div>
        )}
      </details>
      {hasImages && data && (
        <ImageTasks
          tasks={tasks}
          open={tasksOpen}
          onOpen={setTasksOpen}
          canWrite={canWrite}
          inFlight={data.chatgpt_web_image_in_flight}
        />
      )}
    </>
  );
}
