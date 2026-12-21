import { useMemo, useRef, useState } from 'react';
import {
  normalizeCheckSample,
  taskIsActive,
  checkConflict,
  poolRequestFailure,
  poolTask,
  type PoolTask,
} from '@/components/proxyPools/poolView';
import { proxyPoolsApi } from '@/services/api';
import type { ProxyPool } from '@/types';
import { errorStatus, getErrorMessage, type PoolFeedback } from './usePoolSession';
import { usePoolTaskHistory } from './usePoolTaskHistory';

function useTaskNotifications({ t, showNotification }: PoolFeedback) {
  const notifiedTasks = useRef(new Set<string>());
  const followedTasks = useRef(new Set<string>());

  const notifyCompletion = (task: PoolTask) => {
    const key = JSON.stringify([task.pool, task.id]);
    if (notifiedTasks.current.has(key)) return;
    notifiedTasks.current.add(key);
    const followed = followedTasks.current.delete(key);
    if (task.error) {
      showNotification(
        t('management_tasks_api.' + task.error.code, {
          defaultValue: t('management_tasks_api.proxy_check_failed'),
        }),
        'warning'
      );
    } else if (task.status === 'completed') {
      if (followed)
        showNotification(t('proxy_workspace.conflict_finished', { id: task.id }), 'info');
      else showNotification(t('proxy_pools.check_complete'), 'success');
    } else {
      showNotification(t('proxy_workspace.' + task.status), 'warning');
    }
  };

  const follow = (pool: string, id: string) => {
    followedTasks.current.add(JSON.stringify([pool, id]));
  };
  const lost = (pool: string, id: string) => {
    if (followedTasks.current.delete(JSON.stringify([pool, id]))) {
      showNotification(t('proxy_workspace.conflict_unavailable', { id }), 'warning');
    }
  };

  return { notifyCompletion, follow, lost };
}

export function usePoolChecks(
  isCurrentConnection: () => boolean,
  refreshStatus: (name: string) => Promise<void>,
  feedback: PoolFeedback
) {
  const { t, showNotification } = feedback;
  const {
    taskHistory,
    taskIssues,
    taskReads,
    checkResults,
    unsupported,
    resetChecks,
    ensureHistory,
    readSignal,
    supportsAsync,
    markAsync,
    reportRead,
    rememberTask,
    markMissing,
    isCurrentPool,
    rememberResults,
  } = usePoolTaskHistory(isCurrentConnection);
  const { notifyCompletion, follow, lost } = useTaskNotifications(feedback);
  const submissions = useRef(new Set<string>());
  const [checkingPools, setCheckingPools] = useState<ReadonlySet<string>>(() => new Set());
  const [checkSamples, setCheckSamples] = useState<Record<string, string>>({});
  const activeTasks = useMemo(
    () =>
      Object.values(taskHistory)
        .map((tasks) => tasks[0])
        .filter((task) => taskIsActive(task) && !checkingPools.has(task.pool)),
    [taskHistory, checkingPools]
  );
  const tasks = useMemo(() => Object.values(taskHistory).flat(), [taskHistory]);

  const applyCheckTask = (task: PoolTask) => {
    if (!isCurrentPool(task.pool) || taskHistory[task.pool]?.[0]?.id !== task.id) return;
    rememberTask(task);
    if (!task.terminal) return;
    notifyCompletion(task);
    void refreshStatus(task.pool).catch(() => {
      // A finished task remains useful if a status refresh races a pool change.
    });
  };

  const handlePollFailure = (pool: string, id: string, cause: unknown) => {
    if (!isCurrentPool(pool) || taskHistory[pool]?.[0]?.id !== id) return false;
    if (errorStatus(cause) !== 404 && errorStatus(cause) !== 405) {
      reportRead(pool, 'stale');
      return true;
    }
    lost(pool, id);
    markMissing(pool, poolRequestFailure(cause) === 'missing' ? 'missing' : 'lost', id);
    return false;
  };

  const followConflict = async (pool: string, error: unknown, signal: AbortSignal) => {
    const current = () => !signal.aborted && isCurrentPool(pool);
    const conflict = checkConflict(pool, error);
    if (!conflict) {
      showNotification(t('proxy_workspace.conflict_unresolved'), 'warning');
      return;
    }
    const { id } = conflict;
    markAsync(true);
    try {
      let task = conflict.snapshot;
      if (!task && conflict.legacy) {
        // Older ID-only responses can be reconciled against history, never by position.
        const match = (await proxyPoolsApi.getCheckTasks(pool, undefined, signal)).find(
          (item) => item.task_id === id
        );
        if (!current()) return;
        if (match) task = poolTask(pool, match, id);
      }
      if (!task) {
        task = {
          ...poolTask(pool, await proxyPoolsApi.getCheckTask(pool, id, signal), id),
          deferPoll: true,
        };
      }
      if (!current()) return;
      if (!task.terminal) follow(pool, id);
      rememberTask(task);
      showNotification(
        task.terminal
          ? t('proxy_workspace.conflict_finished', { id })
          : t('proxy_pools.check_task_reused'),
        'warning'
      );
    } catch {
      if (!current()) return;
      // Preserve the submission conflict even if the exact task can no longer be read.
      showNotification(t('proxy_workspace.conflict_unavailable', { id }), 'warning');
    }
  };

  const checkPool = async (pool: ProxyPool) => {
    const name = pool.name;
    const signal = readSignal();
    if (!signal || signal.aborted) return;
    const current = () => !signal.aborted && isCurrentPool(name);
    if (
      !isCurrentPool(name) ||
      submissions.current.has(name) ||
      taskIsActive(taskHistory[name]?.[0])
    )
      return;
    submissions.current.add(name);
    setCheckingPools(new Set(submissions.current));
    try {
      const sample = normalizeCheckSample(checkSamples[name]);
      if (supportsAsync() !== false) {
        try {
          const snapshot = await proxyPoolsApi.createCheckTask(name, sample);
          if (!current()) return;
          const task = poolTask(name, snapshot);
          rememberTask(task);
          if (!task.terminal) showNotification(t('proxy_pools.check_task_started'), 'success');
          else notifyCompletion(task);
          return;
        } catch (taskError) {
          if (!current()) return;
          if (errorStatus(taskError) === 409) {
            await followConflict(name, taskError, signal);
            return;
          }
          const failure = poolRequestFailure(taskError);
          if (failure === 'missing') {
            markMissing(name, 'missing');
            showNotification(t('proxy_workspace.pool_missing', { pool: name }), 'warning');
            return;
          }
          if (failure !== 'unsupported' || supportsAsync() === true) throw taskError;
          markAsync(false);
        }
      }
      const results = await proxyPoolsApi.checkPool(name, sample);
      if (!current()) return;
      rememberResults(name, results);
      await refreshStatus(name);
      if (!current()) return;
      showNotification(
        t('proxy_pools.check_complete'),
        results.some((result) => !result.ok) ? 'warning' : 'success'
      );
    } catch (checkError) {
      if (!current()) return;
      showNotification(
        [t('proxy_pools.check_failed'), getErrorMessage(checkError)].filter(Boolean).join(' '),
        'error'
      );
    } finally {
      submissions.current.delete(name);
      setCheckingPools(new Set(submissions.current));
    }
  };

  const onSample = (name: string, value: string) => {
    setCheckSamples((current) => ({ ...current, [name]: value }));
  };

  return {
    resetChecks,
    ensureHistory,
    taskIssues,
    taskReads,
    watchers: { activeTasks, applyCheckTask, handlePollFailure },
    list: {
      tasks: taskHistory,
      samples: checkSamples,
      results: checkResults,
      checkingPools,
      unsupported,
      onCheck: checkPool,
      onSample,
    },
    history: { tasks, legacyResults: checkResults, unsupported },
  };
}

export type PoolChecks = ReturnType<typeof usePoolChecks>;
