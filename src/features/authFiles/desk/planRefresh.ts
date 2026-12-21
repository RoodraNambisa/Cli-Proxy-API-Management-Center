import type { TFunction } from 'i18next';
import type { CodexPlanTypeRefreshTask } from '@/types';

import { type planRefreshState, planSelectionChanged } from '../planRefreshState';

export function planRefreshHint(
  t: TFunction,
  task: CodexPlanTypeRefreshTask,
  { pauseRequested, paused, running }: ReturnType<typeof planRefreshState>
) {
  if (pauseRequested) {
    return task.currentName
      ? t('auth_files.codex_plan_refresh_running_hint', { name: task.currentName })
      : t('auth_files.codex_plan_refresh_state_pause_requested');
  }

  if (paused) {
    return t('auth_files.codex_plan_refresh_state_paused');
  }

  if (running) {
    return task.currentName
      ? t('auth_files.codex_plan_refresh_running_hint', { name: task.currentName })
      : t('auth_files.codex_plan_refresh_running_hint_idle');
  }

  if (task.state === 'completed' && planSelectionChanged(task)) {
    return t('auth_files.codex_plan_refresh_changed_summary');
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
