import { isRecord, usageNumber } from '@/utils/usage/records';
import { upstreamFilters } from '@/types/usage';
import type { UsageDetailsQuery, UsageDetailsResponse } from '@/types';
import type { UsageDetail } from '@/utils/usage';
import { normalizeUsageDetail } from '@/utils/usage/detailRow';

type DetailCapabilities = {
  executionFiltersSupported?: boolean;
  websocketFiltersSupported?: boolean;
  upstreamFiltersSupported?: boolean;
  requestPathSupported?: boolean;
  searchSupported?: boolean;
  searchApplied?: boolean;
  sourceHeaderSupported?: boolean;
  sourceHeaderApplied?: boolean;
  callerFilterSupported?: boolean;
  callerFilterApplied?: boolean;
  requestIdSupported?: boolean;
  clientIpHeaderSupported?: boolean;
  clientIpVerified?: boolean;
  requestIdVerified?: boolean;
  requestIdHeaderSupported?: boolean;
};

export type UsageDetailsPage = DetailCapabilities & {
  attemptAuthLabels?: Record<string, string>;
  snapshot?: string;
  details: UsageDetail[];
  offset: number;
  limit: number;
  nextOffset: number | null;
  // Older servers may only provide a cursor or total.
  hasMore?: boolean;
  totalMatched: number | null;
};

export function hasUsageSearchFilter(query: UsageDetailsQuery) {
  return (
    query.search !== undefined ||
    query.client_ip !== undefined ||
    query.caller_id !== undefined ||
    query.request_id !== undefined ||
    query.source_header !== undefined
  );
}

// Support is a server capability. Application is evidence for the requested
// value only, so an unfiltered page cannot veto the first filtered read.
export function missingUsageSearchFilter(
  query: UsageDetailsQuery,
  flags: DetailCapabilities,
  receivedFor: UsageDetailsQuery = query
) {
  return (
    (query.search !== undefined &&
      (flags.searchSupported !== true ||
        (receivedFor.search === query.search && flags.searchApplied !== true))) ||
    (query.client_ip !== undefined &&
      receivedFor.client_ip === query.client_ip &&
      flags.clientIpVerified !== true) ||
    (query.caller_id !== undefined &&
      (flags.callerFilterSupported !== true ||
        (receivedFor.caller_id === query.caller_id && flags.callerFilterApplied !== true))) ||
    (query.source_header !== undefined &&
      (flags.sourceHeaderSupported !== true ||
        (receivedFor.source_header === query.source_header &&
          flags.sourceHeaderApplied !== true))) ||
    (query.request_id !== undefined &&
      (flags.requestIdSupported !== true ||
        (receivedFor.request_id === query.request_id && flags.requestIdVerified !== true)))
  );
}

export function supportsExecutionFilters(
  query: UsageDetailsQuery,
  executionSupported?: boolean,
  websocketSupported?: boolean,
  upstreamSupported?: boolean
) {
  if (query.session_id && executionSupported !== true) return false;
  const filter = query.execution_filter;
  if (!filter || filter === 'all') return true;
  if (upstreamFilters.some((name) => name === filter)) return upstreamSupported === true;
  return filter === 'websocket' || filter === 'ws_recovery'
    ? websocketSupported === true
    : executionSupported === true;
}

// Check the snapshot separately. Only pagination and transport controls can
// vary between fragments. Both request_id and source_header carry filter values.
const detailNonFilterKeys = new Set<keyof UsageDetailsQuery>([
  'offset',
  'limit',
  'snapshot',
  'private_request_id',
  'private_client_ip',
]);

export function canAppendDetails(
  page: UsageDetailsPage,
  query: UsageDetailsQuery,
  origin?: UsageDetailsQuery
) {
  if (!origin) return false;
  if ((origin.snapshot ?? page.snapshot) !== query.snapshot) return false;
  const keys = Object.keys({ ...origin, ...query }) as (keyof UsageDetailsQuery)[];
  return keys.every((key) => detailNonFilterKeys.has(key) || origin[key] === query[key]);
}

export function buildDetailsPage(
  response: UsageDetailsResponse,
  query: UsageDetailsQuery,
  previous?: UsageDetailsPage
): UsageDetailsPage {
  const raw = Array.isArray(response.items) ? response.items : response.details;
  // Some versions accept exact filters without acknowledging them. Verify every
  // fragment before exposing any rows, including when a page is filled in parts.
  const matches = (key: 'request_id' | 'client_ip', expected?: string) =>
    expected !== undefined &&
    ((key === 'request_id' && raw == null) ||
      (Array.isArray(raw) && raw.every((row) => isRecord(row) && row[key] === expected)));
  const flags = {
    ...(response.execution_filters_supported === true ? { executionFiltersSupported: true } : {}),
    ...(response.upstream_filters_supported === true ? { upstreamFiltersSupported: true } : {}),
    ...(response.websocket_filters_supported === true ? { websocketFiltersSupported: true } : {}),
    ...(response.request_path_supported === true ? { requestPathSupported: true } : {}),
    searchSupported: response.search_supported === true,
    searchApplied: response.search_applied === true,
    sourceHeaderSupported: Array.isArray(raw)
      ? response.source_header_supported === true
      : undefined,
    sourceHeaderApplied: response.source_header_applied === true,
    callerFilterSupported: response.caller_filter_supported === true,
    callerFilterApplied: response.caller_filter_applied === true,
    requestIdSupported: response.request_id_supported === true,
    requestIdHeaderSupported: response.request_id_header_supported === true,
    clientIpHeaderSupported: response.client_ip_header_supported === true,
    clientIpVerified:
      matches('client_ip', query.client_ip) &&
      (!query.private_client_ip ||
        (response.client_ip_header_supported === true &&
          response.client_ip_header_applied === true)),
    requestIdVerified:
      matches('request_id', query.request_id) &&
      (!query.private_request_id || response.request_id_header_applied === true),
  };
  const offset = Math.max(usageNumber(query.offset), 0);
  // Verify each fragment before reading rows, labels or pagination metadata.
  if (
    missingUsageSearchFilter(query, flags) ||
    !supportsExecutionFilters(
      query,
      flags.executionFiltersSupported,
      flags.websocketFiltersSupported,
      flags.upstreamFiltersSupported
    ) ||
    (query.request_path && !flags.requestPathSupported)
  ) {
    return { ...flags, details: [], offset, limit: 0, nextOffset: null, totalMatched: null };
  }

  const fragment = Array.isArray(raw) ? raw.map(normalizeUsageDetail) : [];
  const details = previous ? [...previous.details, ...fragment] : fragment;
  const labels = response.attempt_auth_labels;
  const validLabels = labels && typeof labels === 'object' ? labels : undefined;
  const attemptAuthLabels = previous?.attemptAuthLabels
    ? { ...previous.attemptAuthLabels, ...validLabels }
    : validLabels;
  const total = response.total ?? response.total_matched;
  return {
    ...flags,
    ...(typeof response.snapshot === 'string' &&
    /^\d{1,20}\.\d{1,20}\.\d{1,20}$/.test(response.snapshot)
      ? { snapshot: response.snapshot }
      : {}),
    ...(attemptAuthLabels ? { attemptAuthLabels } : {}),
    details,
    offset: Math.max(usageNumber(response.offset ?? offset), 0),
    limit: Math.max(usageNumber(response.limit), fragment.length),
    nextOffset:
      response.next_offset == null ? null : Math.max(usageNumber(response.next_offset), 0),
    hasMore: typeof response.has_more === 'boolean' ? response.has_more : undefined,
    totalMatched: total == null ? null : Math.max(usageNumber(total), 0),
  };
}
