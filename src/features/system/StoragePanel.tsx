import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { supportsUsageMemoryRetention, usageMemoryFields } from '@/features/config/usageMemory';
import { LogPruneDialog } from '@/features/logViewer/LogPruneDialog';
import { useConfigStore } from '@/stores/useConfigStore';
import type { HistoryPruneRequest } from '@/types';
import { formatBytes, formatDate } from './format';
import {
  pruneTask,
  type PruneTask,
  type StorageKind,
  type useStorageHistory,
} from './useStorageHistory';
import styles from './StartupHistoryPanel.module.scss';

type StorageState = ReturnType<typeof useStorageHistory>;

function TaskProgress({ task, primary }: { task: PruneTask; primary: boolean }) {
  const { t, i18n } = useTranslation();
  const { processed, total } = task.progress;
  const active = !task.terminal;
  const status =
    task.status === 'completed_with_errors' ||
    task.status === 'canceled' ||
    task.status === 'canceling'
      ? t('system_workspace.' + task.status)
      : t('system_info.history_storage.task_status.' + task.status);
  const date = task.completed_at || task.started_at || task.created_at;
  const determinate = total !== null && total > 0 && processed <= total;
  return (
    <div
      className={styles.taskStatus}
      data-status={task.status}
      data-testid={primary ? 'usage-prune-task' : undefined}
    >
      <div className={styles.taskLine}>
        <strong>
          {t('system_workspace.usage_cleanup')} · {status}
        </strong>
        {task.id && <code>{task.id}</code>}
        {task.policy && task.policy.older_than_days > 0 && (
          <span>{t('system_workspace.task_retention', { days: task.policy.older_than_days })}</span>
        )}
        {task.policy && task.policy.max_storage_megabytes > 0 && (
          <span>
            {t('system_workspace.task_limit', { megabytes: task.policy.max_storage_megabytes })}
          </span>
        )}
        {date && <time dateTime={date}>{formatDate(date, i18n.language)}</time>}
      </div>
      <div className={styles.taskLine}>
        <span>
          {t('system_workspace.processed', { count: processed })}
          {determinate ? ' / ' + total.toLocaleString(i18n.language) : ''}
        </span>
        {active ? (
          <>
            <progress
              aria-label={status}
              max={determinate ? total : undefined}
              value={determinate ? processed : undefined}
            />
            <span>{t('system_info.history_storage.task_background')}</span>
          </>
        ) : task.status === 'completed' ? (
          <span>{t('system_info.history_storage.task_removed', { count: task.pruned })}</span>
        ) : (
          task.error && (
            <span role="alert">
              {task.error.message} ({task.error.code})
            </span>
          )
        )}
      </div>
    </div>
  );
}

function CleanupForm({
  kind,
  days,
  megabytes,
  blocked,
  storage,
}: {
  kind: StorageKind;
  days: number;
  megabytes: number;
  blocked: boolean;
  storage: StorageState;
}) {
  const { t } = useTranslation();
  const [age, setAge] = useState(String(days));
  const [size, setSize] = useState(String(megabytes));
  const request: HistoryPruneRequest = {
    older_than_days: Number(age),
    max_storage_megabytes: Number(size),
  };
  const valid =
    [age, size].every(
      (value) => value.trim() && Number.isSafeInteger(Number(value)) && Number(value) >= 0
    ) &&
    (request.older_than_days > 0 || request.max_storage_megabytes > 0);
  const disabled =
    blocked ||
    storage.loading ||
    Boolean(storage.cleaning) ||
    Boolean(storage.error) ||
    (kind === 'usage' && storage.task !== null && !storage.task.terminal);
  return (
    <details className={styles.cleanup}>
      <summary>{t('system_workspace.' + kind + '_cleanup')}</summary>
      <div className={styles.cleanupForm}>
        <Input
          type="number"
          min={0}
          step={1}
          label={t('system_info.history_storage.older_than_days')}
          value={age}
          onChange={(event) => setAge(event.target.value)}
        />
        <Input
          type="number"
          min={0}
          step={1}
          label={t('system_info.history_storage.max_megabytes')}
          value={size}
          onChange={(event) => setSize(event.target.value)}
        />
        <Button
          type="button"
          variant="danger"
          size="sm"
          loading={storage.cleaning === kind}
          disabled={disabled || !valid}
          onClick={() => storage.confirmCleanup(kind, request)}
        >
          {t('system_info.history_storage.cleanup_' + kind)}
        </Button>
      </div>
      <p role={valid ? undefined : 'status'}>
        {valid
          ? t('system_workspace.policy_hint')
          : t('management_tasks_api.usage_prune_invalid_request')}
      </p>
    </details>
  );
}

export function StoragePanel({ storage, blocked }: { storage: StorageState; blocked: boolean }) {
  const { t, i18n } = useTranslation();
  const { history, loading, cleaning, task, unsupported, error, taskError, cleanupError, refresh } =
    storage;
  const config = useConfigStore((state) => state.config);
  const usage = history?.usage;
  const logs = history?.logs;
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const [pruneOpen, setPruneOpen] = useState(false);
  const canPreview =
    storage.logCleanup === 'preview' &&
    active &&
    !blocked &&
    !cleaning &&
    !error &&
    logs?.storage.available;
  if (pruneOpen && !canPreview) setPruneOpen(false);
  const date = (value: string | null) => formatDate(value, i18n.language);
  const size = (storage: { available: boolean; total_bytes: number }) =>
    storage.available ? formatBytes(storage.total_bytes) : '—';
  const recent =
    usage?.prune_tasks.recent.filter((entry) => entry.task_id !== task?.id).map(pruneTask) ?? [];
  const issues = recent.filter(
    (item) => item.status === 'failed' || item.status === 'completed_with_errors'
  );
  const restore = usage?.restore;
  const restoreLabel = restore
    ? t('system_info.history_storage.restore.' + restore.status, {
        defaultValue: restore.status || '—',
      })
    : '';
  const showRestore =
    restore && (restore.active || ['failed', 'pending', 'running'].includes(restore.status));
  return (
    <>
      {task && task.status !== 'completed' && <TaskProgress task={task} primary />}
      {issues.map((item) => (
        <TaskProgress key={item.id} task={item} primary={false} />
      ))}
      {showRestore && (
        <div className={styles.taskStatus} data-status={restore.status} role="status">
          <div className={styles.taskLine}>
            <strong>
              {t('system_info.history_storage.restore_status')} · {restoreLabel}
            </strong>
            <span>
              {t('system_workspace.restored', { added: restore.added, skipped: restore.skipped })}
            </span>
            {restore.error_code && <code>{restore.error_code}</code>}
          </div>
        </div>
      )}
      {taskError && (
        <div role="alert" className={styles.error}>
          {t('system_workspace.task_unconfirmed')} · {taskError}
          <Button
            variant="secondary"
            size="sm"
            disabled={loading || Boolean(cleaning)}
            onClick={refresh}
          >
            {t('system_workspace.retry_status')}
          </Button>
        </div>
      )}
      {[cleanupError, error].map(
        (message, index) =>
          message && (
            <div key={index} role="alert" className={styles.error}>
              {message}
            </div>
          )
      )}
      <Card
        collapsible
        defaultOpen={false}
        title={
          <>
            <span>{t('system_info.history_storage.title')}</span>
            <span className={styles.summary}>
              {unsupported ? (
                t('system_info.history_storage.unsupported')
              ) : usage && logs ? (
                <>
                  {t('system_workspace.usage')} {size(usage.storage)} · {t('system_workspace.logs')}{' '}
                  {size(logs.storage)}
                </>
              ) : loading ? (
                t('common.loading')
              ) : (
                t('system_info.history_storage.unavailable')
              )}
            </span>
          </>
        }
        extra={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={refresh}
            loading={loading}
            disabled={Boolean(cleaning)}
          >
            {t('common.refresh')}
          </Button>
        }
      >
        {task?.status === 'completed' && <TaskProgress task={task} primary />}
        {usage && logs && (
          <div data-testid="history-storage">
            {blocked && (
              <div className={styles.readOnlyNotice}>
                {t('system_info.history_storage.startup_read_only')}
              </div>
            )}
            <div className={styles.historyGrid}>
              <article className={styles.historyPanel}>
                <header>
                  <div>
                    <h3>{t('system_info.history_storage.usage_title')}</h3>
                    <p>
                      {t(
                        usage.collection_enabled
                          ? 'system_info.history_storage.collection_on'
                          : 'system_info.history_storage.collection_off'
                      )}
                      {' · '}
                      {t(
                        usage.persistence_enabled
                          ? 'system_info.history_storage.persistence_on'
                          : 'system_info.history_storage.persistence_off'
                      )}
                    </p>
                  </div>
                  <strong>{size(usage.storage)}</strong>
                </header>
                <dl className={styles.statGrid}>
                  <div>
                    <dt>{t('system_info.history_storage.detail_count')}</dt>
                    <dd>{usage.detail_count.toLocaleString(i18n.language)}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.history_storage.total_requests')}</dt>
                    <dd>{usage.total_requests.toLocaleString(i18n.language)}</dd>
                  </div>
                  {config &&
                    supportsUsageMemoryRetention(config.raw) &&
                    usageMemoryFields.map(({ field, id, labelKey, defaultValue }) => {
                      const value = config[field] || defaultValue;
                      return (
                        <div key={id}>
                          <dt>
                            <a href={`#/config?section=${id}`}>{t(labelKey)}</a>
                          </dt>
                          <dd>
                            {value === 0
                              ? t('system_info.history_storage.no_expiry')
                              : value.toLocaleString(i18n.language)}
                          </dd>
                        </div>
                      );
                    })}
                  <div>
                    <dt>{t('system_info.history_storage.restore_status')}</dt>
                    <dd>{restoreLabel}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.history_storage.history_range')}</dt>
                    <dd>
                      {usage.oldest_at || usage.newest_at
                        ? date(usage.oldest_at) + ' – ' + date(usage.newest_at)
                        : '—'}
                    </dd>
                  </div>
                </dl>
                <p className={styles.storageCaveat}>
                  {t('system_info.history_storage.usage_storage_caveat')}
                </p>
                <CleanupForm
                  kind="usage"
                  days={usage.detail_retention_days}
                  megabytes={usage.max_storage_megabytes}
                  key={usage.detail_retention_days + '-' + usage.max_storage_megabytes}
                  storage={storage}
                  blocked={blocked}
                />
              </article>
              <article className={styles.historyPanel}>
                <header>
                  <div>
                    <h3>
                      <a href="#/config?section=config-logging">
                        {t('system_info.history_storage.logs_title')}
                      </a>
                    </h3>
                    <p>
                      {t(
                        logs.file_logging_enabled
                          ? 'system_info.history_storage.file_logging_on'
                          : 'system_info.history_storage.file_logging_off'
                      )}
                    </p>
                  </div>
                  <strong>{size(logs.storage)}</strong>
                </header>
                <dl className={styles.statGrid}>
                  <div>
                    <dt>{t('system_info.history_storage.file_count')}</dt>
                    <dd>
                      {logs.storage.available
                        ? logs.storage.file_count.toLocaleString(i18n.language)
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('system_info.history_storage.oldest_file')}</dt>
                    <dd>{date(logs.storage.oldest_at)}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.history_storage.newest_file')}</dt>
                    <dd>{date(logs.storage.newest_at)}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.history_storage.policy')}</dt>
                    <dd>
                      {logs.retention_days} d / {logs.max_total_size_mb} MiB
                    </dd>
                  </div>
                </dl>
                <p className={styles.storageCaveat}>
                  {t('observability_workspace.storage_scope')}{' '}
                  <a href="#/logs?tab=files">{t('observability_workspace.request_files')}</a>
                </p>
                {storage.logCleanup === 'legacy' ? (
                  <CleanupForm
                    kind="logs"
                    days={logs.retention_days}
                    megabytes={logs.max_total_size_mb}
                    key={logs.retention_days + '-' + logs.max_total_size_mb}
                    storage={storage}
                    blocked={blocked || !active}
                  />
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-haspopup="dialog"
                    disabled={!canPreview || loading}
                    onClick={() => {
                      if (storage.canPreviewLogs()) setPruneOpen(true);
                    }}
                  >
                    {t(
                      storage.logCleanup === 'preview'
                        ? 'system_workspace.logs_cleanup'
                        : 'system_info.history_storage.cleanup_logs'
                    )}
                  </Button>
                )}
              </article>
            </div>
          </div>
        )}
      </Card>
      {pruneOpen && canPreview && (
        <LogPruneDialog
          initialKind="all"
          onClose={() => setPruneOpen(false)}
          onPruned={storage.onLogsPruned}
        />
      )}
    </>
  );
}
