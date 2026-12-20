import type { TFunction } from 'i18next';
import type { CodexPlanTypeRefreshTask } from '@/types';

export function planRefreshState(task: CodexPlanTypeRefreshTask | null) {
  const running = Boolean(task && (task.running || task.state === 'running'));
  const paused = Boolean(task && (task.paused || task.state === 'paused'));
  const pauseRequested = Boolean(task?.pauseRequested);
  return {
    running,
    paused,
    pauseRequested,
    active: running || paused || pauseRequested,
    display: pauseRequested ? 'pause_requested' : paused ? 'paused' : (task?.state ?? 'idle'),
  };
}

export function planRefreshHint(
  t: TFunction,
  task: CodexPlanTypeRefreshTask,
  { pauseRequested, paused }: ReturnType<typeof planRefreshState>
) {
  if (pauseRequested) {
    return task.currentName
      ? t('auth_files.codex_plan_refresh_running_hint', { name: task.currentName })
      : t('auth_files.codex_plan_refresh_state_pause_requested');
  }

  if (paused) {
    return t('auth_files.codex_plan_refresh_state_paused');
  }

  if (task.state === 'running') {
    return task.currentName
      ? t('auth_files.codex_plan_refresh_running_hint', { name: task.currentName })
      : t('auth_files.codex_plan_refresh_running_hint_idle');
  }

  if (task.state === 'completed') {
    return t('auth_files.codex_plan_refresh_completed_hint', {
      processed: task.summary.processed,
      updated: task.summary.updated,
    });
  }

  if (task.state === 'completed_with_errors') {
    return t('auth_files.codex_plan_refresh_completed_with_errors_hint', {
      processed: task.summary.processed,
      updated: task.summary.updated,
      failed: task.summary.failed,
    });
  }

  if (task.state === 'failed') {
    const failedMessage =
      task.results.find((result) => result.status === 'failed' && result.error)?.error ?? '';
    return failedMessage
      ? t('auth_files.codex_plan_refresh_failed_hint', { message: failedMessage })
      : t('auth_files.codex_plan_refresh_failed_hint_fallback');
  }

  return t('auth_files.codex_plan_refresh_idle_hint');
}
