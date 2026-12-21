import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import { IconRefreshCw } from '@/components/ui/icons';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import type { ChatGptWebLoginTask } from '@/types';
import { formatDateTime } from '@/utils/format';
import styles from '@/styles/views/ChatGptWebPage.module.scss';

const metrics = ['total', 'processed', 'succeeded', 'failed', 'canceled'] as const;
type TaskAction = { onClick: () => void; loading: boolean };

interface TaskSectionProps {
  t: TFunction;
  task: Pick<ChatGptWebLoginTask, 'state' | 'created_at' | (typeof metrics)[number]>;
  active: boolean;
  refresh: TaskAction;
  cancel?: TaskAction;
  resultCount: number;
  children: ReactNode;
}

export function ChatGptWebTaskSection({
  t,
  task,
  active,
  refresh,
  cancel,
  resultCount,
  children,
}: TaskSectionProps) {
  const progress = task.total ? Math.min(100, Math.round((task.processed / task.total) * 100)) : 0;
  const stateLabel = t(`chatgpt_web.states.${task.state}`);

  return (
    <section className={styles.taskSection} aria-labelledby="chatgpt-web-task-title">
      <div className={styles.taskHeader}>
        <div>
          <div className={styles.taskTitleRow}>
            <h2 id="chatgpt-web-task-title">{t('chatgpt_web.task_title')}</h2>
            <span className={`${styles.stateBadge} ${styles[`state_${task.state}`] ?? ''}`}>
              {stateLabel}
            </span>
          </div>
          <p>
            {t('chatgpt_web.task_created_at', {
              time: formatDateTime(new Date(task.created_at)),
            })}
          </p>
        </div>
        <div className={styles.taskActions}>
          <Button variant="secondary" size="sm" onClick={refresh.onClick} loading={refresh.loading}>
            <IconRefreshCw size={15} />
            {t('common.refresh')}
          </Button>
          {cancel ? (
            <Button variant="danger" size="sm" onClick={cancel.onClick} loading={cancel.loading}>
              {t('chatgpt_web.cancel_task')}
            </Button>
          ) : null}
        </div>
      </div>

      <div className={styles.progressTrack} aria-label={t('chatgpt_web.progress')}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <div className={styles.metrics}>
        {metrics.map((key) => (
          <div key={key} className={styles.metric}>
            <span>{t(`chatgpt_web.metrics.${key}`)}</span>
            <strong>{task[key]}</strong>
          </div>
        ))}
      </div>

      <div className={styles.resultsHeader}>
        <h3>{t('chatgpt_web.results_title')}</h3>
        <span>{t('chatgpt_web.results_count', { count: resultCount })}</span>
      </div>
      {resultCount === 0 ? (
        <div className={styles.emptyState}>
          {active ? <LoadingSpinner size={18} /> : null}
          <span>{t('chatgpt_web.results_empty')}</span>
        </div>
      ) : (
        <div className={styles.resultTableWrap}>
          <table className={styles.resultTable}>
            <thead>
              <tr>
                <th>{t('chatgpt_web.result_line')}</th>
                <th>{t('chatgpt_web.result_account')}</th>
                <th>{t('chatgpt_web.result_status')}</th>
                <th>{t('chatgpt_web.result_lifecycle')}</th>
                <th>{t('chatgpt_web.result_message')}</th>
              </tr>
            </thead>
            {children}
          </table>
        </div>
      )}
    </section>
  );
}
