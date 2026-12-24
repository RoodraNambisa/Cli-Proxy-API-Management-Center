import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { useTaskPolling } from '@/hooks/useTaskPolling';
import { isTaskUnavailable } from '@/utils/managementError';

type ReadMode = 'poll' | 'refresh' | 'cancel';
type TaskControl<T extends { id: string }> = {
  task: T | null;
  terminal: boolean;
  cancelRequested: boolean;
  prefix: 'auth_files.chatgpt_web_conversion' | 'auth_files.codex_identity';
  isCurrent: () => boolean;
  read: (id: string, signal: AbortSignal) => Promise<T>;
  requestCancel: (id: string) => Promise<T>;
  onTask: (task: T) => void;
  onUnavailable: () => void;
};

// A cancellation supersedes an outstanding read. Other reads must wait for
// the next tick. Never let an older task or management session publish a reply.
export function useCredentialTask<T extends { id: string }>({
  task,
  terminal,
  cancelRequested,
  prefix,
  isCurrent,
  read,
  requestCancel,
  onTask,
  onUnavailable,
}: TaskControl<T>) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const id = task?.id ?? '';
  const requests = useManagementRequest(id);
  const warned = useRef(false);
  const pending = useRef<{ mode: ReadMode } | null>(null);
  const [action, setAction] = useState<ReadMode | null>(null);
  useLayoutEffect(() => {
    pending.current = null;
    warned.current = false;
    setAction(null);
  }, [requests]);

  async function run(mode: ReadMode) {
    if (!id || terminal || !isCurrent()) return;
    const cancel = mode === 'cancel';
    if (pending.current && (!cancel || pending.current.mode === 'cancel')) return;
    if (cancel && cancelRequested) return;
    const operation = requests.begin(cancel ? 'replace' : 'exclusive');
    if (!operation) return;
    const ticket = { mode };
    pending.current = ticket;
    if (mode !== 'poll') setAction(mode);
    const current = () => pending.current === ticket && operation.current() && isCurrent();
    try {
      const result = cancel ? await requestCancel(id) : await read(id, operation.signal);
      if (!current()) return;
      if (result.id !== id) throw new Error('Unexpected task ID');
      warned.current = false;
      onTask(result);
      if (cancel) notify(t(prefix + '_cancel_requested'), 'info');
    } catch (error) {
      if (!current()) return;
      if (isTaskUnavailable(error)) {
        onUnavailable();
        notify(t('auth_files.task_unavailable'), 'warning');
        return;
      }
      if (mode === 'poll' && warned.current) return;
      const message = error instanceof Error ? error.message : '';
      notify(t(prefix + (cancel ? '_cancel_failed' : '_refresh_failed'), { message }), 'error');
      if (!cancel) warned.current = true;
    } finally {
      if (operation.finish() && pending.current === ticket) {
        pending.current = null;
        if (mode !== 'poll' && isCurrent()) setAction(null);
      }
    }
  }

  useTaskPolling(terminal ? undefined : id, () => run('poll'));

  return {
    refresh: () => run('refresh'),
    cancel: () => run('cancel'),
    refreshing: action === 'refresh',
    canceling: action === 'cancel',
  };
}
