import type { UsageResponseMetrics } from './responseMetrics';
import type { UsageFailureDetails } from './failureDetails';
import type { UsageRequestRoute } from './requestRoute';
import type { UsageExecution, RequestEvidence, UsageModalities } from './execution';
import type { UsageMediaDetail } from './media';
import type { UsagePerformance } from '@/types/usage';

export interface KeyStatBucket {
  success: number;
  failure: number;
}

export interface KeyStats {
  bySource: Record<string, KeyStatBucket>;
  byAuthIndex: Record<string, KeyStatBucket>;
}

export interface TokenBreakdown {
  cachedTokens: number;
  cacheCreationTokens: number;
  reasoningTokens: number;
}

export interface RateStats {
  rpm: number;
  tpm: number;
  windowMinutes: number;
  requestCount: number;
  tokenCount: number;
}

export interface ModelPrice {
  prompt: number;
  completion: number;
  cache: number;
}

export interface UsageDetail
  extends
    UsageResponseMetrics,
    UsageFailureDetails,
    UsageRequestRoute,
    UsageExecution,
    RequestEvidence,
    UsageMediaDetail {
  timestamp: string;
  source: string;
  auth_index: string | number | null;
  client_ip?: string;
  latency_ms?: number;
  tokens: UsageModalities & {
    input_tokens: number;
    output_tokens: number;
    reasoning_tokens: number;
    cached_tokens: number;
    cache_tokens?: number;
    cache_creation_tokens: number;
    total_tokens?: number;
  };
  failed: boolean;
  __sourceFilterValue?: string;
  __modelName?: string;
  __timestampMs?: number;
}

export interface UsageDetailWithEndpoint extends UsageDetail {
  __endpoint: string;
  __endpointMethod?: string;
  __endpointPath?: string;
  __timestampMs: number;
}

export interface ApiStats {
  performance?: UsagePerformance;
  endpoint: string;
  totalRequests: number;
  successCount: number;
  failureCount: number;
  hasOutcomeCounts: boolean;
  totalTokens: number;
  totalCost: number;
  models: Record<
    string,
    {
      requests: number;
      successCount: number;
      failureCount: number;
      hasOutcomeCounts: boolean;
      tokens: number;
      performance?: UsagePerformance;
    }
  >;
}

export interface ModelStatsSummary {
  performance?: UsagePerformance;
  model: string;
  requests: number;
  successCount: number;
  failureCount: number;
  hasOutcomeCounts: boolean;
  tokens: number;
  cost: number;
  averageLatencyMs: number | null;
  totalLatencyMs: number | null;
  latencySampleCount: number;
}

export type UsageTimeRange = '7h' | '24h' | '7d' | 'all';

export interface UsageRangeQuery {
  from: string;
  to: string;
}
