import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logsApi, type LogsQuery } from '@/services/api/logs';
import { logErrorStatus } from '@/features/logViewer/logData';
import { useLogMessages } from '@/features/logViewer/logMessages';
import { MAX_LOG_LINES } from './useLogBuffer';

interface Options {
  enabled: boolean;
  active: boolean;
  polling: boolean;
  onFile: (lines: string[], incremental: boolean) => void;
  reset: () => void;
}

const newPosition = () => ({ cursor: '', after: 0, readAt: '' });

function isCursorGap(error: unknown) {
  const status = logErrorStatus(error);
  if (status === 409 || status === 410) return true;
  if (status !== 400 || !error || typeof error !== 'object') return false;
  const body = 'data' in error ? error.data : 'details' in error ? error.details : error;
  return (
    !!body &&
    typeof body === 'object' &&
    (('gap' in body && body.gap === true) || ('code' in body && body.code === 'gap'))
  );
}

export function useFileLogs({ enabled, active, polling, onFile, reset }: Options) {
  const { t } = useTranslation();
  const deniedMessage = useLogMessages()('denied');
  const position = useRef(newPosition());
  const pending = useRef<AbortController | null>(null);
  const limitUnsupported = useRef(false);
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [denied, setDenied] = useState(false);
  const [gap, setGap] = useState<'reset' | 'skip' | false>(false);
  const [legacy, setLegacy] = useState(false);
  const [error, setError] = useState('');

  const cancel = useCallback(() => {
    if (pending.current) {
      pending.current.abort();
      pending.current = null;
      setLoading(false);
    }
  }, []);
  const clear = useCallback(
    (forgetCursor = false) => {
      cancel();
      if (forgetCursor) position.current = newPosition();
      reset();
      setError('');
      setGap(false);
      setLoading(false);
    },
    [cancel, reset]
  );

  const load = useCallback(
    async (manual = false) => {
      if (!enabled || !active || (unavailable && !manual)) return;
      if (pending.current && !manual) return;
      cancel();
      const controller = new AbortController();
      const { signal } = controller;
      pending.current = controller;
      const { cursor, after, readAt } = position.current;
      if (manual || !readAt) setLoading(true);
      const readPage = async (params: LogsQuery) => {
        if (limitUnsupported.current) return logsApi.fetchLogs(params, signal);
        try {
          return await logsApi.fetchLogs({ ...params, limit: MAX_LOG_LINES }, signal);
        } catch (err) {
          if (
            signal.aborted ||
            isCursorGap(err) ||
            ![400, 422].includes(logErrorStatus(err)) ||
            !(err instanceof Error && /limit/i.test(err.message))
          )
            throw err;
          limitUnsupported.current = true;
          return logsApi.fetchLogs(params, signal);
        }
      };
      try {
        // An opaque offset distinguishes identical lines in the same second.
        const params = cursor ? { cursor } : after && !manual ? { after } : {};
        let incremental = !!(params.cursor || params.after);
        const response = await readPage(params).catch((err: unknown) => {
          if (signal.aborted || !cursor || !isCursorGap(err)) throw err;
          // Forget both offsets even if the recovery read fails or gets cancelled.
          position.current = { ...newPosition(), readAt };
          setGap('reset');
          incremental = false;
          return logsApi.fetchLogs({ limit: MAX_LOG_LINES }, signal);
        });
        if (signal.aborted) return;
        if (response.cursor_reset) {
          incremental = false;
          setGap('reset');
        } else if (response.gap) {
          setGap('skip');
        }
        const timestamp = Number(response['latest-timestamp']);
        position.current = {
          cursor: response.cursor || '',
          after: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0,
          readAt: new Date().toLocaleTimeString(),
        };
        setLegacy(!response.cursor && position.current.after > 0);
        setDenied(false);
        setUnavailable(false);
        setError('');
        // Successful increments can skip oversized lines. Only snapshots and explicit resets replace the buffer.
        onFile(Array.isArray(response.lines) ? response.lines : [], incremental);
      } catch (err) {
        if (signal.aborted) return;
        const reason = err instanceof Error ? err.message : t('logs.load_error');
        if ([401, 403].includes(logErrorStatus(err))) {
          position.current = newPosition();
          reset();
          setDenied(true);
          setUnavailable(true);
          setError('');
        } else if (/logging to file disabled/i.test(reason)) {
          setDenied(false);
          setUnavailable(true);
          setError('');
        } else {
          setError(
            readAt ? t('console_overview.log_poll_failed', { time: readAt, reason }) : reason
          );
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
          pending.current = null;
        }
      }
    },
    [active, enabled, unavailable, cancel, onFile, t, reset]
  );

  useEffect(() => {
    if (!enabled) {
      position.current = newPosition();
      return;
    }
    if (active && !position.current.readAt) void load();
    return cancel;
  }, [active, enabled, load, cancel]);
  useEffect(() => {
    if (!enabled || !active || !polling || unavailable) return;
    const timer = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(timer);
  }, [enabled, active, polling, unavailable, load]);

  return {
    loading: enabled && loading,
    unavailable,
    gap,
    denied,
    legacy,
    error: denied ? deniedMessage : error,
    clear,
    refresh: () => load(true),
  };
}
