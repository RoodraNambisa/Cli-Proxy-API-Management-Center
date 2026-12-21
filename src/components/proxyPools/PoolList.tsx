import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconRefreshCw,
  IconTrash2,
  IconUpload,
} from '@/components/ui/icons';
import type { ProxyPool, ProxyPoolStatus, ProxyCheckResult } from '@/types';
import {
  formatTime,
  hasIssues,
  matchesPool,
  normalizeCheckSample,
  taskIsActive,
  type PoolTask,
} from './poolView';
import { NoMatches, PoolToolbar, type ListFilter } from './PoolSearch';
import { CheckResults, TaskProgress } from './PoolTasks';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

type PoolActions = {
  disabled: boolean;
  onEdit: (pool: ProxyPool, mode?: 'import') => void;
  onCopy: (pool: ProxyPool) => void;
  onDelete: (pool: ProxyPool) => void;
  onCheck: (pool: ProxyPool) => void;
  onViewTasks: (name: string) => void;
  onSample: (name: string, value: string) => void;
};

type PoolRowProps = PoolActions & {
  pool: ProxyPool;
  status?: ProxyPoolStatus;
  task?: PoolTask;
  results?: ProxyCheckResult[];
  sample: string;
  checking: boolean;
};

function PoolRow({
  pool,
  status,
  task,
  results,
  sample,
  checking,
  disabled,
  onEdit,
  onCopy,
  onDelete,
  onCheck,
  onViewTasks,
  onSample,
}: PoolRowProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <article className={styles.poolItem} aria-labelledby={id} data-pool={pool.name}>
      <div className={styles.poolHeader}>
        <div className={styles.poolTitle}>
          <h2 id={id}>{pool.name}</h2>
          <span>{t('proxy_pools.pool_entry_count', { count: pool.entries.length })}</span>
        </div>
        <div className={styles.rowActions}>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => onEdit(pool, 'import')}
          >
            <IconUpload size={14} />
            {t('proxy_transfer.import')}
          </Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onCopy(pool)}>
            <IconCopy size={14} />
            {t('proxy_transfer.copy')}
          </Button>
          <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onEdit(pool)}>
            {t('common.edit')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-controls={id + '-details'}
            onClick={() => setExpanded(!expanded)}
          >
            {t('proxy_workspace.details')}
            {expanded ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </Button>
        </div>
      </div>
      <div className={styles.poolSummary}>
        <div className={styles.metrics}>
          {status ? (
            <>
              <span>{t('proxy_pools.binding_count', { count: status.binding_count })}</span>
              <span className={status.healthy_count ? styles.healthyText : undefined}>
                {t('proxy_pools.healthy_count', { count: status.healthy_count ?? 0 })}
              </span>
              <span className={status.unhealthy_count ? styles.unhealthyText : undefined}>
                {t('proxy_pools.unhealthy_count', { count: status.unhealthy_count ?? 0 })}
              </span>
              {status.unknown_count > 0 && (
                <span>
                  {t('proxy_pools.health.unknown')} {status.unknown_count}
                </span>
              )}
              {status.last_check_at && (
                <span>
                  {t('proxy_pools.last_check', { time: formatTime(status.last_check_at) })}
                </span>
              )}
            </>
          ) : (
            <span>{t('proxy_workspace.status_pending')}</span>
          )}
        </div>
        <div className={styles.checkActions}>
          <label className={styles.checkSampleField}>
            <span>{t('proxy_pools.unbound_sample_label')}</span>
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              className="input"
              value={sample}
              onChange={(event) => onSample(pool.name, event.target.value)}
              onBlur={() => onSample(pool.name, String(normalizeCheckSample(sample)))}
              disabled={disabled || checking}
            />
          </label>
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled}
            loading={checking}
            onClick={() => onCheck(pool)}
          >
            {!checking && <IconRefreshCw size={14} />} {t('proxy_pools.check_pool')}
          </Button>
        </div>
      </div>
      {status?.check_running && (
        <div className={styles.roundProgress}>
          <progress
            aria-label={t('proxy_pools.task_status.running')}
            value={status.check_total ? (status.check_completed ?? 0) : undefined}
            max={status.check_total || 1}
          />
          <span>
            {t('proxy_pools.round_progress', {
              completed: status.check_completed ?? 0,
              total: status.check_total ?? 0,
              failed: status.check_failed ?? 0,
            })}
          </span>
        </div>
      )}
      {task && (
        <div className={styles.latestTask}>
          <TaskProgress task={task} />
          <Button variant="ghost" size="sm" onClick={() => onViewTasks(pool.name)}>
            {t('proxy_workspace.view_tasks')}
          </Button>
        </div>
      )}
      {!!results?.length && <CheckResults results={results} />}
      <div id={id + '-details'} hidden={!expanded}>
        {expanded && (
          <div className={styles.poolDetails}>
            <div className={styles.metrics}>
              <span>
                {t('proxy_pools.check_interval', {
                  seconds: pool['check-interval-seconds'] ?? 300,
                })}
              </span>
              <span>
                {t('proxy_pools.next_check', { time: formatTime(status?.next_check_at) })}
              </span>
              {!status?.check_running && (status?.check_total ?? 0) > 0 && (
                <span>
                  {t('proxy_pools.round_progress', {
                    completed: status?.check_completed ?? 0,
                    total: status?.check_total ?? 0,
                    failed: status?.check_failed ?? 0,
                  })}
                </span>
              )}
              <span>{t('proxy_pools.bind_attempts', { count: pool['bind-attempts'] ?? 3 })}</span>
              {pool['spread-bindings'] && <span>{t('proxy_pools.spread_bindings_enabled')}</span>}
            </div>
            <div className={styles.metrics}>
              <span>{t('proxy_pools.schedule_after_completion')}</span>
              <span>{t('proxy_pools.check_scope', { count: normalizeCheckSample(sample) })}</span>
            </div>
            <div className={styles.entrySummary}>
              <span>{t('proxy_pools.entries_title')}</span>
              <span>{pool.entries.map((entry) => entry.id).join(', ')}</span>
            </div>
            <Button
              className={styles.deletePool}
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onDelete(pool)}
            >
              <IconTrash2 size={14} />
              {t('proxy_pools.delete_pool_title')}
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

type PoolListProps = PoolActions & {
  pools: ProxyPool[];
  statuses: Record<string, ProxyPoolStatus>;
  tasks: Record<string, PoolTask[]>;
  results: Record<string, ProxyCheckResult[]>;
  samples: Record<string, string>;
  checkingPools: ReadonlySet<string>;
  onVisible?: (name: string) => void;
  loading: boolean;
  filter: ListFilter;
  setFilter: (value: ListFilter) => void;
  onSettings?: () => void;
  unsupported: boolean;
};

export function PoolList({
  pools,
  statuses,
  tasks,
  results,
  samples,
  checkingPools,
  onVisible,
  loading,
  filter,
  setFilter,
  onSettings,
  unsupported,
  ...actions
}: PoolListProps) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!onVisible || !list.current) return;
    const rows = list.current.querySelectorAll<HTMLElement>('[data-pool]');
    const request = (row: HTMLElement) => {
      if (row.dataset.pool) onVisible(row.dataset.pool);
    };
    if (typeof IntersectionObserver === 'undefined') {
      rows.forEach(request);
      return;
    }
    let subscribed = true;
    const observer = new IntersectionObserver((entries) => {
      if (!subscribed) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        request(entry.target as HTMLElement);
      }
    });
    rows.forEach((row) => observer.observe(row));
    return () => {
      subscribed = false;
      observer.disconnect();
    };
  }, [filter.query, filter.scope, onVisible, pools]);
  const matches = pools
    .filter((pool) => matchesPool(pool, filter.query))
    .map((pool) => {
      const task = tasks[pool.name]?.[0];
      const status = statuses[pool.name];
      const checking = checkingPools.has(pool.name) || taskIsActive(task);
      return {
        pool,
        task,
        status,
        checking,
        active: checking || !!status?.check_running,
        issues: hasIssues(task, status, results[pool.name]),
      };
    });
  const shown = matches.filter((item) => filter.scope === 'all' || item[filter.scope]);
  return (
    <section className={styles.viewSection} aria-label={t('proxy_pools.pool_list_title')}>
      <PoolToolbar
        label={t('proxy_workspace.search_pools')}
        items={matches}
        value={filter}
        onChange={setFilter}
      >
        {onSettings && (
          <Button variant="secondary" size="sm" onClick={onSettings}>
            {t('proxy_workspace.health_settings')}
          </Button>
        )}
      </PoolToolbar>
      {unsupported && (
        <div className={styles.compatibilityNotice}>{t('proxy_pools.legacy_sync_warning')}</div>
      )}
      {loading && !pools.length ? (
        <div role="status">{t('common.loading')}</div>
      ) : !pools.length ? (
        <div className={styles.emptyState}>{t('proxy_pools.pool_empty')}</div>
      ) : !shown.length ? (
        <NoMatches reset={() => setFilter({ scope: 'all', query: '' })} />
      ) : (
        <div ref={list} className={styles.poolList}>
          {shown.map(({ pool, task, status, checking }) => (
            <PoolRow
              key={pool.name}
              pool={pool}
              task={task}
              status={status}
              checking={checking}
              results={results[pool.name]}
              sample={samples[pool.name] ?? '10'}
              {...actions}
            />
          ))}
        </div>
      )}
    </section>
  );
}
