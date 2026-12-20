import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { IconRefreshCw } from '@/components/ui/icons';
import type { ChatGptWebAccountInfoSnapshot } from '@/types';
import { formatDateTime } from '@/utils/format';
import styles from './ChatGptWebSentinelPanel.module.scss';

const safeRuntimeCount = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
};

const safeRuntimeLimit = (value: unknown): string => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed).toLocaleString() : '—';
};
const REQUEST_REFRESH_FIELDS = [
  'received',
  'queued',
  'running',
  'scheduler_blocked',
  'deduplicated',
  'succeeded',
  'failed',
  'backpressured',
  'no_start',
  'same_token',
  'probe_succeeded',
  'probe_unauthorized',
  'probe_transient',
  'dead_confirmed',
] as const;

function RuntimeStatusGrid({ snapshot }: { snapshot: ChatGptWebAccountInfoSnapshot }) {
  const { t } = useTranslation();
  const statusItems = [
    { key: 'busy', value: `${snapshot.runtime.busy} / ${snapshot.config['refresh-workers']}` },
    {
      key: 'immediate_queued',
      value: snapshot.runtime.immediate_queued ?? snapshot.runtime.queued,
    },
    { key: 'task_retry_scheduled', value: snapshot.runtime.task_retry_scheduled ?? 0 },
    {
      key: 'transient_recovery_scheduled',
      value: snapshot.runtime.transient_recovery_scheduled ?? 0,
    },
    { key: 'quota_recovery_scheduled', value: snapshot.runtime.quota_recovery_scheduled ?? 0 },
    {
      key: 'periodic_review_scheduled',
      value: snapshot.runtime.periodic_review_scheduled ?? 0,
    },
    { key: 'inflight', value: snapshot.runtime.inflight },
    ...(snapshot.runtime.background_relogin
      ? [
          {
            key: 'background_relogin_queued',
            value: snapshot.runtime.background_relogin.queued,
          },
          {
            key: 'background_relogin_delayed',
            value: snapshot.runtime.background_relogin.delayed,
          },
          {
            key: 'background_relogin_running',
            value: snapshot.runtime.background_relogin.running,
          },
        ]
      : []),
    {
      key: 'max_automatic_attempts',
      value: snapshot.runtime.max_automatic_attempts ?? snapshot.config['max-retries'] + 1,
    },
    { key: 'refresh_count', value: snapshot.runtime.refresh_count },
    { key: 'retry_count', value: snapshot.runtime.retry_count },
    { key: 'failed_count', value: snapshot.runtime.failed_count },
    {
      key: 'last_failure_at',
      value: snapshot.runtime.last_failure_at
        ? formatDateTime(snapshot.runtime.last_failure_at)
        : '—',
    },
    {
      key: 'last_success_at',
      value: snapshot.runtime.last_success_at
        ? formatDateTime(snapshot.runtime.last_success_at)
        : '—',
    },
    {
      key: 'last_failure',
      value:
        snapshot.runtime.last_failure ||
        snapshot.runtime.last_error ||
        t('chatgpt_web.account_info.no_error'),
    },
  ];
  return (
    <dl className={styles.statusGrid}>
      {statusItems.map((item) => (
        <div key={item.key} data-field={item.key}>
          <dt>{t(`chatgpt_web.account_info.status.${item.key}`)}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const sortedCounts = (counts?: Record<string, number>) =>
  Object.entries(counts ?? {})
    .filter(([, count]) => Number(count) > 0)
    .sort((left, right) => Number(right[1]) - Number(left[1]));

function RuntimeDetails({ runtime }: { runtime: ChatGptWebAccountInfoSnapshot['runtime'] }) {
  const { t } = useTranslation();
  const recoveryStateCounts = sortedCounts(runtime.recovery_state_counts);
  const failureCounts = sortedCounts(runtime.failure_counts);
  const requestRefreshRuntime = runtime.request_refresh;
  const backgroundReloginRuntime = runtime.background_relogin;
  const backgroundReloginItems = backgroundReloginRuntime
    ? [
        [
          'workers',
          `${safeRuntimeCount(
            backgroundReloginRuntime.workers ?? backgroundReloginRuntime.running
          )} / ${safeRuntimeLimit(backgroundReloginRuntime.worker_limit)}`,
        ],
        [
          'queue',
          `${
            safeRuntimeCount(backgroundReloginRuntime.queued) +
            safeRuntimeCount(backgroundReloginRuntime.delayed)
          } / ${safeRuntimeLimit(backgroundReloginRuntime.queue_limit)}`,
        ],
        ['running', backgroundReloginRuntime.running],
        ['deduplicated', backgroundReloginRuntime.deduplicated],
        ['shrinking', backgroundReloginRuntime.shrinking ? t('common.yes') : t('common.no')],
        ['backpressured', backgroundReloginRuntime.backpressured],
        ['succeeded', backgroundReloginRuntime.succeeded],
        ['failed', backgroundReloginRuntime.failed],
        ['exhausted', backgroundReloginRuntime.exhausted],
        ['dead', backgroundReloginRuntime.dead],
        ['historical_eligible', backgroundReloginRuntime.historical_eligible],
        ['historical_blocked_by_method', backgroundReloginRuntime.historical_blocked_by_method],
        ['historical_cooling', backgroundReloginRuntime.historical_cooling],
        ['historical_exhausted', backgroundReloginRuntime.historical_exhausted],
      ]
    : [];
  return (
    <div className={styles.accountInfoRuntimeDetails}>
      <div>
        <strong>{t('chatgpt_web.account_info.recovery_states_title')}</strong>
        <div className={styles.runtimeBadges}>
          {recoveryStateCounts.length > 0 ? (
            recoveryStateCounts.map(([state, count]) => (
              <span key={state}>
                {t(`auth_files.chatgpt_web_recovery_states.${state}`, {
                  defaultValue: state,
                })}{' '}
                · {count}
              </span>
            ))
          ) : (
            <span>{t('chatgpt_web.account_info.no_recovery_states')}</span>
          )}
        </div>
      </div>
      <div>
        <strong>{t('chatgpt_web.account_info.failure_distribution_title')}</strong>
        <div className={styles.runtimeBadges}>
          {failureCounts.length > 0 ? (
            failureCounts.map(([code, count]) => (
              <span key={code}>
                {code} · {count}
              </span>
            ))
          ) : (
            <span>{t('chatgpt_web.account_info.no_error')}</span>
          )}
        </div>
      </div>
      {requestRefreshRuntime ? (
        <div>
          <strong>{t('chatgpt_web.account_info.request_refresh_title')}</strong>
          <div className={styles.runtimeBadges}>
            {REQUEST_REFRESH_FIELDS.map((key) => (
              <span key={String(key)} data-runtime-field={`request_refresh_${key}`}>
                {t(`chatgpt_web.account_info.request_refresh.${key}`)} ·{' '}
                {safeRuntimeCount(requestRefreshRuntime[key])}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {backgroundReloginRuntime ? (
        <div>
          <strong>{t('chatgpt_web.account_info.background_relogin_title')}</strong>
          <div className={styles.runtimeBadges}>
            {backgroundReloginItems.map(([key, value]) => (
              <span key={String(key)} data-runtime-field={`background_relogin_${key}`}>
                {t(`chatgpt_web.account_info.background_relogin.${key}`)} ·{' '}
                {typeof value === 'string' ? value : safeRuntimeCount(value)}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

type RuntimeProps = {
  snapshot: ChatGptWebAccountInfoSnapshot | null;
  loading: boolean;
  loadError: string;
  unsupported: boolean;
  generationReady: boolean;
  refreshDisabled: boolean;
  onRefresh: () => void;
};

export function AccountInfoRuntime({
  snapshot,
  loading,
  loadError,
  unsupported,
  generationReady,
  refreshDisabled,
  onRefresh,
}: RuntimeProps) {
  const { t } = useTranslation();
  return (
    <>
      <div className={styles.statusHeading}>
        <div>
          <h3>{t('chatgpt_web.account_info.status_title')}</h3>
          <p>{t('chatgpt_web.account_info.status_description')}</p>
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

      {snapshot && (loadError || unsupported || !generationReady) ? (
        <div className={styles.statusEmpty}>
          <span>
            {unsupported
              ? `${t('chatgpt_web.account_info.unsupported')} ${t(
                  'chatgpt_web.account_info.unsupported_stale_snapshot'
                )}`
              : !generationReady
                ? t('chatgpt_web.account_info.connection_snapshot_stale')
                : `${t('chatgpt_web.account_info.load_failed')}: ${loadError} ${t(
                    'chatgpt_web.account_info.stale_snapshot'
                  )}`}
          </span>
        </div>
      ) : null}

      {!snapshot ? (
        <div className={styles.statusEmpty}>
          {loading ? <LoadingSpinner size={18} /> : null}
          <span>
            {unsupported
              ? t('chatgpt_web.account_info.unsupported')
              : loadError
                ? `${t('chatgpt_web.account_info.load_failed')}: ${loadError}`
                : t('chatgpt_web.account_info.loading')}
          </span>
        </div>
      ) : (
        <>
          <RuntimeStatusGrid snapshot={snapshot} />
          <RuntimeDetails runtime={snapshot.runtime} />
          {snapshot.refresh_persistence?.enabled ? (
            <dl className={`${styles.statusGrid} ${styles.persistenceGrid}`}>
              {[
                [
                  'persistence_active',
                  `${snapshot.refresh_persistence.active} / ${snapshot.refresh_persistence.concurrency}`,
                ],
                [
                  'persistence_queued',
                  `${snapshot.refresh_persistence.queued} / ${snapshot.refresh_persistence.queue_limit}`,
                ],
                ['persistence_peak', snapshot.refresh_persistence.peak_active],
                [
                  'persistence_backpressure',
                  snapshot.refresh_persistence.refresh_persist_backpressure,
                ],
                ['persistence_rejected', snapshot.refresh_persistence.rejected],
              ].map(([key, value]) => (
                <div key={String(key)} data-field={String(key)}>
                  <dt>{t(`chatgpt_web.account_info.status.${key}`)}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      )}
    </>
  );
}
