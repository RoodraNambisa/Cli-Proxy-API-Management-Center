import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { pageSize, statusOf, type CaptureApi } from './api';
import type { Command, Current, Query, RecordPage, Session, Start } from '@/domain/requestCapture/types';
import type { Message } from './messages';

export function issue(status: number): Message {
  switch (status) {
    case 401:
    case 403:
      return 'denied';
    case 404:
    case 410:
      return 'expired';
    case 409:
      return 'changed';
    case 400:
    case 422:
      return 'invalid';
    case 429:
      return 'limited';
    default:
      return 'unavailable';
  }
}

const runningInterval = 1000;
const stoppedInterval = 10000;
const maxRetryDelay = 30000;

function retryable(status: number, error: unknown) {
  if (status === 0) {
    const failure = error as { name?: string; code?: string } | null;
    return failure?.name !== 'AbortError' && failure?.code !== 'ERR_CANCELED';
  }
  return [408, 429, 500, 502, 503, 504].includes(status);
}

export function useCapture(
  api: CaptureApi,
  query: Query,
  setQuery: (next: Query) => void,
  clearDraft: () => void
) {
  const [current, setCurrent] = useState<Current>();
  const [page, setPage] = useState<RecordPage>();
  const [busy, setBusy] = useState<Command | 'start'>();
  const [problem, setProblem] = useState<Message>();
  const [revision, setRevision] = useState(0);
  const poll = useRef<AbortController | null>(null);
  const action = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    setProblem(undefined);
    setRevision((n) => n + 1);
  }, []);

  const invalidate = useCallback(
    (status: number) => {
      poll.current?.abort();
      // An expired record does not invalidate the other records in the same session.
      if (status === 403 || status === 401 || status === 409) api.forget();
      setCurrent(undefined);
      setPage(undefined);
      setProblem(issue(status));
      if (status === 404 || status === 410) setRevision((n) => n + 1);
    },
    [api]
  );

  useLayoutEffect(
    () =>
      api.onExpire(() => {
        action.current?.abort();
        action.current = null;
        setBusy(undefined);
        invalidate(410);
      }),
    [api, invalidate]
  );

  const changeQuery = (next: Query) => {
    setPage(undefined);
    setQuery(next);
    setProblem(undefined);
  };

  const applyStatus = useCallback(
    (data: Current, starting: boolean) => {
      setCurrent(data);
      if (!starting || !data.session?.owned) return false;
      // A lost POST can be confirmed by /current, even after returning to the tab.
      // Drop the historical query before issuing the first summary request.
      setQuery({ offset: 0, requestId: '', failed: false });
      clearDraft();
      setProblem(undefined);
      return true;
    },
    [setQuery, clearDraft]
  );

  useLayoutEffect(() => () => action.current?.abort(), []);

  useLayoutEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    poll.current = controller;
    let timer: number | undefined;
    let retryDelay = 0;
    // Query changes, commands and explicit refreshes start a new effect.
    let stoppedPage: Pick<Session, 'id' | 'version'> | undefined;
    // Serialize status and summary reads. A slow server must never accumulate polls.
    const read = async () => {
      let listing = false;
      try {
        const starting = api.pendingStart();
        const data = await api.current(signal);
        if (signal.aborted) return;
        if (applyStatus(data, starting)) return;
        const session = data.session;
        if (!data.allowed || !session?.owned) {
          stoppedPage = undefined;
          setPage(undefined);
        } else if (
          session.running ||
          stoppedPage?.id !== session.id ||
          stoppedPage.version !== session.version
        ) {
          listing = true;
          const result = await api.list(session.id, query, signal);
          if (signal.aborted) return;
          // An automatic page correction does not revoke a still-retained selection.
          setPage(result);
          if (!result.items.length && query.offset > 0 && query.offset >= result.total) {
            if (retryDelay) setProblem(undefined);
            setQuery({
              ...query,
              offset: Math.max(0, Math.floor((result.total - 1) / pageSize) * pageSize),
            });
            return;
          }
          stoppedPage = session.running ? undefined : { id: session.id, version: session.version };
        }
        if (retryDelay) {
          setProblem(undefined);
          retryDelay = 0;
        }
        if (data.allowed && session) {
          timer = window.setTimeout(read, session.running ? runningInterval : stoppedInterval);
        }
      } catch (error) {
        if (signal.aborted) return;
        const status = statusOf(error);
        const retry = retryable(status, error);
        // A transient poll failure must not cancel an independent export.
        // Never retain a page after a permanent error or a lost lease.
        if (!retry || !api.settings()) {
          stoppedPage = undefined;
          setPage(undefined);
        }
        if (!listing && (status === 404 || status === 405 || status === 501)) {
          api.forget();
          setCurrent(undefined);
          setProblem('unsupported');
        } else if ([401, 403, 409, 410, 404].includes(status)) {
          if (!listing || status !== 410) api.forget();
          setCurrent(undefined);
          setProblem(issue(status));
        } else {
          // Keep the stop control accessible after a transient read failure.
          setProblem(issue(status));
          if (retry) {
            retryDelay = Math.min(maxRetryDelay, (retryDelay || runningInterval) * 2);
            timer = window.setTimeout(read, retryDelay);
          }
        }
      }
    };
    void read();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [api, query, busy, revision, setQuery, applyStatus]);

  const execute = async (command: Start | Command) => {
    if (action.current || !current?.allowed) return;
    const session = current.session;
    if (typeof command === 'string' && !session) return;
    const controller = new AbortController();
    action.current = controller;
    const { signal } = controller;
    poll.current?.abort();
    setBusy(typeof command === 'string' ? command : 'start');
    setProblem(undefined);
    if (command !== 'stop') setPage(undefined);
    try {
      if (typeof command !== 'string') {
        const data = await api.start(command, signal);
        if (signal.aborted) return;
        applyStatus(data, true);
      } else if (session) {
        const data = await api.change(session, command, signal);
        if (signal.aborted) return;
        if (command === 'stop') {
          setCurrent(data ?? { ...current, session: { ...session, running: false } });
        } else {
          if (command === 'destroy') setCurrent({ ...current, session: null });
          setQuery({ ...query, offset: 0 });
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      const status = statusOf(error);
      if ([401, 403, 404, 410, 409].includes(status)) invalidate(status);
      else setProblem(issue(status));
    } finally {
      if (!signal.aborted) {
        action.current = null;
        setBusy(undefined);
        // Even an interrupted POST may have reached the server.
        setRevision((n) => n + 1);
      }
    }
  };
  return { current, page, busy, changeQuery, execute, refresh, problem, invalidate };
}
