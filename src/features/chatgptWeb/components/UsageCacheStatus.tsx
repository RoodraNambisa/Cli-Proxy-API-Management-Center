import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { IconRefreshCw } from '@/components/ui/icons';
import type { ChatGptWebUsageSnapshot } from '@/types';
import {
  parseNonNegativeInteger,
  parsePositiveInteger,
  type UsageDraft,
  type UsageCacheSupport,
} from './usageCacheDraft';
import styles from './ChatGptWebUsageCachePanel.module.scss';

const formatBytes = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
};

const formatTimestamp = (value: string | null | undefined, locale: string): string => {
  if (!value) return '-';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? '-'
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(parsed);
};

const ownershipStatusKey = (status?: string): string => {
  if (status === 'owned') return 'chatgpt_web.usage_cache.ownership_owned';
  if (status) return 'chatgpt_web.usage_cache.ownership_unknown';
  return 'chatgpt_web.usage_cache.not_initialized';
};

function CacheCapacity({
  stats,
  maxDiskMB,
}: {
  stats: ChatGptWebUsageSnapshot['stats'];
  maxDiskMB: string;
}) {
  const { t } = useTranslation();
  const maxDiskBytes = (parsePositiveInteger(maxDiskMB) ?? 0) * 1024 * 1024;
  const diskPercent =
    maxDiskBytes > 0 ? Math.min(100, (stats.active_disk_bytes / maxDiskBytes) * 100) : 0;

  return (
    <>
      <div className={styles.capacity}>
        <div>
          <span>{t('chatgpt_web.usage_cache.disk_usage')}</span>
          <strong>
            {formatBytes(stats?.active_disk_bytes ?? 0)} / {formatBytes(maxDiskBytes)}
          </strong>
        </div>
        <div className={styles.capacityTrack} aria-label={t('chatgpt_web.usage_cache.disk_usage')}>
          <span style={{ width: `${diskPercent}%` }} />
        </div>
      </div>
      <dl className={styles.statusGrid}>
        {[
          [
            'active_memory',
            `${stats?.active_memory_entries ?? 0} / ${formatBytes(stats?.active_memory_bytes ?? 0)}`,
          ],
          [
            'active_disk',
            `${stats?.active_disk_entries ?? 0} / ${formatBytes(stats?.active_disk_bytes ?? 0)}`,
          ],
          ['peak_disk', formatBytes(stats?.peak_disk_bytes ?? 0)],
          ['successful', stats?.successful_calculations ?? 0],
          ['discarded', stats?.failed_discards ?? 0],
          ['rejected', stats?.capacity_rejections ?? 0],
          ['resource_rejected', stats?.resource_rejections ?? 0],
          ['write_errors', stats?.write_errors ?? 0],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{t(`chatgpt_web.usage_cache.status.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function CacheOwnership({ stats }: { stats: ChatGptWebUsageSnapshot['stats'] }) {
  const { t, i18n } = useTranslation();
  return (
    <div className={styles.ownership}>
      <div className={styles.filesystemHeading}>
        <div>
          <span>{t('chatgpt_web.usage_cache.instance_directory')}</span>
          <strong>{stats?.instance_directory || '-'}</strong>
        </div>
        <span className={styles.filesystemState}>
          {t(ownershipStatusKey(stats?.ownership_status))}
        </span>
      </div>
      <dl className={styles.statusGrid}>
        {[
          ['orphan_directories', stats?.orphan_directory_count ?? 0],
          ['orphan_files', stats?.orphan_file_count ?? 0],
          ['orphan_bytes', formatBytes(stats?.orphan_bytes ?? 0)],
          ['retained_orphan_bytes', formatBytes(stats?.retained_orphan_bytes ?? 0)],
          ['legacy_directories', stats?.legacy_directory_count ?? 0],
          ['legacy_files', stats?.legacy_file_count ?? 0],
          ['legacy_bytes', formatBytes(stats?.legacy_bytes ?? 0)],
          ['cleanup_count', stats?.cleanup_count ?? 0],
          ['cleanup_errors', stats?.cleanup_errors ?? 0],
          [
            'last_cleanup_at',
            formatTimestamp(stats?.last_cleanup_at, i18n.resolvedLanguage || i18n.language || 'en'),
          ],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{t(`chatgpt_web.usage_cache.status.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type StatusProps = {
  snapshot: ChatGptWebUsageSnapshot | null;
  draft: UsageDraft;
  support: UsageCacheSupport;
  loading: boolean;
  loadError: string;
  refreshDisabled: boolean;
  onRefresh: () => void;
};

export function UsageCacheStatus({
  snapshot,
  draft,
  support,
  loading,
  loadError,
  refreshDisabled,
  onRefresh,
}: StatusProps) {
  const { t } = useTranslation();
  const resourceGuardSupported = support.resourceGuard === 'supported';
  const orphanCleanupSupported = support.orphanCleanup === 'supported';
  const filesystem = snapshot?.filesystem;
  const filesystemReady = filesystem?.status === 'ok' && filesystem.total_bytes > 0;
  const filesystemPercent = filesystemReady
    ? Math.min(100, Math.max(0, filesystem.used_percent))
    : 0;
  const minAvailableBytes = (parseNonNegativeInteger(draft.minAvailableDiskMB) ?? 0) * 1024 * 1024;
  const maxUsedPercent = parsePositiveInteger(draft.maxFilesystemUsedPercent) ?? 100;
  const resourcePressure =
    draft.cacheEnabled &&
    resourceGuardSupported &&
    draft.resourceGuardEnabled &&
    filesystemReady &&
    (filesystem.available_bytes <= minAvailableBytes || filesystem.used_percent >= maxUsedPercent);

  return (
    <>
      {resourcePressure ? (
        <p className={styles.validationError} role="status">
          {t('chatgpt_web.usage_cache.resource_pressure')}
        </p>
      ) : null}
      <p className={styles.securityNotice}>
        {t(
          orphanCleanupSupported
            ? 'chatgpt_web.usage_cache.security_notice'
            : 'chatgpt_web.usage_cache.security_notice_legacy'
        )}
      </p>

      <div className={styles.statusHeading}>
        <div>
          <h3>{t('chatgpt_web.usage_cache.status_title')}</h3>
          <p>{t('chatgpt_web.usage_cache.status_description')}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          loading={loading}
          disabled={refreshDisabled}
        >
          <IconRefreshCw size={15} />
          {t('common.refresh')}
        </Button>
      </div>

      {!snapshot ? (
        <div className={styles.statusEmpty} role={loadError ? 'alert' : undefined}>
          {loading ? <LoadingSpinner size={18} /> : null}
          <span>
            {loadError
              ? `${t('chatgpt_web.usage_cache.load_failed')}: ${loadError}`
              : t('chatgpt_web.usage_cache.loading')}
          </span>
        </div>
      ) : (
        <>
          <CacheCapacity stats={snapshot.stats} maxDiskMB={draft.maxDiskMB} />
          {orphanCleanupSupported ? <CacheOwnership stats={snapshot.stats} /> : null}
          <div className={styles.filesystem}>
            <div className={styles.filesystemHeading}>
              <div>
                <span>{t('chatgpt_web.usage_cache.filesystem_title')}</span>
                <strong>{filesystem?.path || '-'}</strong>
              </div>
              {!filesystemReady ? (
                <span className={styles.filesystemState}>
                  {t(
                    filesystem?.status === 'unavailable'
                      ? 'chatgpt_web.usage_cache.filesystem_unavailable'
                      : 'chatgpt_web.usage_cache.filesystem_unsupported'
                  )}
                </span>
              ) : null}
            </div>
            {filesystemReady ? (
              <>
                <div
                  className={styles.capacityTrack}
                  aria-label={t('chatgpt_web.usage_cache.filesystem_title')}
                >
                  <span style={{ width: `${filesystemPercent}%` }} />
                </div>
                <dl className={styles.filesystemStats}>
                  <div>
                    <dt>{t('chatgpt_web.usage_cache.filesystem_used')}</dt>
                    <dd>{formatBytes(filesystem.used_bytes)}</dd>
                  </div>
                  <div>
                    <dt>{t('chatgpt_web.usage_cache.filesystem_available')}</dt>
                    <dd>{formatBytes(filesystem.available_bytes)}</dd>
                  </div>
                  <div>
                    <dt>{t('chatgpt_web.usage_cache.filesystem_total')}</dt>
                    <dd>{formatBytes(filesystem.total_bytes)}</dd>
                  </div>
                </dl>
              </>
            ) : null}
          </div>
        </>
      )}
    </>
  );
}
