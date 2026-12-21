import { useEffect, useState } from 'react';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore } from '@/stores';
import { quotaSnapshots, trafficBatch, type QuotaSnapshots, type TrafficBatch } from './quotaSnapshots';
import { readTrafficVisibility } from '@/domain/traffic/visibility';
import type { TrafficOverview, TrafficSnapshot } from '@/domain/traffic/types';

// A single timer per visible page; requests never overlap and are cancelled on navigation.
export function useTraffic<T>(
  path: string,
  body?: TrafficBatch,
  enabled = true,
  once = false,
  revision?: unknown
) {
  const connectionKey = useAuthStore(
    (s) => `${s.apiBase}:${s.managementAccessPath}:${s.connectionGeneration ?? 0}`
  );
  const bodyKey = body ? JSON.stringify(body.ids) : '';
  const versionKey = body?.quota_versions ? JSON.stringify(body.quota_versions) : '';
  const quotaKey = `${connectionKey}:${path}:${versionKey}`;
  const key = `${quotaKey}:${bodyKey}`;
  const [state, setState] = useState<{
    key: string;
    data?: T;
    quota?: { key: string; items: QuotaSnapshots };
    stale: boolean;
    unsupported: boolean;
  }>({ key, stale: false, unsupported: false });
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let unsupported = false;
    let finished = false;
    const connection = apiClient.captureConnection();
    const ids: string[] | undefined = bodyKey ? JSON.parse(bodyKey) : undefined;
    const listed: Record<string, string> | undefined =
      !once && versionKey ? JSON.parse(versionKey) : undefined;
    let previous: QuotaSnapshots = new Map();
    const poll = async () => {
      if (stopped || document.hidden || unsupported || (once && finished)) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        let data: T;
        if (ids) {
          const items: TrafficSnapshot[] = [];
          for (let offset = 0; offset < ids.length; offset += 200) {
            if (stopped || request.signal.aborted) return;
            const payload = trafficBatch(ids.slice(offset, offset + 200), listed, previous);
            const response = await apiClient.postAtConnection<{ items: TrafficSnapshot[] }>(
              connection,
              path,
              payload,
              { signal: request.signal }
            );
            if (!Array.isArray(response?.items))
              throw Object.assign(new Error('Unsupported traffic snapshot'), { status: 501 });
            items.push(...response.items);
          }
          if (stopped || request.signal.aborted) return;
          if (listed) previous = quotaSnapshots(items, listed, previous);
          data = { items } as T;
        } else
          data = await apiClient.getAtConnection<T>(connection, path, { signal: request.signal });
        if (path.startsWith('/usage/traffic')) {
          const overview = data as unknown as TrafficOverview;
          if (
            !overview ||
            !Array.isArray(overview.items) ||
            !Number.isFinite(overview.active) ||
            !Number.isFinite(overview.rpm) ||
            typeof overview.as_of !== 'string' ||
            typeof overview.started_at !== 'string'
          )
            throw Object.assign(new Error('Unsupported traffic overview'), { status: 501 });
        }
        if (!stopped && !request.signal.aborted) {
          const quota = listed ? { key: quotaKey, items: previous } : undefined;
          setState((last) => ({
            key, data, stale: false, unsupported: false,
            // A one-off concurrency fallback must not rewind the displayed quota.
            quota: quota ?? (last.quota?.key === quotaKey ? last.quota : undefined),
          }));
        }
      } catch (error) {
        if (stopped || request.signal.aborted) return;
        unsupported = [404, 405, 501].includes(Number((error as { status?: number })?.status));
        setState((previous) => ({
          key,
          data: previous.key === key ? previous.data : undefined,
          quota: previous.quota?.key === quotaKey ? previous.quota : undefined,
          stale: true,
          unsupported,
        }));
      } finally {
        if (!request.signal.aborted) finished = true;
        if (!once && !stopped && !document.hidden && !unsupported && !request.signal.aborted)
          timer = setTimeout(poll, 3000);
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      controller?.abort();
      if (!document.hidden) void poll();
    };
    void poll();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [key, path, bodyKey, quotaKey, versionKey, enabled, once, revision]);
  const quotas = state.quota?.key === quotaKey ? state.quota.items : undefined;
  const current = state.key === key ? state : { key, data: undefined, stale: false, unsupported: false };
  return { ...current, quotas };
}
export function useTrafficBatch(
  kind: 'auth-files' | 'api-keys',
  ids: string[],
  enabled = true,
  options?: { ids: string[]; revision?: unknown; quotaVersions?: Record<string, string> }
) {
  const visible = useConfigStore(state =>
    state.config !== null && readTrafficVisibility(state.config.raw?.['management-ui'])[
      kind === 'auth-files' ? 'credentialTraffic' : 'apiKeyTraffic'
    ]
  );
  const preferencesFailed = useConfigStore(state => state.config?.managementUIReadFailed === true);
  const requestedIds = visible && !preferencesFailed ? ids : (options?.ids ?? []);
  const once = !visible || preferencesFailed;
  const result = useTraffic<{ items: TrafficSnapshot[] }>(
    `/${kind}/traffic`,
    { ids: requestedIds, quota_versions: kind === 'auth-files' ? options?.quotaVersions : undefined },
    enabled && requestedIds.length > 0,
    once,
    once ? options?.revision : undefined
  );
  return {
    ...result,
    stale: result.stale || preferencesFailed,
    visible,
    items: Object.fromEntries((result.data?.items ?? []).map((item) => [item.id, item])),
  };
}
export function useAdmissionOptions() {
  return useTraffic<{ features: { admission: boolean; management_ui?: boolean } }>(
    '/admission/options', undefined, true, true
  ).data?.features;
}
export function useAdmissionSupport() {
  return useAdmissionOptions()?.admission === true;
}
export function useTrafficOverview(query: string, enabled = true) {
  return useTraffic<TrafficOverview>(`/usage/traffic?${query}`, undefined, enabled);
}
