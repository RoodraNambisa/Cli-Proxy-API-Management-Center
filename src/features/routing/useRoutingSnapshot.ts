import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { routingError, type BoardApi } from './api';
import { credentialSuffix } from './labels';
import type { Draft, PageFilter, Preview, Query } from './types';

type Request = { scope: object; filter: PageFilter | null };
type Snapshot = { view: Preview; identity: object };
type Result = {
  request: Request;
  snapshot?: Snapshot;
  expanded: ReadonlySet<string>;
  error?: ReturnType<typeof routingError>;
};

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
  const current = useRef<{ request: Request; snapshot: Snapshot } | null>(null);
  // Track only visited public channel indexes for this connection. Do not
  // retain whole pages, revisions or names when checking suffix collisions.
  const suffixes = useRef(new Map<string, string>());
  const request = useMemo(() => ({ scope, filter }), [scope, filter]);
  useEffect(() => {
    if (paused) return;
    const last = current.current;
    if (last?.request === request) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const work = async (): Promise<Snapshot> => {
      if (last?.request.scope === scope) {
        const { view, identity } = last.snapshot;
        if (!filter) return last.snapshot;
        if (view.snapshot) {
          try {
            const page = await api.page(view.snapshot, filter, signal);
            return { view: { ...view, page }, identity };
          } catch (cause) {
            if (signal.aborted || routingError(cause) !== 'expired') throw cause;
          }
        }
      }
      // Even two uncached responses with the same timestamp may refer to
      // different credential revisions. Only a snapshot page shares identity.
      return { view: await api.overview(scope.query, scope.draft, filter, signal), identity: {} };
    };
    void work().then(
      (snapshot) => {
        if (signal.aborted) return;
        current.current = { request, snapshot };
        const collisions: string[] = [];
        for (const row of snapshot.view.page?.items ?? []) {
          const suffix = credentialSuffix(row);
          if (!suffix) continue;
          const known = suffixes.current.get(suffix);
          if (!known) suffixes.current.set(suffix, row.auth_index);
          else if (known !== row.auth_index) collisions.push(suffix);
        }
        setResult((prev) => ({
          request,
          snapshot,
          expanded: collisions.length
            ? new Set([...(prev?.expanded ?? []), ...collisions])
            : (prev?.expanded ?? new Set<string>()),
        }));
      },
      (cause) => {
        if (!signal.aborted)
          setResult((prev) => ({
            request,
            error: routingError(cause),
            snapshot: last?.snapshot,
            expanded: prev?.expanded ?? new Set<string>(),
          }));
      }
    );
    return () => controller.abort();
  }, [api, scope, filter, request, paused]);
  const pending = !paused && request !== result?.request;
  const view = result?.snapshot?.view;
  const error = request === result?.request ? result.error : undefined;
  return {
    view,
    pending,
    refresh,
    error,
    identity: result?.snapshot?.identity,
    expandedIndexes: result?.expanded,
    page: request === result?.request && !error && filter ? view?.page : undefined,
    stale: !!view && (error !== undefined || result?.request.scope !== scope),
  };
}
