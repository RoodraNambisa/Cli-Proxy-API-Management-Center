import type {
  EffectiveUsageModelPrices,
  UsageAuthsQuery,
  UsageAuthSummary,
  UsageCostsResponse,
  UsageFailureSummary,
  UsageHealthResponse,
  UsageMeta,
  UsagePerformance,
  UsagePricesResponse,
  UsageRangeQuery,
  UsageRatesResponse,
  UsageTokensResponse,
} from '@/types';

import type { UsageTimeRange } from '@/utils/usage';
export interface UsagePayload {
  truncated?: boolean;
  performance?: UsagePerformance;
  version?: string | number;
  enabled?: boolean;
  available?: boolean;
  as_of?: string;
  total_requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: Record<string, unknown>;
  apis?: Record<string, unknown>;
  models?: Record<string, unknown>;
  [key: string]: unknown;
}

export type UsageResourceStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'empty'
  | 'disabled'
  | 'unsupported'
  | 'error';

export interface UsageResource<T> {
  status: UsageResourceStatus;
  data: T | null;
  error: string;
}

export interface UsageQuerySnapshot {
  asOf: string;
  range: UsageRangeQuery;
  aggregateBucket: 'hour' | 'day';
}

export interface UsageAuthQueryState {
  page: number;
  pageSize: number;
  search: string;
  sortBy: NonNullable<UsageAuthsQuery['sort_by']>;
  sortOrder: 'asc' | 'desc';
}

export interface UsageAuthPagination {
  tpsSupported?: boolean;
  serverSide: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface UseUsageDataReturn {
  usage: UsagePayload | null;
  usageMeta: UsageMeta | null;
  authUsage: UsageAuthSummary[];
  summaryResource: UsageResource<UsagePayload>;
  authResource: UsageResource<UsageAuthSummary[]>;
  authQuery: UsageAuthQueryState;
  authPagination: UsageAuthPagination;
  healthResource: UsageResource<UsageHealthResponse>;
  failureResource: UsageResource<UsageFailureSummary>;
  ratesResource: UsageResource<UsageRatesResponse>;
  tokensResource: UsageResource<UsageTokensResponse>;
  costsResource: UsageResource<UsageCostsResponse>;
  pricesResource: UsageResource<UsagePricesResponse>;
  querySnapshot: UsageQuerySnapshot;
  detailsRange: UsageRangeQuery;
  refreshDetails: () => void;
  loading: boolean;
  authUsageLoading: boolean;
  setAuthPage: (page: number) => void;
  setAuthPageSize: (pageSize: number) => void;
  setAuthSearch: (search: string) => void;
  setAuthSort: (
    sortBy: UsageAuthQueryState['sortBy'],
    sortOrder: UsageAuthQueryState['sortOrder']
  ) => void;
  error: string;
  lastRefreshedAt: Date | null;
  modelPrices: EffectiveUsageModelPrices;
  legacyPriceImportAvailable: boolean;
  loadUsage: (verifiedPrices?: UsagePricesResponse) => Promise<void>;
  handleExport: () => Promise<void>;
  handleImport: () => void;
  handleImportChange: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleClearUsage: () => void;
  importInputRef: React.RefObject<HTMLInputElement | null>;
  exporting: boolean;
  importing: boolean;
  clearing: boolean;
}

export interface UseUsageDataOptions {
  timeRange: UsageTimeRange;
}
