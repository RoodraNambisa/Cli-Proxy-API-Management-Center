import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { logErrorStatus, probeLogs } from '@/features/logViewer/logData';
import { streamLiveLogs, type LiveLogEvent, type LiveLogQuery } from '@/services/api/liveLogs';
import type { LogStatus } from '@/services/api/logs';

export type LiveLogConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'paused'
  | 'error'
  | 'fallback';

type UseLiveLogsOptions = {
  enabled: boolean;
  active?: boolean;
  paused: boolean;
  connected: boolean;
  scopeKey: string;
  status?: LogStatus | null;
  query: LiveLogQuery;
  onLine: (line: LiveLogEvent) => void;
  onReset?: (reason?: 'revoke') => void;
};

function detailLevel(status?: LogStatus | null): 'safe' | 'full' | undefined {
  const level = status?.diagnostics_detail_level;
  return level === 'safe' || level === 'full' ? level : undefined;
}

const waitForRetry = (milliseconds: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish, { once: true });
  });

export const useLiveLogs = (options: UseLiveLogsOptions) => {
  const { enabled, active = true, paused, connected, scopeKey, query, onLine, onReset } = options;
  const [connection, setConnection] = useState<{ key: string; state: LiveLogConnectionState }>({
    key: '',
    state: 'idle',
  });
  // A reconnect is only a probe. Keep the file source until a live stream actually opens.
  const [fileScope, setFileScope] = useState<string | null>(null);
  if (fileScope !== null && (!enabled || !connected || fileScope !== scopeKey)) {
    setFileScope(null);
  }
  const [gapState, setGapState] = useState({ streamKey: scopeKey, count: 0 });
  const [errorState, setErrorState] = useState({ streamKey: scopeKey, message: '', denied: false });
  const [retryGeneration, setRetryGeneration] = useState(0);
  const cursorRef = useRef(0);
  const appliedKey = useRef('');
  const fallbackScope = useRef<string | null>(null);
  const onLineRef = useRef(onLine);
  const onResetRef = useRef(onReset);
  const effectiveLevel = useRef(detailLevel(options.status));
  const recheck = useRef(false);

  const queryKey = useMemo(() => JSON.stringify(query), [query]);
  const requestQuery = useMemo(() => JSON.parse(queryKey) as LiveLogQuery, [queryKey]);
  const streamKey = `${scopeKey}\u0000${queryKey}`;

  useLayoutEffect(() => {
    onLineRef.current = onLine;
    onResetRef.current = onReset;
  }, [onLine, onReset]);

  const revoke = useCallback(() => {
    appliedKey.current = '';
    cursorRef.current = 0;
    setGapState({ streamKey: '', count: 0 });
    onResetRef.current?.('revoke');
  }, []);

  useLayoutEffect(() => {
    // A missing configuration snapshot during refresh is not a policy change.
    const reportedLevel = detailLevel(options.status);
    if (!reportedLevel || effectiveLevel.current === reportedLevel) return;
    effectiveLevel.current = reportedLevel;
    if (reportedLevel === 'safe' && appliedKey.current) {
      revoke();
      setRetryGeneration((value) => value + 1);
    }
  }, [options.status, revoke]);

  useEffect(() => {
    if (!enabled || !connected) {
      fallbackScope.current = null;
      appliedKey.current = '';
      return;
    }
    // While paused or reading files, search only the retained buffer. Reconnect explicitly
    // after a fallback, so changing local filters cannot restart stopped polling.
    if (!active || paused || fallbackScope.current === scopeKey) return;
    fallbackScope.current = null;
    const setStreamState = (state: LiveLogConnectionState) =>
      setConnection({ key: streamKey, state });
    // A failed retry on a legacy server must leave its file buffer intact.
    const resetOnOpen = () => {
      if (appliedKey.current === streamKey) return;
      appliedKey.current = streamKey;
      cursorRef.current = 0;
      onResetRef.current?.();
    };

    const fallback = () => {
      if (appliedKey.current) revoke();
      fallbackScope.current = scopeKey;
      setFileScope(scopeKey);
      setStreamState('fallback');
    };
    const controller = new AbortController();
    const { signal } = controller;
    let retryAttempt = 0;
    const subscribe = async () => {
      let opened = false;
      let finished = false;
      try {
        await streamLiveLogs(
          { ...requestQuery, cursor: appliedKey.current === streamKey ? cursorRef.current : 0 },
          {
            onOpen: () => {
              if (signal.aborted || finished) return;
              opened = true;
              resetOnOpen();
              setFileScope(null);
              retryAttempt = 0;
              setErrorState({ streamKey, message: '', denied: false });
              setStreamState('connected');
            },
            onEvent: (event) => {
              if (signal.aborted || finished) return;
              cursorRef.current = Math.max(cursorRef.current, event.cursor || 0);
              onLineRef.current(event);
            },
            onGap: (gap) => {
              if (signal.aborted || finished) return;
              cursorRef.current = Math.max(cursorRef.current, gap.to || 0);
              setGapState((current) => ({
                streamKey,
                count:
                  (current.streamKey === streamKey ? current.count : 0) +
                  Math.max(0, gap.count || 0),
              }));
            },
          },
          signal
        );
      } finally {
        // One effect can own multiple subscriptions. Invalidate even a late callback
        // from the preceding attempt before a new event can reach the shared buffer.
        finished = true;
        if (opened && !signal.aborted) {
          recheck.current = true;
          if (effectiveLevel.current !== 'safe') revoke();
        }
      }
    };
    const run = async () => {
      while (!signal.aborted) {
        setStreamState(retryAttempt === 0 ? 'connecting' : 'reconnecting');
        // Pausing keeps the cursor, but a full subscription can lose permission
        // while there is no connection to receive the server's close notification.
        if (appliedKey.current && effectiveLevel.current === 'full') recheck.current = true;
        try {
          if (recheck.current) {
            const status = await probeLogs(signal);
            if (signal.aborted) return;
            const next = detailLevel(status);
            if (effectiveLevel.current && !next) {
              // Never silently fall back to an unverified policy after a confirmed one.
              if (appliedKey.current) revoke();
              setStreamState('error');
              return;
            }
            if (appliedKey.current && effectiveLevel.current === 'full' && next !== 'full')
              revoke();
            effectiveLevel.current = next;
            if (status?.live_logs_enabled === false) {
              fallback();
              return;
            }
            recheck.current = false;
          }
          await subscribe();
          if (signal.aborted) return;
          retryAttempt += 1;
        } catch (error: unknown) {
          if (signal.aborted) return;
          const status = logErrorStatus(error);
          const message = !recheck.current && error instanceof Error ? error.message : '';
          const denied = status === 401 || status === 403;
          setErrorState({ streamKey, message, denied });
          if (
            denied ||
            (recheck.current && effectiveLevel.current === 'full' && appliedKey.current)
          )
            revoke();
          if (!recheck.current && (status === 404 || status === 405 || status === 503)) {
            fallback();
            return;
          }
          if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
            setStreamState('error');
            return;
          }
          retryAttempt += 1;
        }
        setStreamState('reconnecting');
        await waitForRetry(Math.min(1000 * 2 ** Math.min(retryAttempt, 3), 10000), signal);
      }
    };
    void run();
    return () => controller.abort();
  }, [
    active,
    connected,
    enabled,
    paused,
    requestQuery,
    retryGeneration,
    revoke,
    scopeKey,
    streamKey,
  ]);

  const retry = useCallback(() => {
    fallbackScope.current = null;
    setErrorState({ streamKey, message: '', denied: false });
    setRetryGeneration((current) => current + 1);
  }, [streamKey]);

  const clearDisplay = useCallback(() => {
    // Keep the cursor so reconnecting does not replay the cleared events.
    onResetRef.current?.();
    setGapState({ streamKey, count: 0 });
  }, [streamKey]);

  // A previous subscription can still report connected before the new effect starts.
  const streamState =
    connection.state === 'connected' && connection.key !== streamKey
      ? 'connecting'
      : connection.state;
  const state: LiveLogConnectionState =
    !enabled || !connected ? 'idle' : paused ? 'paused' : streamState;
  const gapCount = gapState.streamKey === streamKey ? gapState.count : 0;
  const lastError = errorState.streamKey === streamKey ? errorState.message : '';

  return {
    state,
    usingFallback: enabled && connected && fileScope === scopeKey,
    gapCount,
    lastError,
    denied: errorState.streamKey === streamKey && errorState.denied,
    retry,
    clearDisplay,
  };
};
