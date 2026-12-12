import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { chatGptWebApi, systemMetricsApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { errorText, getErrorStatus } from './format';
import { useSystemSession } from './useSystemSession';

const POLL_MS = 5000;

function useSnapshot<T>(enabled: boolean, fetchSnapshot: (signal: AbortSignal) => Promise<T>) {
  const current = useSystemSession();
  const [snapshot, setSnapshot] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const active = useRef(false);
  const request = useRef<AbortController | null>(null);
  const refresh = useCallback(
    async (mode: 'manual' | 'poll' | 'afterCancel' = 'manual') => {
      if (!active.current || !current() || (mode === 'poll' && unsupported)) return;
      if (request.current) {
        if (mode !== 'afterCancel') return;
        // A read started before cancellation cannot confirm the new task state.
        request.current.abort();
      }
      const background = mode === 'poll';
      const controller = new AbortController();
      request.current = controller;
      if (!background) setLoading(true);
      try {
        const next = await fetchSnapshot(controller.signal);
        if (controller.signal.aborted || !current()) return;
        setSnapshot(next);
        setError(null);
        setUnsupported(false);
      } catch (err) {
        if (controller.signal.aborted || !current()) return;
        const missing = getErrorStatus(err) === 404;
        setUnsupported(missing);
        setError(missing ? null : errorText(err));
        if (missing) setSnapshot(null);
      } finally {
        if (request.current === controller) {
          request.current = null;
          if (!background && current()) setLoading(false);
        }
      }
    },
    [current, fetchSnapshot, unsupported]
  );
  const start = useEffectEvent(() => {
    if (!unsupported) void refresh();
  });
  useEffect(() => {
    if (!enabled) return;
    active.current = true;
    start();
    return () => {
      active.current = false;
      if (request.current) {
        request.current.abort();
        request.current = null;
        setLoading(false);
      }
    };
  }, [enabled]);
  return { snapshot, setSnapshot, loading, error, unsupported, refresh };
}

const readMetrics = () => systemMetricsApi.get();

export function useSystemMetrics(connected: boolean) {
  const [connection] = useState(() => apiClient.captureConnection());
  const [tasksOpen, setTasksOpen] = useState(false);
  const readTasks = useCallback(
    (signal: AbortSignal) => chatGptWebApi.getImageTasks(signal, connection),
    [connection]
  );
  const cancel = useCallback(
    (id: string) => chatGptWebApi.cancelImageTask(id, connection),
    [connection]
  );
  const metrics = useSnapshot(connected, readMetrics);
  const data = metrics.snapshot;
  const hasImages = Boolean(
    data?.image_request_memory?.available ||
    data?.chatgpt_web_image_in_flight?.available ||
    data?.chatgpt_web_image_finalizers?.available ||
    data?.chatgpt_web_image_memory_finalizers?.available ||
    data?.chatgpt_web_image_poll_slots?.available ||
    data?.chatgpt_web_image_poll_breaker?.available ||
    data?.chatgpt_web_image_protocol?.available ||
    data?.image_spool?.available ||
    data?.image_request_phases?.available
  );
  const tasks = useSnapshot(connected && tasksOpen && hasImages, readTasks);
  const poll = useEffectEvent(() => {
    if (document.visibilityState === 'hidden') return;
    void metrics.refresh('poll');
    if (tasksOpen) void tasks.refresh('poll');
  });
  // Expanding diagnostics only starts a task read. It never restarts the process timer.
  useEffect(() => {
    if (!connected || metrics.unsupported) return;
    const timer = window.setInterval(() => poll(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [connected, metrics.unsupported]);
  return { metrics, tasks: { ...tasks, cancel }, tasksOpen, setTasksOpen, hasImages };
}
