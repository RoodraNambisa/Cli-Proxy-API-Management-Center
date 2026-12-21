import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import type { CodexPlanTypeRefreshTask } from '@/types';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import { planRefreshState, planSelectionChanged } from '../planRefreshState';
import { planRefreshHint } from './planRefresh';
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

  const { running, paused, pauseRequested, active, clearBlocked } = planRefreshState(task);
  const stablePaused = paused && !pauseRequested;
  const canRetryFailed = task.state === 'completed_with_errors' && task.canRetryFailed;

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
  const state = planRefreshState(task);
  if (!task || (!state.visible && !codexPlanRefreshLoading)) return null;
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
            <span
              className={`${styles.codexPlanRefreshStateBadge} ${badgeClass(display === 'completed' && planSelectionChanged(task) ? 'completed_with_errors' : display)}`}
            >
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

      <PlanRefreshIssues task={task} key={task.startedAt} t={t} />
    </div>
  );
}

function PlanRefreshIssues({ task, t }: { task: CodexPlanTypeRefreshTask; t: TFunction }) {
  const issues = useMemo(
    () =>
      task.results.filter(
        (result) => result.status === 'failed' || result.errorCategory === 'credential_changed'
      ),
    [task.results]
  );
  const [page, setPage] = useState(0);
  if (!issues.length) return null;
  const pageSize = 3;
  const lastPage = Math.ceil(issues.length / pageSize) - 1;
  const index = Math.min(page, lastPage);
  const hasChange = planSelectionChanged(task);
  return (
    <div className={styles.codexPlanRefreshFailures}>
      <span className={styles.codexPlanRefreshFailuresLabel}>
        {t(
          hasChange
            ? 'auth_files.codex_plan_refresh_changes_label'
            : 'auth_files.codex_plan_refresh_failures_label'
        )}
      </span>
      <div className={styles.codexPlanRefreshFailureList}>
        {issues.slice(index * pageSize, (index + 1) * pageSize).map((result) => {
          const reason =
            result.errorCategory === 'credential_changed'
              ? t('auth_files.codex_plan_refresh_target_changed')
              : result.error;
          return (
            <div key={result.authId ?? result.name} className={styles.codexPlanRefreshFailureItem}>
              <span className={styles.codexPlanRefreshFailureName}>{result.name}</span>
              <span className={styles.codexPlanRefreshFailureMeta}>
                {getCodexPlanRefreshResultStatusLabel(t, result.status)}
                {reason ? ` · ${reason}` : ''}
              </span>
            </div>
          );
        })}
      </div>
      {lastPage > 0 && (
        <div className={styles.codexPlanRefreshActions}>
          <Button size="sm" variant="ghost" onClick={() => setPage(index - 1)} disabled={!index}>
            {t('auth_files.pagination_prev')}
          </Button>
          <span aria-live="polite" className={styles.codexPlanRefreshFailureMeta}>
            {index + 1} / {lastPage + 1}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPage(index + 1)}
            disabled={index === lastPage}
          >
            {t('auth_files.pagination_next')}
          </Button>
        </div>
      )}
    </div>
  );
}
