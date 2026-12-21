import { apiClient, type ApiClientConnectionSnapshot } from './client';
import type { ProxyIPConfig, TimeContext } from '@/domain/proxy/settings';
import type { RegionSnapshot, ProxyRegionCredential, RegionPagination } from '@/types/proxyRegion';
export const proxyIPApi = {
  credentials: (
    connection: ApiClientConnectionSnapshot,
    params: { scope: string; provider?: string; search: string; page: number; page_size: number },
    signal?: AbortSignal
  ) =>
    apiClient.getAtConnection<{
      credentials: ProxyRegionCredential[];
      pagination: RegionPagination;
    }>(connection, '/proxy-ip/credentials', { params, signal }),
  get: (connection: ApiClientConnectionSnapshot, signal?: AbortSignal) =>
    apiClient.getAtConnection<{
      config: ProxyIPConfig;
      proxy_region?: import('@/domain/proxy/settings').ProxyRegion;
      legacy: boolean;
      capabilities: Record<string, boolean>;
    }>(connection, '/proxy-ip', { signal }),
  save: (
    connection: ApiClientConnectionSnapshot,
    config: Partial<ProxyIPConfig>,
    signal?: AbortSignal
  ) => apiClient.patchAtConnection(connection, '/proxy-ip', config, { signal }),
  status: (connection: ApiClientConnectionSnapshot, offset = 0, signal?: AbortSignal) =>
    apiClient.getAtConnection<{
      entries: RegionSnapshot[];
      route_count: number;
      ip_count: number;
      counts?: Record<string, number>;
    }>(connection, '/proxy-ip/status', { signal, params: { offset, limit: 50 } }),
  preview: (
    connection: ApiClientConnectionSnapshot,
    index: string,
    refresh = false,
    signal?: AbortSignal
  ) =>
    apiClient.postAtConnection<RegionSnapshot>(
      connection,
      `/proxy-ip/${refresh ? 'refresh' : 'preview'}`,
      { auth_index: index },
      { signal }
    ),
  timeContext: (connection: ApiClientConnectionSnapshot, signal?: AbortSignal) =>
    apiClient.getAtConnection<{ config: TimeContext; capabilities: Record<string, boolean> }>(
      connection,
      '/codex/time-context',
      { signal }
    ),
};
