/**
 * 使用统计相关 API
 */

import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { normalizeClientIp } from '@/utils/usage/clientIp';
import { computeKeyStats, KeyStats, normalizeAuthIndex } from '@/utils/usage';
import type {
  UsageAuthModelsResponse,
  UsageAuthsQuery,
  UsageAuthsResponse,
  UsageAuthSummary,
  UsageBillingUpdate,
  UsageCallerFacetsResponse,
  UsageCostsQuery,
  UsageCostsResponse,
  UsageDetailsQuery,
  UsageDetailsResponse,
  UsageEnvelope,
  UsageMeta,
  UsageHealthQuery,
  UsageHealthResponse,
  UsageFacetsQuery,
  UsageFacetsResponse,
  UsageFailureSummaryQuery,
  UsageFailureSummaryResponse,
  UsageModelPrices,
  UsagePricesResponse,
  UsageRangeQuery,
  UsageSummaryQuery,
  UsageRatesQuery,
  UsageRatesResponse,
  UsageSeriesQuery,
  UsageSeriesResponse,
  UsageTokensQuery,
  UsageTokensResponse,
} from '@/types';

const USAGE_TIMEOUT_MS = 60 * 1000;
const USAGE_DETAILS_DEFAULT_LIMIT = 200;
const USAGE_DETAILS_MAX_LIMIT = 1000;

export interface UsageExportPayload {
  version?: number;
  exported_at?: string;
  usage?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface UsageImportResponse {
  added?: number;
  skipped?: number;
  total_requests?: number;
  failed_requests?: number;
  [key: string]: unknown;
}

export interface UsageClearResponse {
  cleared?: boolean;
  version?: number;
  total_requests_before?: number;
  success_count_before?: number;
  failure_count_before?: number;
  total_tokens_before?: number;
  total_requests_after?: number;
  success_count_after?: number;
  failure_count_after?: number;
  total_tokens_after?: number;
  failed_requests_before?: number;
  failed_requests_after?: number;
  [key: string]: unknown;
}

const isCallerReference = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);

const headerByteLimits = {
  source: 2048,
  'request ID': 128,
  'client IP': 45,
  search: 256,
  session: 256,
};

function encodeUsageHeader(value: string, field: keyof typeof headerByteLimits) {
  const bytes = new TextEncoder().encode(value);
  const limit = headerByteLimits[field];
  if (bytes.length > limit) throw new RangeError('Invalid usage ' + field + ' length');
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Neither raw nor encoded values belong in access-log URLs.
function usageHeaders({
  search,
  session,
  source,
  requestId,
  clientIp,
}: {
  search?: string;
  session?: string;
  source?: string;
  requestId?: string;
  clientIp?: string;
}) {
  const headers: Record<string, string> = {};
  if (clientIp !== undefined)
    headers['X-CPA-Usage-Client-IP'] = encodeUsageHeader(clientIp, 'client IP');
  if (requestId !== undefined) {
    if (!requestId || /[\s\p{Cc}\p{Cs}]/u.test(requestId))
      throw new RangeError('Invalid request ID');
    headers['X-CPA-Usage-Request-ID'] = encodeUsageHeader(requestId, 'request ID');
  }
  if (search !== undefined) {
    const term = search.trim();
    if (!term || /[\p{Cc}\p{Cs}]/u.test(search)) {
      throw new RangeError('Invalid usage search');
    }
    headers['X-CPA-Usage-Search'] = encodeUsageHeader(term, 'search');
  }
  if (session) headers['X-CPA-Usage-Session'] = encodeUsageHeader(session, 'session');
  if (source !== undefined) {
    if (!source || source.trim() !== source || /[\p{Cc}\p{Cs}]/u.test(source)) {
      throw new RangeError('Invalid usage source');
    }
    headers['X-CPA-Usage-Source'] = encodeUsageHeader(source, 'source');
  }
  return Object.keys(headers).length ? { headers } : {};
}

function detailRequest(query: UsageDetailsQuery = {}) {
  const {
    session_id,
    search,
    source_header,
    private_request_id,
    private_client_ip,
    execution_filter,
    ...fields
  } = query;
  if (private_request_id && !fields.request_id) throw new RangeError('Missing request ID');
  const requestId = private_request_id ? fields.request_id : undefined;
  if (private_request_id) delete fields.request_id;
  if (source_header !== undefined && fields.source !== undefined) {
    throw new RangeError('Conflicting usage source filters');
  }
  if (fields.caller_id !== undefined && !isCallerReference(fields.caller_id)) {
    throw new RangeError('Invalid usage caller reference');
  }
  if (fields.client_ip !== undefined && normalizeClientIp(fields.client_ip) !== fields.client_ip) {
    throw new RangeError('Invalid usage client IP');
  }
  if (private_client_ip && !fields.client_ip) throw new RangeError('Missing client IP');
  const clientIp = private_client_ip ? fields.client_ip : undefined;
  if (private_client_ip) delete fields.client_ip;
  const params = normalizeDetailsQuery(fields);
  if (execution_filter && execution_filter !== 'all') params.execution_filter = execution_filter;
  return {
    params,
    ...usageHeaders({ search, session: session_id, source: source_header, requestId, clientIp }),
  };
}

// A proxy can echo the request or its headers in an error body. Keep only the
// status and the one protocol message needed to restart an expired snapshot.
export function usageFilterError(error: unknown, message = 'Usage request failed') {
  if (error instanceof Error && error.name === 'AbortError') {
    return new DOMException('Aborted', 'AbortError');
  }
  const status =
    error instanceof RangeError
      ? 400
      : error && typeof error === 'object' && 'status' in error
        ? Number(error.status)
        : undefined;
  const expired =
    status === 409 && error instanceof Error && error.message === 'usage_detail_snapshot_expired';
  return Object.assign(new Error(expired ? error.message : message), { status });
}

function rejectUsageFilterError(error: unknown): never {
  throw usageFilterError(error);
}

const normalizeDetailsQuery = (query: UsageDetailsQuery = {}) => {
  const limitRaw = Number(query.limit ?? USAGE_DETAILS_DEFAULT_LIMIT);
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.floor(limitRaw), USAGE_DETAILS_MAX_LIMIT)
      : USAGE_DETAILS_DEFAULT_LIMIT;
  const offsetRaw = Number(query.offset ?? 0);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;

  return {
    ...query,
    image_aggregation_role: query.image_aggregation_role ?? 'delivery',
    offset,
    limit,
    sort_by: query.sort_by || 'created_at',
    sort_order: query.sort_order || 'desc',
  };
};

const normalizeRangeQuery = <T extends UsageRangeQuery>(query: T = {} as T): T => {
  const params = { ...query };
  if (!params.from) delete params.from;
  if (!params.to) delete params.to;
  return params;
};

const normalizeAuthsQuery = (query: UsageAuthsQuery = {}) => {
  const params = normalizeRangeQuery(query);
  const authIndex = params.auth_index;
  if (Array.isArray(authIndex)) {
    params.auth_index = authIndex
      .map((item) => String(item).trim())
      .filter(Boolean)
      .join(',');
  }
  if (params.auth_index === '') {
    delete params.auth_index;
  }
  const provider = normalizeCsvValue(params.provider);
  const status = normalizeCsvValue(params.status);
  if (provider) params.provider = provider;
  else delete params.provider;
  if (status) params.status = status;
  else delete params.status;
  if (params.q?.trim()) params.q = params.q.trim();
  else delete params.q;
  return params;
};

const normalizeSeriesQuery = (query: UsageSeriesQuery = {}) => ({
  ...normalizeRangeQuery(query),
  bucket: query.bucket || 'hour',
  group_by: query.group_by || 'model',
});

type UsageRequestOptions = {
  signal?: AbortSignal;
  privateSearch?: boolean;
};

function getUsageFacets(
  query: UsageFacetsQuery & { kind: 'caller' },
  options?: UsageRequestOptions
): Promise<UsageCallerFacetsResponse>;
function getUsageFacets(
  query?: UsageFacetsQuery,
  options?: UsageRequestOptions
): Promise<UsageFacetsResponse>;
async function getUsageFacets(query: UsageFacetsQuery = {}, options: UsageRequestOptions = {}) {
  const { q, kind, from, to, limit = 100 } = query;
  const config = { timeout: USAGE_TIMEOUT_MS, signal: options.signal };
  if (query.kind !== 'caller') {
    const params = normalizeRangeQuery(query);
    if (options.privateSearch && q?.trim()) {
      delete params.q;
      return apiClient
        .get<UsageFacetsResponse>('/usage/facets', {
          ...config,
          params,
          ...usageHeaders({ search: q }),
        })
        .catch(rejectUsageFilterError);
    }
    if (q?.trim()) params.q = q.trim();
    else delete params.q;
    return apiClient.get<UsageFacetsResponse>('/usage/facets', { ...config, params });
  }
  const response = await apiClient
    .get<UsageCallerFacetsResponse>('/usage/facets', {
      ...config,
      params: normalizeRangeQuery({ kind, from, to, limit }),
      ...usageHeaders({ search: q || undefined }),
    })
    .catch(rejectUsageFilterError);
  // Older servers may return source values instead of masked caller options.
  if (
    response?.kind !== 'caller' ||
    !Array.isArray(response.items) ||
    !response.items.every(
      (item) => isCallerReference(item?.value) && typeof item.label === 'string'
    )
  ) {
    throw new Error('Invalid usage caller facets');
  }
  return response;
}

type UsageActionRequest = {
  connection: ApiClientConnectionSnapshot;
  signal: AbortSignal;
};

const actionConnection = ({ connection }: UsageActionRequest) => ({
  ...connection,
  timeout: USAGE_TIMEOUT_MS,
});

const normalizeCsvValue = (value: string | string[] | undefined): string | undefined => {
  if (Array.isArray(value)) {
    const normalized = value
      .map((item) => item.trim())
      .filter(Boolean)
      .join(',');
    return normalized || undefined;
  }
  const normalized = value?.trim();
  return normalized || undefined;
};

export const usageApi = {
  /**
   * 获取使用统计原始数据。新页面默认不调用，仅用于旧后端兼容。
   */
  getUsage: () => apiClient.get<Record<string, unknown>>('/usage', { timeout: USAGE_TIMEOUT_MS }),

  /**
   * 获取轻量元信息，用 version 判断 summary/auths 是否需要刷新
   */
  getUsageMeta: (options: UsageRequestOptions = {}) =>
    apiClient.get<UsageEnvelope<UsageMeta>>('/usage/meta', {
      timeout: USAGE_TIMEOUT_MS,
      signal: options.signal,
    }),

  /**
   * 获取不包含 details 的全局/API/model 汇总
   */
  getUsageSummary: (query?: UsageSummaryQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageEnvelope<Record<string, unknown>>>('/usage/summary', {
      timeout: USAGE_TIMEOUT_MS,
      params: normalizeRangeQuery(query),
      signal: options.signal,
    }),

  getUsageFailureSummary: (query?: UsageFailureSummaryQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageFailureSummaryResponse>('/usage/failures/summary', {
      timeout: USAGE_TIMEOUT_MS,
      params: normalizeRangeQuery(query),
      signal: options.signal,
    }),

  /**
   * 按需分页获取请求明细
   */
  getUsageDetails: (query: UsageDetailsQuery = {}, options: UsageRequestOptions = {}) => {
    const request = apiClient.get<UsageDetailsResponse>('/usage/details', {
      timeout: USAGE_TIMEOUT_MS,
      ...detailRequest(query),
      signal: options.signal,
    });
    return query.search !== undefined ||
      query.client_ip !== undefined ||
      query.caller_id !== undefined ||
      query.request_id !== undefined ||
      query.source_header !== undefined
      ? request.catch(rejectUsageFilterError)
      : request;
  },

  /**
   * 获取凭证维度汇总，包含当前零使用量凭证
   */
  getUsageAuths: async (query?: UsageAuthsQuery, options: UsageRequestOptions = {}) => {
    const params = normalizeAuthsQuery(query);
    const term = options.privateSearch ? params.q : undefined;
    if (term) delete params.q;
    const response = apiClient.get<UsageAuthsResponse>('/usage/auths', {
      timeout: USAGE_TIMEOUT_MS,
      params,
      ...usageHeaders({ search: term || undefined }),
      signal: options.signal,
    });
    return term ? response.catch(rejectUsageFilterError) : response;
  },

  /**
   * Fetch high-cardinality filter values on demand instead of embedding them in the summary.
   */
  getUsageFacets,

  /**
   * 获取时间序列汇总
   */
  getUsageSeries: (query?: UsageSeriesQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageSeriesResponse>('/usage/series', {
      timeout: USAGE_TIMEOUT_MS,
      params: normalizeSeriesQuery(query),
      signal: options.signal,
    }),

  getUsageHealth: (query?: UsageHealthQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageHealthResponse>('/usage/health', {
      timeout: USAGE_TIMEOUT_MS,
      params: {
        ...normalizeRangeQuery(query),
        bucket: query?.bucket || '15m',
        group_by: query?.group_by || 'none',
        auth_index: normalizeCsvValue(query?.auth_index),
        source: normalizeCsvValue(query?.source),
      },
      signal: options.signal,
    }),

  getUsageRates: (query?: UsageRatesQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageRatesResponse>('/usage/rates', {
      timeout: USAGE_TIMEOUT_MS,
      params: query,
      signal: options.signal,
    }),

  getUsageTokens: (query?: UsageTokensQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageTokensResponse>('/usage/tokens', {
      timeout: USAGE_TIMEOUT_MS,
      params: {
        ...normalizeRangeQuery(query),
        bucket: query?.bucket || 'day',
        group_by: query?.group_by || 'none',
      },
      signal: options.signal,
    }),

  getUsageCosts: (query?: UsageCostsQuery, options: UsageRequestOptions = {}) =>
    apiClient.get<UsageCostsResponse>('/usage/costs', {
      timeout: USAGE_TIMEOUT_MS,
      params: {
        ...normalizeRangeQuery(query),
        bucket: query?.bucket || 'day',
      },
      signal: options.signal,
    }),

  getUsagePrices: (options: UsageRequestOptions | UsageActionRequest = {}) =>
    'connection' in options
      ? apiClient.getAtConnection<UsagePricesResponse>(actionConnection(options), '/usage/prices', {
          signal: options.signal,
        })
      : apiClient.get<UsagePricesResponse>('/usage/prices', {
          timeout: USAGE_TIMEOUT_MS,
          signal: options.signal,
        }),

  putUsageBilling: (update: UsageBillingUpdate, request: UsageActionRequest) =>
    apiClient.putAtConnection<UsagePricesResponse>(
      actionConnection(request),
      '/usage/billing',
      { billing: update.billing, billing_revision: update.billing_revision },
      { signal: request.signal }
    ),

  patchUsagePrices: (
    models: Partial<UsageModelPrices>,
    request?: UsageActionRequest & { ifEmpty?: boolean }
  ) =>
    request
      ? apiClient.patchAtConnection<{ status?: string }>(
          actionConnection(request),
          '/usage/prices',
          { models },
          {
            signal: request.signal,
            ...(request.ifEmpty ? { headers: { 'If-None-Match': '*' } } : {}),
          }
        )
      : apiClient.patch<{ status?: string }>(
          '/usage/prices',
          { models },
          { timeout: USAGE_TIMEOUT_MS }
        ),

  clearUsagePrices: (request?: UsageActionRequest) =>
    request
      ? apiClient.deleteAtConnection<{ status?: string }>(
          actionConnection(request),
          '/usage/prices',
          { signal: request.signal }
        )
      : apiClient.delete<{ status?: string }>('/usage/prices', { timeout: USAGE_TIMEOUT_MS }),

  deleteUsagePrice: (model: string, request?: UsageActionRequest) => {
    const path = `/usage/prices/${encodeURIComponent(model)}`;
    return request
      ? apiClient.deleteAtConnection<{ status?: string }>(actionConnection(request), path, {
          signal: request.signal,
        })
      : apiClient.delete<{ status?: string }>(path, { timeout: USAGE_TIMEOUT_MS });
  },

  /**
   * 获取单个凭证汇总
   */
  getUsageAuth: (authIndex: string | number) =>
    apiClient.get<{ auth?: UsageAuthSummary } & UsageAuthSummary>(
      `/usage/auths/${encodeURIComponent(String(authIndex))}`,
      { timeout: USAGE_TIMEOUT_MS }
    ),

  /**
   * 获取单个凭证的模型维度汇总
   */
  getUsageAuthModels: (authIndex: string | number, signal?: AbortSignal, range?: UsageRangeQuery) =>
    apiClient.get<UsageAuthModelsResponse>(
      `/usage/auths/${encodeURIComponent(String(authIndex))}/models`,
      {
        timeout: USAGE_TIMEOUT_MS,
        signal,
        ...(range && { params: normalizeRangeQuery(range) }),
      }
    ),

  /**
   * 导出使用统计快照
   */
  exportUsage: (request?: UsageActionRequest) =>
    request
      ? apiClient.getAtConnection<UsageExportPayload>(actionConnection(request), '/usage/export', {
          signal: request.signal,
        })
      : apiClient.get<UsageExportPayload>('/usage/export', { timeout: USAGE_TIMEOUT_MS }),

  /**
   * 导入使用统计快照
   */
  importUsage: (payload: unknown, request?: UsageActionRequest) =>
    request
      ? apiClient.postAtConnection<UsageImportResponse>(
          actionConnection(request),
          '/usage/import',
          payload,
          { signal: request.signal }
        )
      : apiClient.post<UsageImportResponse>('/usage/import', payload, {
          timeout: USAGE_TIMEOUT_MS,
        }),

  /**
   * 清空后端内存使用统计。
   */
  clearUsage: (request?: UsageActionRequest) =>
    request
      ? apiClient.deleteAtConnection<UsageClearResponse>(actionConnection(request), '/usage', {
          signal: request.signal,
        })
      : apiClient.delete<UsageClearResponse>('/usage', { timeout: USAGE_TIMEOUT_MS }),

  /**
   * 计算密钥成功/失败统计，优先使用轻量 auths 汇总。
   */
  async getKeyStats(usageData?: unknown): Promise<KeyStats> {
    const payload = usageData;
    if (!payload) {
      const response = await usageApi.getUsageAuths();
      const byAuthIndex: KeyStats['byAuthIndex'] = {};
      (response.auths ?? []).forEach((auth) => {
        const authIndex = normalizeAuthIndex(auth.auth_index ?? auth.authIndex);
        if (!authIndex) return;
        byAuthIndex[authIndex] = {
          success: Math.max(Number(auth.success_count) || 0, 0),
          failure: Math.max(Number(auth.failure_count) || 0, 0),
        };
      });
      return { bySource: {}, byAuthIndex };
    }
    return computeKeyStats(payload);
  },
};
