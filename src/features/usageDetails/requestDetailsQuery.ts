import type { UsageRangeQuery, UsageExecutionFilter } from '@/types';

export const ALL_FILTER = '__all__';
export const FAILED_FILTER = 'failed';
export const SUCCESS_FILTER = 'success';
const DETAILS_LIMIT = 200;

export interface UsageDetailFilters {
  search?: string;
  exactRequestId?: boolean;
  callerId?: string;
  requestPath?: string;
  clientIp?: string;
  model: string;
  source: string;
  sourceViaHeader?: boolean;
  authIndex: string;
  result: string;
  execution?: UsageExecutionFilter;
  session?: string;
}

export const buildUsageDetailsQuery = (
  filters: UsageDetailFilters,
  range: UsageRangeQuery,
  sourceFilterValue?: string
) => ({
  ...range,
  ...(filters.search
    ? filters.exactRequestId
      ? { request_id: filters.search }
      : { search: filters.search }
    : {}),
  ...(filters.clientIp ? { client_ip: filters.clientIp } : {}),
  ...(filters.callerId ? { caller_id: filters.callerId } : {}),
  ...(filters.requestPath?.trim() ? { request_path: filters.requestPath.trim() } : {}),
  ...(filters.model !== ALL_FILTER ? { model: filters.model } : {}),
  ...(filters.source !== ALL_FILTER && sourceFilterValue
    ? filters.sourceViaHeader
      ? { source_header: sourceFilterValue }
      : { source: sourceFilterValue }
    : {}),
  ...(filters.authIndex !== ALL_FILTER ? { auth_index: filters.authIndex } : {}),
  ...(filters.result !== ALL_FILTER ? { failed: filters.result === FAILED_FILTER } : {}),
  ...(filters.execution && filters.execution !== 'all'
    ? { execution_filter: filters.execution }
    : {}),
  ...(filters.session ? { session_id: filters.session } : {}),
  limit: DETAILS_LIMIT,
  sort_by: 'created_at',
  sort_order: 'desc',
});
