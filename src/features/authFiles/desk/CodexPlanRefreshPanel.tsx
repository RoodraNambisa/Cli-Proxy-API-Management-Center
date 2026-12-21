import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import type { CodexPlanTypeRefreshTask } from '@/types';
import {
  isCodexPlanRefreshClearBlocked,
  shouldShowCodexPlanRefreshPanel,
  type UseAuthFilesDataResult,
} from '../hooks/useAuthFilesData';
import { planRefreshHint, planRefreshState } from './planRefresh';
import styles from '@/styles/views/AuthFilesPage.module.scss';

const summaryKeys = ['eligible', 'processed', 'updated', 'unchanged', 'skipped', 'failed'] as const;

function badgeClass(state: string) {
  switch (state) {
    case 'completed':
      return styles.codexPlanRefreshStateCompleted;
    case 'pause_requested':
    case 'completed_with_errors':
      return styles.codexPlanRefreshStateWarning;
    case 'failed':
      return styles.codexPlanRefreshStateFailed;
    case 'running':
      return styles.codexPlanRefreshStateRunning;
    case 'paused':
      return styles.codexPlanRefreshStatePaused;
    default:
      return styles.codexPlanRefreshStateIdle;
  }
}

const getCodexPlanRefreshStateLabel = (t: TFunction, state: string): string => {
  const key = `auth_files.codex_plan_refresh_state_${state}`;
  const translated = t(key);
  return translated === key ? state : translated;
};

const getCodexPlanRefreshResultStatusLabel = (t: TFunction, status: string): string => {
  const key = `auth_files.codex_plan_refresh_result_${status}`;
  const translated = t(key);
  return translated === key ? status : translated;
};

type CodexPlanRefreshActionsProps = {
  task: CodexPlanTypeRefreshTask;
  disableControls: boolean;
  actionLoading: boolean;
  starting: boolean;
  loading: boolean;
  onPause: () => void;
  onResume: () => void;
  onRetryFailed: () => void;
  onClear: () => void;
};

export function CodexPlanRefreshActions({
  task,
  disableControls,
  actionLoading,
  starting,
  loading,
  onPause,
  onResume,
  onRetryFailed,
  onClear,
}: CodexPlanRefreshActionsProps) {
  const { t } = useTranslation();

  const { running, paused, pauseRequested, active } = planRefreshState(task);
  const stablePaused = paused && !pauseRequested;
  const canRetryFailed = task.state === 'completed_with_errors' && task.canRetryFailed;
  const clearBlocked = isCodexPlanRefreshClearBlocked(task);

  return (
    <div className={styles.codexPlanRefreshActions}>
      {running && !paused && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onPause}
          disabled={disableControls || actionLoading || pauseRequested}
        >
          {pauseRequested
            ? t('auth_files.codex_plan_refresh_state_pause_requested')
            : t('auth_files.codex_plan_refresh_pause')}
        </Button>
      )}
      {stablePaused && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onResume}
          disabled={disableControls || actionLoading}
        >
          {t('auth_files.codex_plan_refresh_resume')}
        </Button>
      )}
      {canRetryFailed && (
        <Button
          variant="secondary"
          size="sm"
          onClick={onRetryFailed}
          disabled={disableControls || active || starting || loading}
          loading={starting}
        >
          {t('auth_files.codex_plan_refresh_retry_failed')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={onClear}
        disabled={disableControls || clearBlocked || actionLoading}
        title={clearBlocked ? t('auth_files.codex_plan_refresh_clear_unavailable') : undefined}
      >
        {t('auth_files.codex_plan_refresh_close_task')}
      </Button>
    </div>
  );
}

type PlanRefreshData = Pick<
  UseAuthFilesDataResult,
  | 'codexPlanRefreshTask'
  | 'codexPlanRefreshLoading'
  | 'codexPlanRefreshStarting'
  | 'codexPlanRefreshActionLoading'
  | 'pauseCodexPlanTypeRefresh'
  | 'resumeCodexPlanTypeRefresh'
  | 'retryFailedCodexPlanTypeRefresh'
  | 'clearCodexPlanTypeRefresh'
>;

export function CodexPlanRefreshPanel({
  data: {
    codexPlanRefreshTask: task,
    codexPlanRefreshLoading,
    codexPlanRefreshStarting,
    codexPlanRefreshActionLoading,
    pauseCodexPlanTypeRefresh,
    resumeCodexPlanTypeRefresh,
    retryFailedCodexPlanTypeRefresh,
    clearCodexPlanTypeRefresh,
  },
  disableControls,
  t,
}: {
  t: TFunction;
  data: PlanRefreshData;
  disableControls: boolean;
}) {
  const failed = useMemo(
    () => task?.results.filter((result) => result.status === 'failed').slice(0, 3) ?? [],
    [task]
  );
  if (!task || !shouldShowCodexPlanRefreshPanel(task, codexPlanRefreshLoading)) return null;
  const state = planRefreshState(task);
  const { display } = state;
  return (
    <div className={styles.codexPlanRefreshPanel}>
      <div className={styles.codexPlanRefreshHeader}>
        <div className={styles.codexPlanRefreshHeaderText}>
          <div className={styles.codexPlanRefreshEyebrow}>
            {t('auth_files.codex_plan_refresh_title')}
          </div>
          <div className={styles.codexPlanRefreshTitleRow}>
            <span className={styles.codexPlanRefreshTitle}>
              {t('auth_files.codex_plan_refresh_panel_title')}
            </span>
            <span className={`${styles.codexPlanRefreshStateBadge} ${badgeClass(display)}`}>
              {getCodexPlanRefreshStateLabel(t, display)}
            </span>
          </div>
          <p className={styles.codexPlanRefreshHint}>{planRefreshHint(t, task, state)}</p>
        </div>

        <div className={styles.codexPlanRefreshSide}>
          <CodexPlanRefreshActions
            task={task}
            disableControls={disableControls}
            actionLoading={codexPlanRefreshActionLoading}
            starting={codexPlanRefreshStarting}
            loading={codexPlanRefreshLoading}
            onPause={() => void pauseCodexPlanTypeRefresh()}
            onResume={() => void resumeCodexPlanTypeRefresh()}
            onRetryFailed={() => void retryFailedCodexPlanTypeRefresh()}
            onClear={() => void clearCodexPlanTypeRefresh()}
          />

          {task.currentName && (
            <div className={styles.codexPlanRefreshCurrent}>
              <span className={styles.codexPlanRefreshCurrentLabel}>
                {t('auth_files.codex_plan_refresh_current')}
              </span>
              <span className={styles.codexPlanRefreshCurrentValue}>{task.currentName}</span>
            </div>
          )}
        </div>
      </div>

      <div className={styles.codexPlanRefreshSummaryGrid}>
        {summaryKeys.map((key) => (
          <div key={key} className={styles.codexPlanRefreshSummaryItem}>
            <span className={styles.codexPlanRefreshSummaryLabel}>
              {t(`auth_files.codex_plan_refresh_summary_${key}`)}
            </span>
            <span className={styles.codexPlanRefreshSummaryValue}>{task.summary[key]}</span>
          </div>
        ))}
      </div>

      {failed.length > 0 && (
        <div className={styles.codexPlanRefreshFailures}>
          <span className={styles.codexPlanRefreshFailuresLabel}>
            {t('auth_files.codex_plan_refresh_failures_label')}
          </span>
          <div className={styles.codexPlanRefreshFailureList}>
            {failed.map((result) => (
              <div
                key={`${result.name}-${result.authId ?? result.error ?? result.status}`}
                className={styles.codexPlanRefreshFailureItem}
              >
                <span className={styles.codexPlanRefreshFailureName}>{result.name}</span>
                <span className={styles.codexPlanRefreshFailureMeta}>
                  {getCodexPlanRefreshResultStatusLabel(t, result.status)}
                  {result.error ? ` · ${result.error}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
