import type { UsageRangeQuery, UsageExecutionFilter } from '@/types';

export const ALL_FILTER = '__all__';
export const FAILED_FILTER = 'failed';
export const SUCCESS_FILTER = 'success';
const DETAILS_LIMIT = 200;

export interface UsageDetailFilters {
  requestPath?: string;
  model: string;
  source: string;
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
  ...(filters.requestPath?.trim() ? { request_path: filters.requestPath.trim() } : {}),
  ...(filters.model !== ALL_FILTER ? { model: filters.model } : {}),
  ...(filters.source !== ALL_FILTER && sourceFilterValue ? { source: sourceFilterValue } : {}),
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
