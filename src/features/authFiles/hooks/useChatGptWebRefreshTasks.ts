import { useCallback, useRef } from 'react';
import {
  accountInfoRefreshSummary,
  chatGptWebApi,
  ManagementTaskError,
  type ApiClientConnectionSnapshot,
  type ManagementTaskSummary,
} from '@/services/api';
import type { ChatGptWebAccountInfoRefreshTask } from '@/types';

const POLL_INTERVAL_MS = 1500;
const MAX_REFRESH_TASK_NAMES = 500;
const REFRESH_QUEUE_FULL_ERROR = 'refresh_queue_full';
const MAX_CAPACITY_WAIT_POLLS = 20;
const MAX_TASK_POLL_FAILURES = 3;
const MAX_TASK_STALL_POLLS = 400;
const REFRESH_TASK_NOT_FOUND_ERROR = 'refresh_task_not_found';
const REFRESH_TASK_STALLED_ERROR = 'refresh_task_stalled';

export type RefreshTaskControl = {
  task?: ManagementTaskSummary;
  connection: ApiClientConnectionSnapshot;
  abortController: AbortController;
  isCurrent: () => boolean;
  setUnsupported: (value: boolean) => void;
};

export const getErrorStatus = (error: unknown): number | undefined => {
  if (error === null || typeof error !== 'object') return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
};

async function cancelRefreshTask(control: RefreshTaskControl) {
  const task = control.task;
  control.task = undefined;
  if (!task?.cancelable) return;
  try {
    await chatGptWebApi.cancelAccountInfoRefreshTask(
      task.id,
      { followCanceling: false },
      control.connection
    );
  } catch (error) {
    // A lost DELETE response may hide a completed refresh. Recheck once, only
    // while the run is still active. Never re-submit or follow a retired page.
    if (!control.isCurrent() || getErrorStatus(error) === 404) return;
    try {
      const latest = await chatGptWebApi.getAccountInfoRefreshTask(
        task.id,
        control.abortController.signal,
        control.connection
      );
      const summary = accountInfoRefreshSummary(latest, task.id);
      if (summary.terminal && summary.status !== 'canceled') return latest;
    } catch {
      // Preserve the original polling error or stall report.
    }
  }
}

const createFailedRefreshTask = (
  id: string,
  names: string[],
  error: string
): ChatGptWebAccountInfoRefreshTask => ({
  id,
  state: 'completed_with_errors',
  total: names.length,
  processed: names.length,
  failed: names.length,
  results: names.map((name) => ({ name, status: 'failed', error })),
});

const TERMINAL_REFRESH_RESULT_STATUSES = new Set([
  'updated',
  'unchanged',
  'fresh',
  'partial',
  'failed',
  'canceled',
]);

const createStalledRefreshTask = (
  task: ChatGptWebAccountInfoRefreshTask,
  names: string[]
): ChatGptWebAccountInfoRefreshTask => {
  const currentResults = new Map((task.results ?? []).map((result) => [result.name, result]));
  const results = names.map((name) => {
    const current = currentResults.get(name);
    if (current && TERMINAL_REFRESH_RESULT_STATUSES.has(current.status)) return current;
    return { ...current, name, status: 'failed', error: REFRESH_TASK_STALLED_ERROR };
  });
  const count = (status: string) => results.filter((result) => result.status === status).length;
  const updated = count('updated');
  const unchanged = count('unchanged');
  const fresh = count('fresh');
  const partial = count('partial');
  const failed = count('failed');
  const canceled = count('canceled');
  return {
    id: task.id,
    state: 'completed_with_errors',
    total: results.length,
    processed: results.length,
    succeeded: updated + unchanged + fresh + partial,
    updated,
    unchanged,
    fresh,
    partial,
    failed,
    canceled,
    results,
  };
};

async function pollTask(
  initialTask: ChatGptWebAccountInfoRefreshTask,
  batchNames: string[],
  control: RefreshTaskControl,
  waitForPoll: () => Promise<void>
): Promise<ChatGptWebAccountInfoRefreshTask> {
  let task = initialTask;
  let summary = accountInfoRefreshSummary(task);
  control.task = summary;
  let consecutiveFailures = 0;
  let stalledPolls = 0;
  while (!summary.terminal) {
    // Each run owns at most one batch. IDs are only unique within a server.
    if (!control.isCurrent()) {
      void cancelRefreshTask(control);
      return task;
    }
    await waitForPoll();
    if (!control.isCurrent()) return task;
    try {
      const next = await chatGptWebApi.getAccountInfoRefreshTask(
        summary.id,
        control.abortController.signal,
        control.connection
      );
      if (!control.isCurrent()) return task;
      const nextSummary = accountInfoRefreshSummary(next, summary.id);
      consecutiveFailures = 0;
      stalledPolls =
        nextSummary.status === summary.status &&
        nextSummary.progress.processed === summary.progress.processed
          ? stalledPolls + 1
          : 0;
      task = next;
      summary = nextSummary;
      control.task = summary;
    } catch (error) {
      if (!control.isCurrent()) return task;
      if (getErrorStatus(error) === 404) {
        return createFailedRefreshTask(summary.id, batchNames, REFRESH_TASK_NOT_FOUND_ERROR);
      }
      if (error instanceof ManagementTaskError && error.code === 'invalid_task_response') {
        throw error;
      }
      consecutiveFailures += 1;
      if (consecutiveFailures < MAX_TASK_POLL_FAILURES) continue;
      const recovered = await cancelRefreshTask(control);
      if (recovered) return recovered;
      throw error;
    }
    if (stalledPolls >= MAX_TASK_STALL_POLLS && !summary.terminal) {
      const recovered = await cancelRefreshTask(control);
      return recovered ?? createStalledRefreshTask(task, batchNames);
    }
  }
  return task;
}

// Each hook instance owns its pending delays and runs. Task IDs can be reused
// across connections, so cancellation and release use the run object itself.
export function useChatGptWebRefreshTasks(reloadFiles: () => Promise<unknown>) {
  const timersRef = useRef(new Map<number, () => void>());
  const activeRunsRef = useRef(new Set<RefreshTaskControl>());

  const abortActiveRuns = useCallback((only?: RefreshTaskControl) => {
    for (const run of activeRunsRef.current) {
      if (only && run !== only) continue;
      activeRunsRef.current.delete(run);
      run.abortController.abort();
      void cancelRefreshTask(run);
    }
  }, []);

  const dispose = useCallback(() => {
    abortActiveRuns();
    const timers = timersRef.current;
    timers.forEach((resolve, timer) => {
      window.clearTimeout(timer);
      resolve();
    });
    timers.clear();
  }, [abortActiveRuns]);

  const waitForPoll = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          timersRef.current.delete(timer);
          resolve();
        }, POLL_INTERVAL_MS);
        timersRef.current.set(timer, resolve);
      }),
    []
  );

  const runRefresh = useCallback(
    async (names: string[], force: boolean, control: RefreshTaskControl) => {
      activeRunsRef.current.add(control);
      let pendingNames = names;
      const tasks: ChatGptWebAccountInfoRefreshTask[] = [];
      let capacityWaitPolls = 0;
      try {
        while (control.isCurrent() && pendingNames.length > 0) {
          let batchSize = Math.min(MAX_REFRESH_TASK_NAMES, pendingNames.length);
          if (force) {
            let snapshot;
            try {
              snapshot = await chatGptWebApi.getAccountInfo(
                control.connection,
                control.abortController.signal
              );
              if (control.isCurrent()) control.setUnsupported(false);
            } catch (error) {
              if (!control.isCurrent()) break;
              if (getErrorStatus(error) === 404) control.setUnsupported(true);
              throw error;
            }
            if (!control.isCurrent()) break;
            const availableCapacity = Math.max(
              0,
              snapshot.config['refresh-workers'] +
                snapshot.config['refresh-queue-size'] -
                snapshot.runtime.busy -
                snapshot.runtime.queued
            );
            batchSize = Math.min(batchSize, availableCapacity);
            if (batchSize === 0) {
              capacityWaitPolls += 1;
              if (capacityWaitPolls >= MAX_CAPACITY_WAIT_POLLS) {
                tasks.push(
                  createFailedRefreshTask(
                    'local-refresh-queue-full',
                    pendingNames,
                    REFRESH_QUEUE_FULL_ERROR
                  )
                );
                break;
              }
              await waitForPoll();
              if (!control.isCurrent()) break;
              continue;
            }
            capacityWaitPolls = 0;
          }
          const batchNames = pendingNames.slice(0, batchSize);
          pendingNames = pendingNames.slice(batchSize);
          let task;
          try {
            task = await chatGptWebApi.startAccountInfoRefreshTask(
              batchNames,
              force,
              control.connection
            );
          } catch (error) {
            if (!control.isCurrent()) break;
            if (getErrorStatus(error) === 404) control.setUnsupported(true);
            throw error;
          }
          try {
            tasks.push(await pollTask(task, batchNames, control, waitForPoll));
          } finally {
            control.task = undefined;
          }
          if (!control.isCurrent()) break;
        }
      } finally {
        if (control.isCurrent() && tasks.length > 0) {
          try {
            await reloadFiles();
          } catch {
            // A list reload failure must not discard completed refresh work or stop later batches.
          }
        }
        activeRunsRef.current.delete(control);
      }
      return control.isCurrent() ? tasks : [];
    },
    [reloadFiles, waitForPoll]
  );
  return { runRefresh, abortActiveRuns, dispose };
}
