import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shouldShowLogsNavigation } from '@/components/layout/navigation';
import { historyStorageApi } from '@/services/api';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { supportsLogManagementV2 } from '@/services/api/configLogging';
import { normalizeUsagePruneTask } from '@/services/api/historyStorage';
import {
  ManagementTaskError,
  managementTaskError,
  normalizeManagementTask,
  type ManagementTaskSummary,
  type TaskSnapshot,
} from '@/services/api/taskAdapter';
import {
  useAuthStore,
  useConfigStore,
  useNotificationStore,
  useStartupStatusStore,
} from '@/stores';
import type {
  ApiError,
  HistoryPruneRequest,
  StorageHistorySnapshot,
  UsagePruneTask,
} from '@/types';
import { errorText, getErrorStatus } from './format';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useSystemSession, writesBlocked } from './useSystemSession';

export type PruneTask = ManagementTaskSummary & { pruned: number; policy?: HistoryPruneRequest };
export type StorageKind = 'usage' | 'logs';

const usageTarget = { kind: 'usage_prune' } as const;

function logCleanupMode({ config, loading, error }: ReturnType<typeof useConfigStore.getState>) {
  // An unresolved configuration must never authorize a legacy deletion.
  if (!config?.raw || loading || error || !shouldShowLogsNavigation(config)) return null;
  return supportsLogManagementV2(config.raw) ? 'preview' : 'legacy';
}

export function pruneTask(snapshot: TaskSnapshot<UsagePruneTask>): PruneTask {
  const summary = snapshot.task_summary ?? normalizeManagementTask(usageTarget, snapshot);
  return { ...summary, pruned: snapshot.pruned, policy: snapshot.policy };
}

function conflictPolicy(error: ApiError, id: string) {
  const body = error.data ?? error.details;
  if (!body || typeof body !== 'object' || !('task' in body)) return;
  const task = body.task;
  if (!task || typeof task !== 'object' || !('task_id' in task) || task.task_id !== id) return;
  if ('policy' in task) return normalizeUsagePruneTask({ policy: task.policy }).policy;
}

// Storage reads and task polls can complete in either order.
function newerProgress(previous: PruneTask | null, next: PruneTask | null) {
  if (
    previous &&
    next &&
    previous.id === next.id &&
    !next.terminal &&
    (previous.terminal ||
      previous.progress.processed > next.progress.processed ||
      (previous.status === 'running' && next.status === 'queued'))
  )
    return previous;
  return next;
}

function usePrunePolling(
  activeId: string,
  connection: ApiClientConnectionSnapshot,
  done: () => boolean,
  report: (task: PruneTask) => void,
  failed: (message: string, stop: boolean) => void
) {
  const current = useSystemSession();
  const isDone = useEffectEvent(done);
  const update = useEffectEvent(report);
  const onError = useEffectEvent(failed);
  useEffect(() => {
    if (!activeId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer = 0;
    const obsolete = () => signal.aborted || !current() || isDone();
    const poll = async () => {
      if (obsolete()) return;
      try {
        const snapshot = await historyStorageApi.getUsagePruneTask(activeId, signal, connection);
        if (obsolete()) return;
        const next = pruneTask(snapshot);
        if (next.id !== activeId) throw new ManagementTaskError('invalid_task_response');
        update(next);
        if (next.terminal) return;
      } catch (err) {
        if (obsolete()) return;
        const failure = managementTaskError(usageTarget, err);
        const stop = failure.status === 404 || failure.code === 'invalid_task_response';
        onError(failure.message, stop);
        if (stop) return;
      }
      if (!signal.aborted) timer = window.setTimeout(() => void poll(), 1500);
    };
    timer = window.setTimeout(() => void poll(), 1000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeId, connection, current]);
}

function usePruneNotifications() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const completed = useRef(new Set<string>());
  // A 409 or a restored snapshot can identify work to follow, never a successful submission.
  const acceptedId = useRef<string | null>(null);
  function notifyResult(next: PruneTask) {
    if (next.id && completed.current.has(next.id)) return;
    if (next.id) {
      // Match the management API's window of 16 recent jobs.
      const recent = completed.current;
      recent.add(next.id);
      const oldest = recent.values().next();
      if (recent.size > 16 && !oldest.done) recent.delete(oldest.value);
    }
    const submitted = acceptedId.current === next.id;
    if (submitted) acceptedId.current = null;
    if (next.status === 'completed') {
      showNotification(
        t(
          submitted
            ? 'system_info.history_storage.cleanup_success'
            : 'system_workspace.followed_cleanup_complete',
          { count: next.pruned }
        ),
        submitted ? 'success' : 'info'
      );
    } else {
      showNotification(
        next.error?.message ||
          t('system_info.history_storage.cleanup_task_failed', {
            code: next.error?.code || 'usage_prune_failed',
          }),
        'error'
      );
    }
  }

  return { completed, acceptedId, notifyResult };
}

export function useStorageHistory(connectionKey: string) {
  const { t } = useTranslation();
  const current = useSystemSession();
  const [connection] = useState(() => apiClient.captureConnection());
  const [logScope] = useState(() => {
    const auth = useAuthStore.getState();
    return { key: managementConnectionKey(auth), serverId: connection.serverId ?? auth.serverId };
  });
  const hasLogAccess = (state: ReturnType<typeof useAuthStore.getState>) =>
    state.isAuthenticated &&
    state.connectionStatus === 'connected' &&
    !state.serverIdMismatch &&
    managementConnectionKey(state) === logScope.key &&
    (!logScope.serverId || state.serverId === logScope.serverId);
  const allowed = useAuthStore(hasLogAccess);
  const mode = useConfigStore(logCleanupMode);
  const [history, setHistory] = useState<StorageHistorySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [unsupported, setUnsupported] = useState(false);
  const [error, setError] = useState('');
  const [task, setTask] = useState<PruneTask | null>(null);
  const [taskError, setTaskError] = useState('');
  const [pollStopped, setPollStopped] = useState(false);
  const [cleaning, setCleaning] = useState<StorageKind | null>(null);
  const [cleanupError, setCleanupError] = useState('');
  // Each read also identifies the snapshot used by any open cleanup confirmation.
  const historyRead = useRef<AbortController | null>(null);
  const { completed, acceptedId, notifyResult } = usePruneNotifications();
  const busy = useRef(false);
  const activeId = task && !task.terminal ? task.id : '';
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);

  async function load(reason: 'initial' | 'refresh' | 'cleanup' = 'refresh') {
    if (!current()) return;
    const previous = historyRead.current;
    const request = new AbortController();
    historyRead.current = request;
    previous?.abort();
    setLoading(true);
    const startup = useStartupStatusStore.getState();
    const reuse =
      reason === 'initial' &&
      startup.connectionKey === connectionKey &&
      (startup.loading || startup.support !== 'unknown');
    if (reason !== 'cleanup' && !reuse) void startup.load(connectionKey);
    try {
      const next = await historyStorageApi.getStorageHistory(connection, request.signal);
      if (!current() || request !== historyRead.current) return;
      const { active, recent } = next.usage.prune_tasks;
      const latest = active ?? recent[0];
      const head = latest ? pruneTask(latest) : null;
      const stale = head && !head.terminal && completed.current.has(head.id);
      setHistory(next);
      setUnsupported(false);
      setError('');
      setTaskError('');
      setPollStopped(false);
      if (activeId && head?.id === activeId && head.terminal) notifyResult(head);
      setTask((previous) => {
        if (stale) return previous;
        // Keep polling the known ID even if a concurrent storage read lists another task.
        if (previous && !previous.terminal && !pollStopped && previous.id !== head?.id)
          return previous;
        if (reason === 'cleanup' && previous?.terminal && !active && head?.id !== previous.id)
          return previous;
        return newerProgress(previous, head);
      });
    } catch (err) {
      if (!current() || request !== historyRead.current) return;
      const legacy = getErrorStatus(err) === 404;
      setUnsupported(legacy);
      setError(legacy ? '' : errorText(err, t('system_info.history_storage.unavailable')));
      if (legacy) setHistory(null);
    } finally {
      if (current() && request === historyRead.current) setLoading(false);
    }
  }

  const initialLoad = useEffectEvent(() => void load('initial'));
  useEffect(() => {
    initialLoad();
    return () => {
      const request = historyRead.current;
      historyRead.current = null;
      request?.abort();
    };
  }, []);

  usePrunePolling(
    pollStopped ? '' : activeId,
    connection,
    () => completed.current.has(activeId),
    (next) => {
      setTask((previous) => (previous?.id === next.id ? newerProgress(previous, next) : previous));
      setTaskError('');
      if (next.terminal) {
        notifyResult(next);
        void load('cleanup');
      }
    },
    (message, stop) => {
      setTaskError(message);
      if (stop) setPollStopped(true);
    }
  );

  const canClean = (target: 'usage' | 'preview' | 'legacy') => {
    if (!current() || writesBlocked() || busy.current) return false;
    if (target === 'usage') return true;
    // A confirmation may outlive its capability or the connection that loaded the summary.
    return (
      hasLogAccess(useAuthStore.getState()) &&
      logCleanupMode(useConfigStore.getState()) === target &&
      connection.generation === apiClient.captureConnection().generation
    );
  };

  const confirmCleanup = (kind: StorageKind, request: HistoryPruneRequest) => {
    const target = kind === 'usage' ? 'usage' : 'legacy';
    if (!canClean(target) || (kind === 'usage' && activeId)) return;
    const revision = historyRead.current;
    let confirmed = false;
    showConfirmation({
      title: t('system_info.history_storage.' + kind + '_cleanup_title'),
      message: t('system_info.history_storage.' + kind + '_cleanup_confirm', {
        days: request.older_than_days,
        megabytes: request.max_storage_megabytes,
      }),
      variant: 'danger',
      confirmText: t('system_info.history_storage.cleanup_action'),
      onConfirm: async () => {
        if (confirmed || !canClean(target)) return;
        confirmed = true;
        if (revision !== historyRead.current) {
          showNotification(t('system_workspace.history_changed'), 'warning');
          return;
        }
        busy.current = true;
        setCleaning(kind);
        setCleanupError('');
        try {
          if (kind === 'usage') {
            acceptedId.current = null;
            const result = await historyStorageApi.pruneUsage(request, connection);
            if (!current()) return;
            const next = pruneTask(result);
            acceptedId.current = next.id;
            setTask(next);
            setTaskError('');
            setPollStopped(false);
            if (next.terminal) {
              notifyResult(next);
              if (next.status === 'completed') await load('cleanup');
            } else showNotification(t('system_info.history_storage.cleanup_started'), 'info');
          } else {
            const result = await historyStorageApi.pruneLogs(request, connection);
            if (!current()) return;
            if (result.failed_files) {
              const message = t('system_workspace.log_partial', {
                removed: result.removed_files,
                failed: result.failed_files,
              });
              setCleanupError(message);
              showNotification(message, 'warning');
            } else
              showNotification(
                t('system_info.history_storage.cleanup_success', { count: result.removed_files }),
                'success'
              );
            await load('cleanup');
          }
        } catch (err) {
          if (!current()) return;
          const failure = kind === 'usage' ? managementTaskError(usageTarget, err) : null;
          if (
            failure &&
            getErrorStatus(err) === 409 &&
            (failure.code === 'usage_prune_in_progress' || failure.code === 'task_request_failed')
          ) {
            showNotification(t('system_workspace.cleanup_conflict'), 'warning');
            const active = failure.activeTask;
            if (active?.id && !active.terminal) {
              // Some servers only return the ID of the running task.
              setTask({
                ...normalizeManagementTask(usageTarget, {
                  task_summary: { ...active, status: active.status ?? 'running' },
                }),
                policy: conflictPolicy(err as ApiError, active.id),
                pruned: 0,
              });
              setTaskError('');
              setPollStopped(false);
            } else {
              await load('cleanup');
            }
          } else {
            const message =
              failure?.message || errorText(err, t('system_info.history_storage.cleanup_failed'));
            setCleanupError(message);
            showNotification(message, 'error');
          }
        } finally {
          busy.current = false;
          if (current()) setCleaning(null);
        }
      },
    });
  };

  return {
    history,
    loading,
    unsupported,
    error,
    task,
    taskError,
    cleanupError,
    cleaning,
    confirmCleanup,
    logCleanup: allowed ? mode : null,
    canPreviewLogs: () => canClean('preview'),
    onLogsPruned: () => void load('cleanup'),
    refresh: () => void load(),
  };
}
