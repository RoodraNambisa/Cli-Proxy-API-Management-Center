import type { CodexPlanTypeRefreshTask } from '@/types';

// Older servers report control transitions as flags, others use state.
// Decide on polling, commands and presentation from the same snapshot.
export function planRefreshState(task: CodexPlanTypeRefreshTask | null) {
  const running = Boolean(task && (task.running || task.state === 'running'));
  const paused = Boolean(task && (task.paused || task.state === 'paused'));
  const pauseRequested = Boolean(task?.pauseRequested || task?.state === 'pause_requested');
  const active = running || paused || pauseRequested;
  const phase = task?.state ?? 'idle';
  const terminal =
    !active && (phase === 'completed' || phase === 'completed_with_errors' || phase === 'failed');
  return {
    running,
    paused,
    pauseRequested,
    active,
    terminal,
    clearBlocked: pauseRequested || (running && !paused),
    canPause: running && !paused && !pauseRequested,
    canResume: paused && !pauseRequested,
    display: pauseRequested ? 'pause_requested' : paused ? 'paused' : running ? 'running' : phase,
    visible:
      active ||
      phase !== 'idle' ||
      Boolean(task && (task.summary.processed || task.results.length || task.currentName)),
  };
}

export const planSelectionChanged = (task: CodexPlanTypeRefreshTask) =>
  task.results.some((result) => result.errorCategory === 'credential_changed');

export const isCodexPlanRefreshClearBlocked = (task: CodexPlanTypeRefreshTask | null) =>
  planRefreshState(task).clearBlocked;

export const shouldShowCodexPlanRefreshPanel = (
  task: CodexPlanTypeRefreshTask | null,
  loading: boolean
) => Boolean(task && (loading || planRefreshState(task).visible));

// A confirmation may outlive a status poll. Compare the selected task with
// the latest one, falling back to the original start time on older servers.
export function samePlanTask(
  a: CodexPlanTypeRefreshTask | null,
  b: CodexPlanTypeRefreshTask | null
) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.taskId || b.taskId) return a.taskId === b.taskId;
  return a.startedAt === b.startedAt;
}
