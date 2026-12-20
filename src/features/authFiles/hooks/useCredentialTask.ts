import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';
import { useAuthFilesScope } from './useAuthFilesList';

type ReadMode = 'poll' | 'refresh' | 'cancel';
type TaskControl<T extends { id: string }> = {
  task: T | null;
  terminal: boolean;
  cancelRequested: boolean;
  prefix: 'auth_files.chatgpt_web_conversion' | 'auth_files.codex_identity';
  isCurrent: () => boolean;
  read: (id: string) => Promise<T>;
  requestCancel: (id: string) => Promise<T>;
  onTask: (task: T) => void;
};

const pollIntervalMs = 1500;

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
}: TaskControl<T>) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const id = task?.id ?? '';
  const ownsTask = useAuthFilesScope(id);
  const warned = useRef(false);
  const pending = useRef<{ mode: ReadMode } | null>(null);
  const [action, setAction] = useState<ReadMode | null>(null);
  useLayoutEffect(() => {
    pending.current = null;
    warned.current = false;
    setAction(null);
  }, [id]);

  async function run(mode: ReadMode) {
    if (!id || terminal || !ownsTask() || !isCurrent()) return;
    const cancel = mode === 'cancel';
    if (pending.current && (!cancel || pending.current.mode === 'cancel')) return;
    if (cancel && cancelRequested) return;
    const ticket = { mode };
    pending.current = ticket;
    if (mode !== 'poll') setAction(mode);
    const current = () => pending.current === ticket && ownsTask() && isCurrent();
    try {
      const result = await (cancel ? requestCancel : read)(id);
      if (!current()) return;
      if (result.id !== id) throw new Error('Unexpected task ID');
      warned.current = false;
      onTask(result);
      if (cancel) notify(t(prefix + '_cancel_requested'), 'info');
    } catch (error) {
      if (!current() || (mode === 'poll' && warned.current)) return;
      const message = error instanceof Error ? error.message : '';
      notify(t(prefix + (cancel ? '_cancel_failed' : '_refresh_failed'), { message }), 'error');
      if (!cancel) warned.current = true;
    } finally {
      if (pending.current === ticket) {
        pending.current = null;
        if (mode !== 'poll' && ownsTask() && isCurrent()) setAction(null);
      }
    }
  }

  // Keep the timer independent of changing list callbacks and translations.
  const poll = useEffectEvent(() => run('poll'));
  useEffect(() => {
    if (!id || terminal) return;
    let disposed = false;
    let timer: number;
    const tick = async () => {
      await poll();
      if (!disposed) timer = window.setTimeout(tick, pollIntervalMs);
    };
    timer = window.setTimeout(tick, pollIntervalMs);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [id, terminal]);

  return {
    refresh: () => run('refresh'),
    cancel: () => run('cancel'),
    refreshing: action === 'refresh',
    canceling: action === 'cancel',
  };
}
