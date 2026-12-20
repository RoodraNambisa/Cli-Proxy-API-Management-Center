import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { authFilesApi } from '@/services/api';
import type { CodexPlanTypeRefreshMode, CodexPlanTypeRefreshTask } from '@/types';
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

const isCodexPlanRefreshRunning = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(task && (task.running || task.state === 'running'));

const isCodexPlanRefreshPaused = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(task && (task.paused || task.state === 'paused'));

const isCodexPlanRefreshPauseRequested = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(task?.pauseRequested);

const isCodexPlanRefreshActive = (task: CodexPlanTypeRefreshTask | null): boolean =>
  isCodexPlanRefreshRunning(task) ||
  isCodexPlanRefreshPaused(task) ||
  isCodexPlanRefreshPauseRequested(task);

export const isCodexPlanRefreshClearBlocked = (task: CodexPlanTypeRefreshTask | null): boolean =>
  isCodexPlanRefreshPauseRequested(task) ||
  (isCodexPlanRefreshRunning(task) && !isCodexPlanRefreshPaused(task));

export const shouldShowCodexPlanRefreshPanel = (
  task: CodexPlanTypeRefreshTask | null,
  loading: boolean
): boolean =>
  Boolean(
    task &&
    (loading ||
      isCodexPlanRefreshActive(task) ||
      task.state !== 'idle' ||
      task.summary.processed > 0 ||
      task.results.length > 0 ||
      task.currentName)
  );

const isCodexPlanRefreshTerminal = (task: CodexPlanTypeRefreshTask | null): boolean =>
  Boolean(
    task &&
    (task.state === 'completed' ||
      task.state === 'completed_with_errors' ||
      task.state === 'failed')
  );

function notifyTerminal(task: CodexPlanTypeRefreshTask, { t, showNotification }: PlanFeedback) {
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

function requestAction(action: PlanAction) {
  switch (action) {
    case 'clear':
      return authFilesApi.clearCodexPlanTypeRefreshStatus();
    case 'pause':
    case 'resume':
      return authFilesApi.controlCodexPlanTypeRefresh(action);
    default:
      return authFilesApi.startCodexPlanTypeRefresh(action);
  }
}

function canRun(
  action: PlanAction,
  task: CodexPlanTypeRefreshTask | null,
  supported: boolean,
  { t, showNotification }: PlanFeedback
) {
  if (action === 'pause') return isCodexPlanRefreshRunning(task);
  if (action === 'resume') return isCodexPlanRefreshPaused(task);
  if (action === 'clear') {
    if (!isCodexPlanRefreshClearBlocked(task)) return true;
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
  return !isCodexPlanRefreshActive(task);
}

function notifyAction(
  action: PlanAction,
  task: CodexPlanTypeRefreshTask,
  { t, showNotification }: PlanFeedback
) {
  if (action === 'clear' && isCodexPlanRefreshClearBlocked(task)) {
    showNotification(t('auth_files.codex_plan_refresh_clear_unavailable'), 'warning');
  }
  if (action !== 'all' && action !== 'failed') return;
  if (action === 'failed' && !isCodexPlanRefreshActive(task) && !task.canRetryFailed) {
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
  const inFlight = useRef<{ kind: 'read' | 'write' } | null>(null);
  const taskVersion = useRef(0);

  useLayoutEffect(() => {
    latest.current = null;
    supported.current = true;
    pollErrorNotified.current = false;
    setTask(null);
    setLoading(false);
    setPending(null);
    return () => {
      inFlight.current = null;
    };
  }, [isCurrentConnection]);

  const applyTask = useCallback((next: CodexPlanTypeRefreshTask) => {
    latest.current = next;
    supported.current = true;
    pollErrorNotified.current = false;
    setTask(next);
  }, []);

  const read = useCallback(
    async (poll: boolean) => {
      if (
        !isCurrentConnection() ||
        inFlight.current?.kind === 'write' ||
        (poll && inFlight.current)
      )
        return;
      const request = { kind: 'read' } as const;
      inFlight.current = request;
      if (!poll) setLoading(true);
      try {
        const next = await authFilesApi.getCodexPlanTypeRefreshStatus();
        if (inFlight.current !== request) return;
        const previous = latest.current;
        const terminal = isCodexPlanRefreshTerminal(next) && !isCodexPlanRefreshActive(next);
        // A repeat read of the same terminal task must not cancel its pending notification.
        if (!terminal || previous?.state !== next.state || previous?.startedAt !== next.startedAt) {
          taskVersion.current++;
        }
        applyTask(next);
        // Either the poll or a foreground read can observe completion first.
        if (terminal && isCodexPlanRefreshActive(previous)) {
          const version = taskVersion.current;
          await refresh();
          if (isCurrentConnection() && taskVersion.current === version) {
            notifyTerminal(next, { t, showNotification });
          }
        }
      } catch (err) {
        if (inFlight.current !== request) return;
        const meta = getCodexPlanRefreshErrorMeta(err);
        if (meta.unsupported) {
          supported.current = false;
        } else if (poll && !pollErrorNotified.current) {
          pollErrorNotified.current = true;
          showNotification(`${t('notification.refresh_failed')}: ${meta.message}`, 'error');
        }
      } finally {
        if (inFlight.current === request) {
          inFlight.current = null;
          if (!poll) setLoading(false);
        }
      }
    },
    [applyTask, isCurrentConnection, refresh, showNotification, t]
  );

  const run = useCallback(
    async (action: PlanAction) => {
      if (!isCurrentConnection() || inFlight.current?.kind === 'write') return;
      if (!canRun(action, latest.current, supported.current, { t, showNotification })) return;
      // A control request retires earlier reads and any pending completion notification.
      taskVersion.current++;
      const request = { kind: 'write' } as const;
      inFlight.current = request;
      setLoading(false);
      setPending(action);
      try {
        const next = await requestAction(action);
        if (inFlight.current !== request) return;
        applyTask(next);
        notifyAction(action, next, { t, showNotification });
      } catch (err) {
        if (inFlight.current !== request) return;
        const meta = getCodexPlanRefreshErrorMeta(err);
        if (meta.unsupported) {
          supported.current = false;
          showNotification(t('auth_files.codex_plan_refresh_unsupported'), 'warning');
        } else {
          showNotification(`${t('notification.refresh_failed')}: ${meta.message}`, 'error');
        }
      } finally {
        if (inFlight.current === request) {
          inFlight.current = null;
          setPending(null);
        }
      }
    },
    [applyTask, isCurrentConnection, showNotification, t]
  );

  const clearCodexPlanTypeRefresh = useCallback(async () => {
    if (!isCurrentConnection() || inFlight.current?.kind === 'write') return;
    if (
      isCodexPlanRefreshPaused(latest.current) &&
      !isCodexPlanRefreshClearBlocked(latest.current)
    ) {
      showConfirmation({
        title: t('auth_files.codex_plan_refresh_close_task'),
        message: t('auth_files.codex_plan_refresh_close_paused_confirm'),
        variant: 'danger',
        confirmText: t('auth_files.codex_plan_refresh_close_task'),
        onConfirm: () => run('clear'),
      });
      return;
    }
    await run('clear');
  }, [isCurrentConnection, run, showConfirmation, t]);

  const readStatus = useEffectEvent(read);
  useEffect(() => {
    if (active) void readStatus(false);
  }, [active, isCurrentQuery]);

  useEffect(() => {
    if (!active || !isCodexPlanRefreshActive(task)) return;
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
