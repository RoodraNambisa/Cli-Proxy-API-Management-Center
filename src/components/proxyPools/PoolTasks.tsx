import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconCheck, IconX } from '@/components/ui/icons';
import type { ProxyCheckResult } from '@/types';
import { proxyPoolsApi } from '@/services/api';
import { formatTime, hasIssues, taskIsActive, poolTask, type PoolTask } from './poolView';
import { NoMatches, PoolToolbar, type ListFilter } from './PoolSearch';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

type WatcherProps = {
  pool: string;
  id: string;
  onSnapshot: (task: PoolTask) => void;
  onFailure: (pool: string, id: string, error: unknown) => boolean;
  delayFirstRead: boolean;
};

// A slow or unavailable pool must not reset the read schedule of any other pool.
export function PoolTaskWatcher({ pool, id, onSnapshot, onFailure, delayFirstRead }: WatcherProps) {
  const [delay] = useState(delayFirstRead);
  const accept = useEffectEvent(onSnapshot);
  const retry = useEffectEvent(onFailure);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let failures = 0;
    const read = async () => {
      try {
        const raw = await proxyPoolsApi.getCheckTask(pool, id, signal);
        if (signal.aborted) return;
        const task = poolTask(pool, raw, id);
        accept(task);
        if (task.terminal) return;
        failures = 0;
      } catch (error) {
        if (signal.aborted || !retry(pool, id, error)) return;
        failures++;
      }
      if (!signal.aborted)
        timer = window.setTimeout(
          () => void read(),
          Math.min(30_000, 1000 * 2 ** Math.min(failures, 5))
        );
    };
    if (delay) timer = window.setTimeout(() => void read(), 1000);
    else void read();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [pool, id, delay]);
  return null;
}

export function TaskProgress({ task }: { task: PoolTask }) {
  const { t } = useTranslation();
  const { processed, total, succeeded = 0, failed = 0 } = task.progress;
  const label = t('proxy_pools.task_progress', {
    completed: processed,
    total: total ?? '—',
    succeeded,
    failed,
    running: task.terminal ? 0 : (task.raw?.running ?? '—'),
  });
  const state =
    task.status === 'completed_with_errors' ||
    task.status === 'canceled' ||
    task.status === 'canceling'
      ? t('proxy_workspace.' + task.status)
      : t('proxy_pools.task_status.' + task.status);
  return (
    <div className={styles.taskProgress} data-status={task.status} data-issues={hasIssues(task)}>
      <strong>{state}</strong>
      <progress
        value={total !== null ? processed : task.terminal ? 0 : undefined}
        max={total || 1}
        aria-label={task.pool}
        aria-valuetext={label}
      />
      <span>{label}</span>
    </div>
  );
}

export function CheckResults({
  results,
  truncated,
}: {
  results: ProxyCheckResult[];
  truncated?: boolean;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [failedOnly, setFailedOnly] = useState(false);
  const failures = results.filter((result) => !result.ok);
  const shown = failedOnly ? failures : results;
  if (!results.length && !truncated) return null;
  return (
    <div className={styles.resultGroup}>
      {truncated && <p className={styles.fieldHint}>{t('proxy_pools.results_truncated')}</p>}
      {results.length > 0 && (
        <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary>{t('proxy_workspace.results', { count: results.length })}</summary>
          {expanded && (
            <>
              {(failures.length > 0 || failedOnly) && (
                <label className={styles.resultFilter}>
                  <input
                    type="checkbox"
                    checked={failedOnly}
                    onChange={(event) => setFailedOnly(event.target.checked)}
                  />
                  {t('proxy_workspace.failed_only', { count: failures.length })}
                </label>
              )}
              <ul
                className={styles.checkResults}
                tabIndex={0}
                aria-label={t('proxy_workspace.results', { count: shown.length })}
              >
                {shown.map((result, index) => (
                  <li key={index}>
                    <span className={result.ok ? styles.checkOk : styles.checkFailed}>
                      {result.ok ? <IconCheck size={14} /> : <IconX size={14} />}
                      <span>
                        {result.entry}
                        {result.port ? ':' + result.port : ''}
                      </span>
                      <span className={styles.srOnly}>
                        {t(result.ok ? 'common.success' : 'common.failure')}
                      </span>
                    </span>
                    <span>
                      {[result.ip, result.loc, result.colo].filter(Boolean).join(' / ') || '—'}
                    </span>
                    <span>{[result.http, result.tls].filter(Boolean).join(' / ') || '—'}</span>
                    <span>{result.elapsed_ms === undefined ? '—' : result.elapsed_ms + ' ms'}</span>
                    {!result.ok && (
                      <span className={styles.resultError}>
                        {result.message || result.error || '—'}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
    </div>
  );
}

export type TaskFilter = ListFilter & { pool?: string };

type PoolTasksProps = {
  tasks: PoolTask[];
  readFailed: boolean;
  legacyResults: Record<string, ProxyCheckResult[]>;
  filter: TaskFilter;
  setFilter: (value: TaskFilter) => void;
  loading: boolean;
  unsupported: boolean;
};

export function PoolTasks({
  tasks,
  legacyResults,
  readFailed,
  filter,
  setFilter,
  loading,
  unsupported,
}: PoolTasksProps) {
  const { t } = useTranslation();
  const term = filter.query.trim().toLowerCase();
  const rows = [
    ...tasks.map((task) => ({
      task,
      active: taskIsActive(task),
      issues: hasIssues(task),
      name: task.pool,
      results: task.raw?.results ?? [],
    })),
    ...Object.entries(legacyResults)
      .filter(([, results]) => results.length > 0)
      .map(([name, results]) => ({
        task: undefined,
        active: false,
        issues: hasIssues(undefined, undefined, results),
        name,
        results,
      })),
  ];
  const matches = rows.filter(
    ({ name, task }) =>
      (!filter.pool || name === filter.pool) &&
      (!term || name.toLowerCase().includes(term) || task?.id.toLowerCase().includes(term))
  );
  const shown = matches
    .filter((row) => filter.scope === 'all' || row[filter.scope])
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        (b.task?.created_at ?? '').localeCompare(a.task?.created_at ?? '')
    );
  return (
    <section className={styles.viewSection} aria-label={t('proxy_workspace.tasks')}>
      <PoolToolbar
        label={t('proxy_workspace.search_tasks')}
        items={matches}
        value={filter}
        onChange={setFilter}
      >
        {filter.pool && (
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('proxy_workspace.clear_filters') + ' ' + filter.pool}
            onClick={() => setFilter({ query: filter.query, scope: filter.scope })}
          >
            {filter.pool}
            <IconX size={14} />
          </Button>
        )}
      </PoolToolbar>
      {unsupported && (
        <div className={styles.compatibilityNotice}>{t('proxy_pools.legacy_sync_warning')}</div>
      )}
      {loading && !rows.length ? (
        <div role="status">{t('common.loading')}</div>
      ) : !rows.length ? (
        !readFailed && <div className={styles.emptyState}>{t('proxy_workspace.no_tasks')}</div>
      ) : !shown.length ? (
        <NoMatches reset={() => setFilter({ scope: 'all', query: '' })} />
      ) : (
        <div className={styles.poolList}>
          {shown.map(({ task, name, results }) => (
            <article key={JSON.stringify([name, task?.id])} className={styles.poolItem}>
              <div className={styles.taskHeading}>
                <h2>{name}</h2>
                {task && <span>{task.id}</span>}
                <span>
                  {formatTime(
                    task?.completed_at ||
                      task?.started_at ||
                      task?.created_at ||
                      results[0]?.checked_at
                  )}
                </span>
              </div>
              {task && (
                <>
                  <TaskProgress task={task} />
                  <div className={styles.taskScope}>
                    {task.raw &&
                      t('proxy_pools.task_scope', {
                        bound: task.raw.bound,
                        sampled: task.raw.sampled,
                      })}
                    {task.error && (
                      <strong>
                        {t('management_tasks_api.' + task.error.code, {
                          defaultValue: t('management_tasks_api.proxy_check_failed'),
                        })}
                      </strong>
                    )}
                  </div>
                </>
              )}
              <CheckResults results={results} truncated={task?.raw?.results_truncated} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
