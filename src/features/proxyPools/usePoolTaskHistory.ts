import { useCallback, useEffect, useRef, useState } from 'react';
import {
  poolRequestFailure,
  poolTask,
  taskIsActive,
  updateTaskList,
  type PoolTask,
} from '@/components/proxyPools/poolView';
import { proxyPoolsApi } from '@/services/api';
import type { ProxyCheckResult } from '@/types';

type ReadIssue = 'missing' | 'stale' | 'lost';
type HistoryRequest = { changed: boolean; lost?: Set<string> };
type HistoryRead = {
  controller: AbortController;
  names: ReadonlySet<string>;
  requested: Map<string, HistoryRequest | null>;
  unsupported: Set<string>;
};

function retainPools<T>(current: Record<string, T>, names: ReadonlySet<string>) {
  return Object.fromEntries(Object.entries(current).filter(([name]) => names.has(name)));
}

function mergeHistory(tasks: PoolTask[], previous: PoolTask | undefined, newer: boolean) {
  // History can finish after a submission or poll. Keep the newer snapshot at the head.
  if (newer && previous) return updateTaskList(tasks, previous);
  const active =
    previous && taskIsActive(previous)
      ? (tasks.find((task) => task.id === previous.id) ?? previous)
      : tasks.find(taskIsActive);
  return active ? updateTaskList(tasks, active) : tasks;
}

export function usePoolTaskHistory(isCurrentConnection: () => boolean) {
  const [taskHistory, setTaskHistory] = useState<Record<string, PoolTask[]>>({});
  const [taskReads, setTaskReads] = useState(0);
  const [taskIssues, setTaskIssues] = useState<Record<string, ReadIssue>>({});
  const [checkResults, setCheckResults] = useState<Record<string, ProxyCheckResult[]>>({});
  const [asyncTasksSupported, setAsyncTasksSupported] = useState<boolean | null>(null);
  const asyncCapability = useRef<boolean | null>(null);
  const catalog = useRef<HistoryRead | null>(null);

  useEffect(() => () => catalog.current?.controller.abort(), []);

  const resetChecks = useCallback((names: ReadonlySet<string>) => {
    catalog.current?.controller.abort();
    catalog.current = {
      controller: new AbortController(),
      names,
      requested: new Map(),
      unsupported: new Set(),
    };
    setTaskReads(0);
    setTaskHistory((current) => retainPools(current, names));
    setTaskIssues((current) => retainPools(current, names));
    setCheckResults((current) => retainPools(current, names));
  }, []);

  const isCurrentPool = useCallback(
    (name: string) => isCurrentConnection() && catalog.current?.names.has(name) === true,
    [isCurrentConnection]
  );

  const markAsync = useCallback((supported: boolean) => {
    if (asyncCapability.current === true && !supported) return;
    asyncCapability.current = supported;
    setAsyncTasksSupported(supported);
  }, []);

  const reportRead = useCallback((name: string, issue?: ReadIssue) => {
    setTaskIssues((current) => {
      if (current[name] === issue) return current;
      const next = { ...current };
      if (issue) next[name] = issue;
      else delete next[name];
      return next;
    });
  }, []);

  // Only a pending history read can replay progress or revive a task lost during polling.
  const invalidateHistory = useCallback((name: string, lostId?: string) => {
    const request = catalog.current?.requested.get(name);
    if (!request) return;
    request.changed = true;
    if (lostId) {
      request.lost ??= new Set();
      request.lost.add(lostId);
    }
  }, []);

  const rememberTask = useCallback(
    (task: PoolTask) => {
      const name = task.pool;
      invalidateHistory(name);
      markAsync(true);
      reportRead(name);
      setTaskHistory((current) => ({
        ...current,
        [name]: updateTaskList(current[name] ?? [], task),
      }));
    },
    [invalidateHistory, markAsync, reportRead]
  );

  function markMissing(name: string, issue: 'missing' | 'lost', id?: string) {
    invalidateHistory(name, id);
    if (id) {
      setTaskHistory((current) => ({
        ...current,
        [name]: (current[name] ?? []).filter((task) => task.id !== id),
      }));
    }
    reportRead(name, issue);
  }

  const ensureHistory = useCallback(
    async (name: string) => {
      const read = catalog.current;
      if (!read || !isCurrentPool(name) || read.requested.has(name)) return;
      const request: HistoryRequest = { changed: false };
      read.requested.set(name, request);
      const { signal } = read.controller;
      const current = () => !signal.aborted && read === catalog.current && isCurrentConnection();
      setTaskReads((count) => count + 1);
      try {
        const items = await proxyPoolsApi.getCheckTasks(name, undefined, signal);
        if (!current()) return;
        const snapshots = items.map((item) => poolTask(name, item));
        const tasks = request.lost
          ? snapshots.filter((task) => !request.lost?.has(task.id))
          : snapshots;
        const newer = request.changed;
        markAsync(true);
        if (!newer) reportRead(name);
        setTaskHistory((history) => ({
          ...history,
          [name]: mergeHistory(tasks, history[name]?.[0], newer),
        }));
      } catch (error) {
        if (!current() || request.changed) return;
        const failure = poolRequestFailure(error);
        if (failure === 'unsupported' && asyncCapability.current !== true) {
          read.unsupported.add(name);
          if (read.unsupported.size === read.names.size) markAsync(false);
          return;
        }
        reportRead(name, failure === 'missing' ? 'missing' : 'stale');
      } finally {
        read.requested.set(name, null);
        if (current()) setTaskReads((count) => count - 1);
      }
    },
    [isCurrentConnection, isCurrentPool, markAsync, reportRead]
  );

  const rememberResults = (name: string, results: ProxyCheckResult[]) => {
    setCheckResults((current) => ({ ...current, [name]: results }));
  };

  return {
    taskHistory,
    checkResults,
    taskIssues,
    taskReads,
    unsupported: asyncTasksSupported === false,
    resetChecks,
    ensureHistory,
    readSignal: () => catalog.current?.controller.signal,
    isCurrentPool,
    markMissing,
    markAsync,
    rememberTask,
    rememberResults,
    reportRead,
    supportsAsync: () => asyncCapability.current,
  };
}
