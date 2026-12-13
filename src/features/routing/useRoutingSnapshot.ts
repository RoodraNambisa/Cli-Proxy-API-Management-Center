import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { routingError, type BoardApi } from './api';
import type { Draft, PageFilter, Preview, Query } from './types';

type Request = { scope: object; filter: PageFilter | null };
type Result = { request: Request; view?: Preview; error?: ReturnType<typeof routingError> };

// Page, search and reason filtering read one short-lived snapshot. A change to
// routing conditions, a draft edit or an explicit refresh starts a fresh view.
export function useRoutingSnapshot(
  api: BoardApi,
  query: Query,
  draft: Draft,
  filter: PageFilter | null,
  paused = false
) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const scope = useMemo(() => ({ query, draft, version }), [query, draft, version]);
  const [result, setResult] = useState<Result>();
  const current = useRef<{ scope: object; view: Preview } | null>(null);
  const request = useMemo(() => ({ scope, filter }), [scope, filter]);
  useEffect(() => {
    if (paused) return;
    const last = current.current;
    const controller = new AbortController();
    const signal = controller.signal;
    const work = async () => {
      if (last?.scope === scope) {
        if (!filter) return last.view;
        if (last.view.snapshot) {
          try {
            const page = await api.page(last.view.snapshot, filter, signal);
            return { ...last.view, page };
          } catch (cause) {
            if (signal.aborted || routingError(cause) !== 'expired') throw cause;
          }
        }
      }
      return api.overview(scope.query, scope.draft, filter, signal);
    };
    void work().then(
      (view) => {
        if (signal.aborted) return;
        current.current = { scope, view };
        setResult({ request, view });
      },
      (cause) => {
        if (!signal.aborted) setResult({ request, error: routingError(cause), view: last?.view });
      }
    );
    return () => controller.abort();
  }, [api, scope, filter, request, paused]);
  const pending = !paused && request !== result?.request;
  const view = result?.view;
  const error = pending ? undefined : result?.error;
  return {
    view,
    pending,
    refresh,
    error,
    page: pending || paused || error || !filter ? undefined : view?.page,
    stale: !!view && (error !== undefined || result?.request.scope !== scope),
  };
}
