import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTaskPolling } from '@/hooks/useTaskPolling';
import { isTaskUnavailable } from '@/utils/managementError';
import { useTranslation } from 'react-i18next';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { useNotificationStore } from '@/stores/useNotificationStore';
import type { ChatGptWebLoginTaskState } from '@/types';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';

type Operation = 'start' | 'refresh' | 'cancel' | 'poll';
type Task = { id: string; state: ChatGptWebLoginTaskState };
export type TaskAdapter<T extends Task> = {
  kind: 'login' | 'import';
  read: (id: string, signal: AbortSignal) => Promise<T>;
  cancel: (id: string) => Promise<T>;
  terminal: (state: ChatGptWebLoginTaskState) => boolean;
};

// The page owns observation, not the lifetime of the server job. A newer
// operation supersedes polling, but only the explicit cancel action sends
// a cancellation to the server.
export function useAccountTask<T extends Task>(adapter: TaskAdapter<T>) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const requests = useManagementRequest();
  const [task, setTask] = useState<T | null>(null);
  const [busy, setBusy] = useState<Operation>();
  const cursor = useRef<{
    owner: typeof requests;
    task: T | null;
    busy?: Operation;
    warned: boolean;
  }>({
    owner: requests,
    task: null,
    warned: false,
  });
  useLayoutEffect(() => {
    if (cursor.current.owner === requests) return;
    cursor.current = { owner: requests, task: null, warned: false };
    setTask(null);
    setBusy(undefined);
  }, [requests]);
  const active = !!task && !adapter.terminal(task.state);
  const prefix = adapter.kind === 'login' ? 'chatgpt_web.task' : 'chatgpt_web.import_task';
  const run = useCallback(
    async (
      op: Operation,
      id: string,
      send: (signal: AbortSignal) => Promise<T>,
      accepted?: () => void
    ) => {
      const state = cursor.current;
      if (state.owner !== requests) return;
      const current = state.task;
      if (state.busy === 'start' || state.busy === 'cancel') return;
      if (op === 'start') {
        if (current && !adapter.terminal(current.state)) return;
      } else {
        if (!current || current.id !== id) return;
        if (op === 'cancel' && (current.state === 'canceling' || adapter.terminal(current.state)))
          return;
        if (op === 'poll' && (state.busy || adapter.terminal(current.state))) return;
      }
      const request = requests.begin();
      if (!request) return;
      state.busy = op;
      if (op !== 'poll') setBusy(op);
      try {
        const result = await send(request.signal);
        if (!request.current()) return;
        if (!result?.id || (op !== 'start' && result.id !== id))
          throw new Error(t('common.unknown_error'));
        if (op !== 'start' && current && !adapter.terminal(result.state)) {
          if (
            adapter.terminal(current.state) ||
            (current.state === 'canceling' && result.state !== 'canceling')
          )
            return;
        }
        state.task = result;
        state.warned = false;
        setTask(result);
        accepted?.();
        if (op === 'start') notify(t(`${prefix}_started`), 'success');
        if (op === 'cancel') notify(t(`${prefix}_cancel_requested`), 'info');
      } catch (error) {
        if (!request.current()) return;
        if (op !== 'start' && isTaskUnavailable(error)) {
          state.task = null;
          setTask(null);
          notify(t('auth_files.task_unavailable'), 'warning');
          return;
        }
        if (op === 'poll' && state.warned) return;
        const action = op === 'poll' ? 'refresh' : op;
        notify(
          `${t(`${prefix}_${action}_failed`)}: ${getChatGptWebErrorMessage(error, t)}`,
          'error'
        );
        state.warned = true;
      } finally {
        if (request.finish()) {
          state.busy = undefined;
          if (op !== 'poll') setBusy(undefined);
        }
      }
    },
    [adapter, notify, prefix, requests, t]
  );

  const refresh = useCallback(
    (id: string) => run('refresh', id, (signal) => adapter.read(id, signal)),
    [adapter, run]
  );
  useTaskPolling(active && !busy ? task?.id : undefined, (id) =>
    run('poll', id, (signal) => adapter.read(id, signal))
  );

  return {
    active,
    task,
    starting: busy === 'start',
    refreshing: busy === 'refresh',
    canceling: busy === 'cancel',
    start: (send: () => Promise<T>, accepted: () => void) => run('start', '', send, accepted),
    refresh,
    cancel: () => task && run('cancel', task.id, () => adapter.cancel(task.id)),
  };
}
