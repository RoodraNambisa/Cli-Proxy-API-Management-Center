import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { credentialHints } from '@/domain/credentials/labels';
import { routingError, type BoardApi } from '@/services/api/routing';
import { credentialSuffix } from './labels';
import type { Draft, PageFilter, Preview, Query } from '@/domain/routing/types';

type Request = { scope: object; filter: PageFilter | null };
type Snapshot = { view: Preview; identity: object };
type Result = {
  request: Request;
  snapshot?: Snapshot;
  expanded: ReadonlyMap<string, string>;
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
  // Track only visited public credential indexes for this connection. Do not
  // retain whole pages, revisions or names when checking suffix collisions.
  const suffixes = useRef(new Map<string, string[]>());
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
        const collisions = new Map<string, string[]>();
        for (const row of snapshot.view.page?.items ?? []) {
          const suffix = credentialSuffix(row);
          if (!suffix) continue;
          const group = suffixes.current.get(suffix) ?? [];
          if (group.includes(row.auth_index)) continue;
          group.push(row.auth_index);
          suffixes.current.set(suffix, group);
          if (group.length > 1) collisions.set(suffix, group);
        }
        const hints = new Map<string, string>();
        for (const [label, group] of collisions) {
          const labels = credentialHints(group.map((id) => ({ id, label })));
          group.forEach((id, i) => hints.set(id, labels[i]));
        }
        setResult((prev) => ({
          request,
          snapshot,
          expanded: hints.size
            ? new Map([...(prev?.expanded ?? []), ...hints])
            : (prev?.expanded ?? new Map()),
        }));
      },
      (cause) => {
        if (!signal.aborted)
          setResult((prev) => ({
            request,
            error: routingError(cause),
            snapshot: last?.snapshot,
            expanded: prev?.expanded ?? new Map(),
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
