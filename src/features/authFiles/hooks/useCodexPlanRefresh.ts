import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { authFilesApi } from '@/services/api';
import type { CodexPlanTypeRefreshMode, CodexPlanTypeRefreshTask } from '@/types';
import { credentialChanged } from '../credentialChange';
import { planRefreshState, planSelectionChanged, samePlanTask } from '../planRefreshState';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';

const CODEX_PLAN_TYPE_REFRESH_POLL_INTERVAL_MS = 3000;
type PlanAction = CodexPlanTypeRefreshMode | 'pause' | 'resume' | 'clear';
type PlanFeedback = Pick<AuthFilesFeedback, 't' | 'showNotification'>;

const getCodexPlanRefreshErrorMeta = (
  err: unknown
): { status?: number; message: string; unsupported: boolean } => {
  const status =
    typeof err === 'object' && err && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;
  const message = err instanceof Error ? err.message : '';

  return {
    status,
    message,
    unsupported: status === 404 || status === 405,
  };
};

function notifyTerminal(task: CodexPlanTypeRefreshTask, { t, showNotification }: PlanFeedback) {
  if (task.state === 'completed' && planSelectionChanged(task)) {
    showNotification(t('auth_files.codex_plan_refresh_changed_summary'), 'warning');
    return;
  }
  if (task.state === 'completed') {
    showNotification(
      t('auth_files.codex_plan_refresh_completed', {
        processed: task.summary.processed,
        updated: task.summary.updated,
      }),
      'success'
    );
    return;
  }

  if (task.state === 'completed_with_errors') {
    showNotification(
      t('auth_files.codex_plan_refresh_completed_with_errors', {
        processed: task.summary.processed,
        updated: task.summary.updated,
        failed: task.summary.failed,
      }),
      'warning'
    );
    return;
  }

  const failedMessage =
    task.results.find((result) => result.status === 'failed' && result.error)?.error ??
    t('notification.refresh_failed');
  showNotification(
    t('auth_files.codex_plan_refresh_failed', {
      message: failedMessage,
    }),
    'error'
  );
}

function requestAction(action: PlanAction, signal: AbortSignal, taskId?: string) {
  const command = { signal, taskId: action === 'all' ? undefined : taskId };
  switch (action) {
    case 'clear':
      return authFilesApi.clearCodexPlanTypeRefreshStatus(command);
    case 'pause':
    case 'resume':
      return authFilesApi.controlCodexPlanTypeRefresh(action, command);
    default:
      return authFilesApi.startCodexPlanTypeRefresh(action, command);
  }
}

function canRun(
  action: PlanAction,
  task: CodexPlanTypeRefreshTask | null,
  supported: boolean,
  { t, showNotification }: PlanFeedback
) {
  const state = planRefreshState(task);
  if (action === 'pause') return state.canPause;
  if (action === 'resume') return state.canResume;
  if (action === 'clear') {
    if (!state.clearBlocked) return true;
    showNotification(t('auth_files.codex_plan_refresh_clear_unavailable'), 'warning');
    return false;
  }
  if (action === 'failed' && !task?.canRetryFailed) {
    showNotification(t('auth_files.codex_plan_refresh_no_failed_retry'), 'warning');
    return false;
  }
  if (!supported) {
    showNotification(t('auth_files.codex_plan_refresh_unsupported'), 'warning');
    return false;
  }
  return !state.active;
}

function notifyAction(
  action: PlanAction,
  task: CodexPlanTypeRefreshTask,
  { t, showNotification }: PlanFeedback
) {
  if (action === 'clear' && planRefreshState(task).clearBlocked) {
    showNotification(t('auth_files.codex_plan_refresh_clear_unavailable'), 'warning');
  }
  if (action !== 'all' && action !== 'failed') return;
  if (action === 'failed' && !planRefreshState(task).active && !task.canRetryFailed) {
    showNotification(t('auth_files.codex_plan_refresh_no_failed_retry'), 'warning');
    return;
  }
  showNotification(t('auth_files.codex_plan_refresh_started'), 'success');
}

type PlanOptions = {
  active: boolean;
  isCurrentConnection: () => boolean;
  isCurrentQuery: () => boolean;
  refresh: () => Promise<void>;
};

export function useCodexPlanRefresh(
  { active, isCurrentConnection, isCurrentQuery, refresh }: PlanOptions,
  { t, showNotification, showConfirmation }: AuthFilesFeedback
) {
  const [task, setTask] = useState<CodexPlanTypeRefreshTask | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<PlanAction | null>(null);
  const latest = useRef<CodexPlanTypeRefreshTask | null>(null);
  const supported = useRef(true);
  const pollErrorNotified = useRef(false);
  const operations = useManagementRequest();
  const writing = useRef(false);
  const pendingCompletion = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    latest.current = null;
    supported.current = true;
    pollErrorNotified.current = false;
    setTask(null);
    setLoading(false);
    setPending(null);
    return () => {
      operations.cancel();
      writing.current = false;
      pendingCompletion.current = null;
    };
  }, [isCurrentConnection, operations]);

  useLayoutEffect(() => {
    if (active || writing.current) return;
    operations.cancel();
    pendingCompletion.current = null;
    setLoading(false);
  }, [active, operations]);

  const applyTask = useCallback((next: CodexPlanTypeRefreshTask) => {
    latest.current = next;
    supported.current = true;
    pollErrorNotified.current = false;
    setTask(next);
  }, []);

  const read = useCallback(
    async (poll: boolean) => {
      if ((!active && poll) || !isCurrentConnection() || writing.current) return;
      const request = operations.begin(poll ? 'exclusive' : 'replace');
      if (!request) return;
      if (!poll) setLoading(true);
      try {
        const next = await authFilesApi.getCodexPlanTypeRefreshStatus(request.signal);
        if (!request.current() || !isCurrentConnection()) return;
        const previous = latest.current;
        const terminal = planRefreshState(next).terminal;
        // A repeat read of the same terminal task must not cancel its pending notification.
        if (!terminal || previous?.state !== next.state || !samePlanTask(previous, next)) {
          pendingCompletion.current = null;
        }
        applyTask(next);
        // Either the poll or a foreground read can observe completion first.
        if (terminal && planRefreshState(previous).active) {
          const receipt = Symbol();
          pendingCompletion.current = receipt;
          await refresh();
          if (isCurrentConnection() && pendingCompletion.current === receipt) {
            pendingCompletion.current = null;
            notifyTerminal(next, { t, showNotification });
          }
        }
      } catch (err) {
        if (!request.current() || !isCurrentConnection()) return;
        const meta = getCodexPlanRefreshErrorMeta(err);
        if (meta.unsupported) {
          supported.current = false;
        } else if (poll && !pollErrorNotified.current) {
          pollErrorNotified.current = true;
          showNotification(`${t('notification.refresh_failed')}: ${meta.message}`, 'error');
        }
      } finally {
        if (request.finish() && !poll) setLoading(false);
      }
    },
    [active, operations, applyTask, isCurrentConnection, refresh, showNotification, t]
  );

  const run = useCallback(
    async (action: PlanAction, target = latest.current) => {
      if (!isCurrentConnection() || writing.current) return;
      if (!samePlanTask(target, latest.current)) {
        showNotification(t('auth_files.codex_plan_refresh_conflict'), 'warning');
        return;
      }
      if (!canRun(action, latest.current, supported.current, { t, showNotification })) return;
      // A control request retires earlier reads and any pending completion notification.
      const request = operations.begin();
      if (!request) return;
      writing.current = true;
      pendingCompletion.current = null;
      setLoading(false);
      setPending(action);
      try {
        const { actionConflict, ...next } = await requestAction(
          action,
          request.signal,
          target?.taskId
        );
        if (!request.current() || !isCurrentConnection()) return;
        applyTask(next);
        if (actionConflict && !(action === 'clear' && planRefreshState(next).clearBlocked)) {
          showNotification(t('auth_files.codex_plan_refresh_conflict'), 'warning');
        } else {
          notifyAction(action, next, { t, showNotification });
        }
      } catch (err) {
        if (!request.current() || !isCurrentConnection()) return;
        const meta = getCodexPlanRefreshErrorMeta(err);
        if (credentialChanged(err)) {
          showNotification(t('credential_desk.edit_changed'), 'warning');
        } else if (meta.unsupported) {
          supported.current = false;
          showNotification(t('auth_files.codex_plan_refresh_unsupported'), 'warning');
        } else {
          showNotification(`${t('notification.refresh_failed')}: ${meta.message}`, 'error');
        }
      } finally {
        if (request.finish()) {
          writing.current = false;
          setPending(null);
        }
      }
    },
    [operations, applyTask, isCurrentConnection, showNotification, t]
  );

  const clearCodexPlanTypeRefresh = useCallback(async () => {
    if (!isCurrentConnection() || writing.current) return;
    const target = latest.current;
    if (planRefreshState(target).canResume) {
      showConfirmation({
        title: t('auth_files.codex_plan_refresh_close_task'),
        message: t('auth_files.codex_plan_refresh_close_paused_confirm'),
        variant: 'danger',
        confirmText: t('auth_files.codex_plan_refresh_close_task'),
        onConfirm: () => run('clear', target),
      });
      return;
    }
    await run('clear');
  }, [isCurrentConnection, run, showConfirmation, t]);

  const readStatus = useEffectEvent(read);
  useEffect(() => {
    if (active) void readStatus(false);
  }, [active, isCurrentQuery, isCurrentConnection, operations]);

  useEffect(() => {
    if (!active || !planRefreshState(task).active) return;
    const timer = window.setInterval(
      () => void readStatus(true),
      CODEX_PLAN_TYPE_REFRESH_POLL_INTERVAL_MS
    );
    return () => window.clearInterval(timer);
  }, [active, task]);

  const starting = pending === 'all' || pending === 'failed';
  return {
    codexPlanRefreshTask: task,
    codexPlanRefreshLoading: loading,
    codexPlanRefreshStarting: starting,
    codexPlanRefreshActionLoading: pending !== null && !starting,
    refreshCodexPlanTypeRefreshStatus: useCallback(() => read(false), [read]),
    startCodexPlanTypeRefresh: useCallback(() => run('all'), [run]),
    retryFailedCodexPlanTypeRefresh: useCallback(() => run('failed'), [run]),
    pauseCodexPlanTypeRefresh: useCallback(() => run('pause'), [run]),
    resumeCodexPlanTypeRefresh: useCallback(() => run('resume'), [run]),
    clearCodexPlanTypeRefresh,
  };
}
