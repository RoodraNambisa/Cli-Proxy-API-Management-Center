import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { streamLiveLogs, type LiveLogEvent, type LiveLogQuery } from '@/services/api/liveLogs';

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
  query: LiveLogQuery;
  onLine: (line: LiveLogEvent) => void;
  onReset?: () => void;
};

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
  const [streamState, setStreamState] = useState<LiveLogConnectionState>('idle');
  // A reconnect is only a probe. Keep the file source until a live stream actually opens.
  const [fileScope, setFileScope] = useState<string | null>(null);
  if (fileScope !== null && (!enabled || !connected || fileScope !== scopeKey)) {
    setFileScope(null);
  }
  const [gapState, setGapState] = useState({ streamKey: scopeKey, count: 0 });
  const [errorState, setErrorState] = useState({ streamKey: scopeKey, message: '' });
  const [retryGeneration, setRetryGeneration] = useState(0);
  const cursorRef = useRef(0);
  const appliedKey = useRef('');
  const fallbackScope = useRef<string | null>(null);
  const onLineRef = useRef(onLine);
  const onResetRef = useRef(onReset);

  const queryKey = useMemo(() => JSON.stringify(query), [query]);
  const requestQuery = useMemo(() => JSON.parse(queryKey) as LiveLogQuery, [queryKey]);
  const streamKey = `${scopeKey}\u0000${queryKey}`;

  useEffect(() => {
    onLineRef.current = onLine;
  }, [onLine]);

  useEffect(() => {
    onResetRef.current = onReset;
  }, [onReset]);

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
    // A failed retry on a legacy server must leave its file buffer intact.
    const resetOnOpen = () => {
      if (appliedKey.current === streamKey) return;
      appliedKey.current = streamKey;
      cursorRef.current = 0;
      onResetRef.current?.();
    };

    const controller = new AbortController();
    let retryAttempt = 0;
    const run = async () => {
      while (!controller.signal.aborted) {
        setStreamState(retryAttempt === 0 ? 'connecting' : 'reconnecting');
        try {
          await streamLiveLogs(
            { ...requestQuery, cursor: appliedKey.current === streamKey ? cursorRef.current : 0 },
            {
              onOpen: () => {
                if (controller.signal.aborted) return;
                resetOnOpen();
                setFileScope(null);
                retryAttempt = 0;
                setErrorState({ streamKey, message: '' });
                setStreamState('connected');
              },
              onEvent: (event: LiveLogEvent) => {
                if (controller.signal.aborted) return;
                cursorRef.current = Math.max(cursorRef.current, event.cursor || 0);
                onLineRef.current(event);
              },
              onGap: (gap) => {
                if (controller.signal.aborted) return;
                cursorRef.current = Math.max(cursorRef.current, gap.to || 0);
                setGapState((current) => ({
                  streamKey,
                  count:
                    (current.streamKey === streamKey ? current.count : 0) +
                    Math.max(0, gap.count || 0),
                }));
              },
            },
            controller.signal
          );
          if (controller.signal.aborted) return;
          retryAttempt += 1;
        } catch (error: unknown) {
          if (controller.signal.aborted) return;
          const status =
            typeof error === 'object' && error !== null && 'status' in error
              ? Number((error as { status?: unknown }).status)
              : 0;
          const message = error instanceof Error ? error.message : String(error);
          setErrorState({ streamKey, message });
          if (status === 404 || status === 405 || status === 503) {
            fallbackScope.current = scopeKey;
            setFileScope(scopeKey);
            appliedKey.current = '';
            setStreamState('fallback');
            return;
          }
          if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
            setStreamState('error');
            return;
          }
          retryAttempt += 1;
        }
        setStreamState('reconnecting');
        await waitForRetry(
          Math.min(1000 * 2 ** Math.min(retryAttempt, 3), 10000),
          controller.signal
        );
      }
    };
    void run();
    return () => controller.abort();
  }, [active, connected, enabled, paused, requestQuery, retryGeneration, scopeKey, streamKey]);

  const retry = useCallback(() => {
    fallbackScope.current = null;
    setErrorState({ streamKey, message: '' });
    setRetryGeneration((current) => current + 1);
  }, [streamKey]);

  const clearDisplay = useCallback(() => {
    // Keep the cursor so reconnecting does not replay the cleared events.
    onResetRef.current?.();
    setGapState({ streamKey, count: 0 });
  }, [streamKey]);

  const state: LiveLogConnectionState =
    !enabled || !connected ? 'idle' : paused ? 'paused' : streamState;
  const gapCount = gapState.streamKey === streamKey ? gapState.count : 0;
  const lastError = errorState.streamKey === streamKey ? errorState.message : '';

  return {
    state,
    usingFallback: enabled && connected && fileScope === scopeKey,
    gapCount,
    lastError,
    retry,
    clearDisplay,
  };
};
