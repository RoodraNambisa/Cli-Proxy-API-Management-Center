import {
  RoutingFilterError,
  RoutingProtocolError,
  validateComparison,
  validatePage,
  validatePreview,
} from './contract';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import type { Binding, Change, CredentialPage, Draft, PageFilter, Preview, Query } from './types';

export function routingError(cause: unknown) {
  const e = cause as {
    status?: number;
    code?: string;
    data?: { code?: string };
    response?: { status?: number; data?: { code?: string } };
  };
  const code = e?.data?.code ?? e?.response?.data?.code ?? e?.code;
  const status = e?.status ?? e?.response?.status;
  if (cause instanceof RoutingProtocolError) return 'protocol';
  if (cause instanceof RoutingFilterError) return 'query';
  if (code === 'routing_invalid_query') return 'query';
  if (code === 'routing_read_only') return 'readonly';
  if (code === 'routing_unsupported_change' || code === 'routing_invalid_changes' || status === 422)
    return 'invalid';
  if (code === 'startup_in_progress' || code === 'service_initializing') return 'starting';
  if (code === 'routing_snapshot_expired') return 'expired';
  if (code === 'routing_binding_changed') return 'binding';
  if (code === 'routing_unknown_key') return 'key';
  if (code === 'server_id_mismatch' || code === 'server_identity_changed') return 'instance';
  if (code === 'routing_changed' || status === 409 || status === 412) return 'conflict';
  if (status === 404 || status === 405) return 'upgrade';
  if (status === 401 || status === 403) return 'access';
  return 'network';
}
const viewPath = '/routing/diagnostics';

export function createBoardApi(connection: ApiClientConnectionSnapshot) {
  return {
    connection,
    async overview(query: Query, draft: Draft, filter: PageFilter | null, signal: AbortSignal) {
      const changes = Array.from(draft.values(), (v) => v.change);
      const data = await apiClient.postAtConnection<Preview>(
        connection,
        viewPath,
        { ...query, ...filter, ...(changes.length ? { draft: changes } : {}) },
        { signal }
      );
      return validatePreview(data, filter);
    },
    async compare(query: Query, draft: Draft, signal: AbortSignal) {
      if (!draft.size) throw new RoutingFilterError();
      const data = await apiClient.postAtConnection<Preview & { before: Preview }>(
        connection,
        viewPath,
        { ...query, compare: true, draft: Array.from(draft.values(), (entry) => entry.change) },
        { signal }
      );
      return validateComparison(data, query);
    },
    async page(snapshot: string, filter: PageFilter, signal: AbortSignal) {
      const data = await apiClient.postAtConnection<{ page: CredentialPage; snapshot?: string }>(
        connection,
        viewPath,
        { snapshot, ...filter },
        { signal }
      );
      if (data?.snapshot !== undefined && snapshot !== data.snapshot)
        throw new RoutingProtocolError();
      return validatePage(data?.page, filter);
    },
    bindings(index: string, page: number, signal: AbortSignal) {
      return apiClient.getAtConnection<{
        items: Binding[];
        total: number;
        page: number;
        page_size: number;
      }>(connection, '/routing/session-bindings', {
        params: { auth_index: index || undefined, page, page_size: 12 },
        signal,
      });
    },
    async save(draft: Draft, tag?: string, current = () => true) {
      const failures: Record<string, string> = Object.create(null);
      let restartRequired = false;
      const saved: string[] = [];
      let error: ReturnType<typeof routingError> | 'partial' | undefined;
      for (const kind of ['api', 'file'] as const) {
        const changes: Change[] = Array.from(draft.values())
          .filter((p) => p.before.kind === kind)
          .map((p) => p.change);
        if (!changes.length) continue;
        if (!current()) return { saved, error: 'instance' as const, failures, restartRequired };
        try {
          const result = await apiClient.patchAtConnection<{
            config_etag?: string;
            restart_required?: boolean;
            status?: string;
            items?: { auth_index: string; status: number; code?: string }[];
          }>(
            connection,
            '/routing/credentials',
            { kind, changes },
            { timeout: 90000, ...(tag ? { headers: { 'If-Match': tag } } : {}) }
          );
          if (kind === 'api') {
            if (result?.status !== 'ok') throw new Error('routing_save');
            saved.push(...changes.map((c) => c.auth_index));
            restartRequired = result.restart_required === true;
            if (tag && (!result.config_etag || !/^"[0-9A-Za-z._:-]+"$/.test(result.config_etag))) {
              if (draft.size > saved.length) error = 'conflict';
              break;
            }
            tag = result.config_etag;
          } else {
            const written = new Set(
              (result?.items ?? []).filter((r) => r.status === 200).map((r) => r.auth_index)
            );
            saved.push(
              ...changes.filter((c) => written.has(c.auth_index)).map((c) => c.auth_index)
            );
            for (const item of result?.items ?? [])
              if (item.status !== 200) {
                failures[item.auth_index] =
                  item.code === 'routing_changed'
                    ? 'conflict'
                    : item.status === 403
                      ? 'access'
                      : 'partial';
              }
            if (changes.some((c) => !written.has(c.auth_index)))
              error = result.items?.some((r) => r.code === 'routing_changed')
                ? 'conflict'
                : 'partial';
          }
        } catch (cause) {
          error = routingError(cause);
          break;
        }
      }
      return { saved, error, failures, restartRequired };
    },
  };
}
export type BoardApi = ReturnType<typeof createBoardApi>;
