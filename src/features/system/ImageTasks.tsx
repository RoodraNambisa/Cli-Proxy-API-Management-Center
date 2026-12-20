import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useNotificationStore } from '@/stores';
import type { SystemImageExecutionAdmissionSnapshot } from '@/types';
import type { useSystemMetrics } from './useSystemMetrics';
import { formatDate, formatDurationMilliseconds } from './format';
import { useSystemSession, writesBlocked } from './useSystemSession';
import styles from './SystemMetrics.module.scss';

interface Props {
  tasks: ReturnType<typeof useSystemMetrics>['tasks'];
  open: boolean;
  onOpen: (open: boolean) => void;
  canWrite: boolean;
  inFlight: SystemImageExecutionAdmissionSnapshot;
}

function useCancelImageTask({ tasks, canWrite }: Pick<Props, 'tasks' | 'canWrite'>) {
  const { t } = useTranslation();
  const { setSnapshot: setImageTasks, refresh, cancel } = tasks;
  const inFlight = useRef(new Set<string>());
  const current = useSystemSession();
  const showNotification = useNotificationStore((s) => s.showNotification);
  const showConfirmation = useNotificationStore((s) => s.showConfirmation);
  const [cancelingImageTaskIds, setCancelingImageTaskIds] = useState<Set<string>>(() => new Set());
  const handleCancelImageTask = useCallback(
    (taskID: string) => {
      if (!canWrite || !current()) return;
      let confirmed = false;
      showConfirmation({
        title: t('system_info.image_runtime.task_cancel_confirm_title'),
        message: t('system_info.image_runtime.task_cancel_confirm_message', { id: taskID }),
        confirmText: t('common.confirm'),
        variant: 'danger',
        onConfirm: async () => {
          if (confirmed || inFlight.current.has(taskID) || !current() || writesBlocked()) return;
          confirmed = true;
          inFlight.current.add(taskID);
          setCancelingImageTaskIds((current) => new Set(current).add(taskID));
          try {
            await cancel(taskID);
            if (!current()) return;
            setImageTasks((snapshot) => {
              if (!snapshot) return snapshot;
              const target = snapshot.tasks.find((task) => task.id === taskID);
              if (!target || target.canceling) return snapshot;
              return {
                ...snapshot,
                canceling: snapshot.canceling + 1,
                tasks: snapshot.tasks.map((task) =>
                  task.id === taskID ? { ...task, canceling: true } : task
                ),
              };
            });
            showNotification(t('system_info.image_runtime.task_cancel_success'), 'success');
            void refresh('afterCancel');
          } catch (error: unknown) {
            if (!current()) return;
            const message =
              error instanceof Error ? error.message : typeof error === 'string' ? error : '';
            showNotification(
              `${t('system_info.image_runtime.task_cancel_failed')}${message ? `: ${message}` : ''}`,
              'error'
            );
          } finally {
            inFlight.current.delete(taskID);
            if (current())
              setCancelingImageTaskIds((current) => {
                const next = new Set(current);
                next.delete(taskID);
                return next;
              });
          }
        },
      });
    },
    [cancel, refresh, setImageTasks, current, canWrite, showConfirmation, showNotification, t]
  );
  return { cancelingImageTaskIds, handleCancelImageTask };
}

export function ImageTasks({ tasks, open, onOpen, canWrite, inFlight }: Props) {
  const { t, i18n } = useTranslation();
  const { cancelingImageTaskIds, handleCancelImageTask } = useCancelImageTask({ tasks, canWrite });
  const {
    snapshot: imageTasks,
    loading: imageTasksLoading,
    error: imageTasksError,
    unsupported: imageTasksUnsupported,
    refresh,
  } = tasks;
  const formatMetricDate = (value: string | null) => formatDate(value, i18n.language);
  const [showLongImageTasksOnly, setShowLongImageTasksOnly] = useState(false);
  const visibleImageTasks =
    open && showLongImageTasksOnly
      ? imageTasks?.tasks.filter((task) => task.over_15_minutes)
      : imageTasks?.tasks;
  return (
    <details
      className={styles.tasksPanel}
      data-testid="image-task-diagnostics"
      open={open}
      onToggle={(event) => onOpen(event.currentTarget.open)}
    >
      <summary>
        <strong>{t('system_info.image_runtime.tasks_title')}</strong>
        <span className={styles.summary}>
          {inFlight?.available && (
            <>
              <span>
                {t('system_workspace.in_flight')} {inFlight.active}
              </span>
              <span>
                {t('system_info.image_runtime.current_queue')} {inFlight.queued}
              </span>
              {inFlight.active_over_15_minutes > 0 && (
                <span data-alert="true">
                  {t('system_info.image_runtime.tasks_over_15_minutes')}{' '}
                  {inFlight.active_over_15_minutes}
                </span>
              )}
            </>
          )}
          {open && imageTasks && (
            <span>
              {imageTasks.active} / {imageTasks.registry_capacity || '—'}
            </span>
          )}
        </span>
        <span className={styles.sectionChevron} aria-hidden="true" />
      </summary>
      {open && (
        <div className={styles.imageTaskContent}>
          <p className={styles.imageTaskDescription}>
            {t('system_info.image_runtime.tasks_description')}
          </p>
          {(imageTasksUnsupported || imageTasksError !== null) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refresh()}
              loading={imageTasksLoading}
            >
              {t('system_info.image_runtime.tasks_refresh')}
            </Button>
          )}
          {imageTasksUnsupported ? (
            <div className="hint">{t('system_info.image_runtime.tasks_unavailable')}</div>
          ) : imageTasksError !== null ? (
            <div className="error-box">
              {t('system_info.image_runtime.tasks_load_failed')}: {imageTasksError}
            </div>
          ) : !imageTasks ? (
            <div className="hint">{t('system_info.image_runtime.tasks_loading')}</div>
          ) : (
            <>
              <div className={styles.imageTaskToolbar}>
                <dl className={styles.imageTaskSummary}>
                  <div>
                    <dt>{t('system_info.image_runtime.tasks_active')}</dt>
                    <dd>{imageTasks?.active ?? 0}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.image_runtime.tasks_canceling_count')}</dt>
                    <dd>{imageTasks?.canceling ?? 0}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.image_runtime.tasks_over_15_minutes')}</dt>
                    <dd>{imageTasks?.active_over_15_minutes ?? 0}</dd>
                  </div>
                  <div>
                    <dt>{t('system_info.image_runtime.tasks_capacity')}</dt>
                    <dd>{imageTasks?.registry_capacity ?? 0}</dd>
                  </div>
                </dl>
                <div className={styles.imageTaskControls}>
                  <label>
                    <input
                      type="checkbox"
                      checked={showLongImageTasksOnly}
                      onChange={(event) => setShowLongImageTasksOnly(event.currentTarget.checked)}
                    />
                    <span>{t('system_info.image_runtime.tasks_show_long_only')}</span>
                  </label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={imageTasksLoading}
                    onClick={() => void refresh()}
                  >
                    {t('system_info.image_runtime.tasks_refresh')}
                  </Button>
                </div>
              </div>
              {!visibleImageTasks?.length ? (
                <div className="hint">{t('system_info.image_runtime.tasks_empty')}</div>
              ) : (
                <div className={styles.imageTaskList}>
                  {visibleImageTasks.map((task) => {
                    const canceling = task.canceling || cancelingImageTaskIds.has(task.id);
                    return (
                      <article
                        key={task.id}
                        className={styles.imageTaskCard}
                        data-long-running={task.over_15_minutes ? 'true' : 'false'}
                      >
                        <div className={styles.imageTaskHeader}>
                          <div className={styles.imageTaskIdentity}>
                            <code>{task.id}</code>
                            <span>
                              {canceling
                                ? t('system_info.image_runtime.task_canceling')
                                : task.status}
                            </span>
                            {task.over_15_minutes ? (
                              <span className={styles.imageTaskWarning}>
                                {t('system_info.image_runtime.task_long_warning')}
                              </span>
                            ) : null}
                          </div>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={canceling || !canWrite}
                            loading={cancelingImageTaskIds.has(task.id)}
                            onClick={() => handleCancelImageTask(task.id)}
                          >
                            {t('system_info.image_runtime.task_cancel')}
                          </Button>
                        </div>
                        <dl className={styles.imageTaskStats}>
                          {task.stage.startsWith('web_requirements_bootstrap') &&
                          (task.bootstrap_attempt ?? 0) > 0 ? (
                            <div>
                              <dt>{t('system_info.image_runtime.bootstrap_attempt')}</dt>
                              <dd>
                                {task.bootstrap_attempt} / {task.bootstrap_max_attempts}
                              </dd>
                            </div>
                          ) : null}
                          <div>
                            <dt>{t('system_info.image_runtime.task_stage')}</dt>
                            <dd>
                              {t(
                                `system_info.image_runtime.${task.stage.startsWith('web_requirements_') ? 'phase_names' : 'task_stages'}.${task.stage}`,
                                { defaultValue: task.stage || '-' }
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt>{t('system_info.image_runtime.task_duration')}</dt>
                            <dd>{formatDurationMilliseconds(task.duration_milliseconds)}</dd>
                          </div>
                          <div>
                            <dt>{t('system_info.image_runtime.task_last_progress')}</dt>
                            <dd>
                              {formatMetricDate(task.last_progress_at)} ·{' '}
                              {formatDurationMilliseconds(task.last_progress_age_milliseconds)}
                            </dd>
                          </div>
                          <div>
                            <dt>{t('system_info.image_runtime.task_last_poll')}</dt>
                            <dd>{formatMetricDate(task.last_poll_completed_at)}</dd>
                          </div>
                          <div>
                            <dt>{t('system_info.image_runtime.task_polls_in_flight')}</dt>
                            <dd>{task.polls_in_flight}</dd>
                          </div>
                          <div>
                            <dt>{t('system_info.image_runtime.task_credential')}</dt>
                            <dd>{task.credential_fingerprint || '-'}</dd>
                          </div>
                        </dl>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </details>
  );
}
