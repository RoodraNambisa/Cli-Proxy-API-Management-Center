import type { UsageModalities } from '@/utils/usage/execution';
/**
 * 使用统计相关类型
 * 基于原项目 src/modules/usage.js
 */

// 时间段类型
export type TimePeriod = 'hour' | 'day';

// 数据点
export interface DataPoint {
  timestamp: string;
  value: number;
}

// 模型使用统计
export interface ModelUsage {
  modelName: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cost: number;
}

// 使用统计数据
/** The TPS numerator and denominator always refer to the same set of requests. */
export interface UsagePerformance {
  tps?: number;
  tps_samples?: number;
  tps_output_tokens?: number;
  tps_duration_ms?: number;
  latency_samples?: number;
  average_latency_ms?: number;
  total_latency_ms?: number;
}

export interface UsageStats {
  overview: {
    totalRequests: number;
    totalTokens: number;
    totalCost: number;
  };
  requestsData: {
    hour: DataPoint[];
    day: DataPoint[];
  };
  tokensData: {
    hour: DataPoint[];
    day: DataPoint[];
  };
  costData: {
    hour: DataPoint[];
    day: DataPoint[];
  };
  modelStats: ModelUsage[];
}

// 模型价格
export interface ModelPrice {
  modelName: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
}

export interface UsageTokens extends UsageModalities {
  input_tokens?: number;
  output_tokens?: number;
  reasoning_tokens?: number;
  cached_tokens?: number;
  cache_tokens?: number;
  cache_creation_tokens?: number;
  total_tokens?: number;
  [key: string]: unknown;
}

export interface UsageMeta {
  version?: string | number;
  enabled?: boolean;
  available?: boolean;
  as_of?: string;
  oldest_at?: string | null;
  newest_at?: string | null;
  total_requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  [key: string]: unknown;
}

export interface UsageEnvelope<T = Record<string, unknown>> {
  usage?: T;
  failed_requests?: number;
  [key: string]: unknown;
}

export interface UsageRangeQuery {
  from?: string;
  to?: string;
}

export interface UsageFailureSummaryQuery extends UsageRangeQuery {
  api?: string;
  model?: string;
  source?: string;
}

export interface UsageFailureDimensionCount {
  value: string;
  count: number;
  percent: number;
}

export interface UsageFailureSummary {
  as_of: string;
  total: number;
  main: number;
  auxiliary: number;
  boundaries: {
    credential_selected: number;
    upstream_committed: number;
    auth_request_slot_consumed: number;
  };
  by_error_code: UsageFailureDimensionCount[];
  by_failure_stage: UsageFailureDimensionCount[];
  by_model: UsageFailureDimensionCount[];
  by_source: UsageFailureDimensionCount[];
  by_hour: UsageFailureDimensionCount[];
}

export interface UsageFailureSummaryResponse {
  failures: UsageFailureSummary;
}

export interface UsageSummaryQuery extends UsageRangeQuery {
  include_sources?: boolean;
}

export const upstreamFilters = [
  'upstream_http', 'upstream_sse', 'upstream_ws', 'ws_fallback', 'ws_reconnect', 'target_switch',
] as const;

export type UsageExecutionFilter =
  | (typeof upstreamFilters)[number]
  | 'all' | 'persistent' | 'updates' | 'switched' | 'issues' | 'changed' | 'retried'
  | 'echoed' | 'unreported' | 'compatibility' | 'websocket' | 'ws_recovery';

export interface UsageDetailsQuery extends UsageRangeQuery {
  execution_filter?: UsageExecutionFilter;
  /** Sent only in the usage session header, never in query parameters. */
  session_id?: string;
  /** Trimmed UTF-8 text sent only in X-CPA-Usage-Search. */
  search?: string;
  /** Exact source on servers that accept X-CPA-Usage-Source. */
  source_header?: string;
  /** Opaque 32-character lowercase hex reference from the caller facet. */
  caller_id?: string;
  request_id?: string;
  /** Local transport option. Never send the flag as a query parameter. */
  private_request_id?: boolean;
  /** Send client_ip in the private header instead of the URL. */
  private_client_ip?: boolean;
  snapshot?: string;
  image_aggregation_role?: 'delivery' | 'attempt' | 'all';
  image_aggregation_batch?: string;
  image_aggregation_index?: number;
  request_path?: string;
  api?: string;
  model?: string;
  auth_index?: string | number;
  source?: string;
  client_ip?: string;
  failed?: boolean;
  offset?: number;
  limit?: number;
  sort_by?: string;
  sort_order?: 'asc' | 'desc' | string;
}

export interface UsageDetailsResponse {
  attempt_auth_labels?: Record<string,string>;
  execution_filters_supported?: boolean;
  websocket_filters_supported?: boolean;
  upstream_filters_supported?: boolean;
  search_supported?: boolean;
  search_applied?: boolean;
  source_header_supported?: boolean;
  source_header_applied?: boolean;
  caller_filter_supported?: boolean;
  caller_filter_applied?: boolean;
  request_id_supported?: boolean;
  request_id_header_supported?: boolean;
  request_id_header_applied?: boolean;
  client_ip_header_supported?: boolean;
  client_ip_header_applied?: boolean;
  snapshot?: string;
  request_path_supported?: boolean;
  items?: unknown[];
  total?: number;
  details?: unknown[];
  offset?: number;
  limit?: number;
  next_offset?: number | null;
  has_more?: boolean;
  total_matched?: number;
  [key: string]: unknown;
}

export interface UsageAuthsQuery extends UsageRangeQuery {
  include_cost?: boolean;
  auth_index?: string | number | Array<string | number>;
  paged?: boolean;
  page?: number;
  page_size?: number;
  q?: string;
  provider?: string | string[];
  status?: string | string[];
  sort_by?:
    | 'auth_index'
    | 'name'
    | 'provider'
    | 'status'
    | 'total_requests'
    | 'total_tokens'
    | 'tps'
    | 'last_used_at'
    | string;
  sort_order?: 'asc' | 'desc' | string;
}

export interface UsageAuthCost {
  currency: 'USD';
  amount_micros: number;
  amount: number;
  status: 'complete' | 'partial' | 'unavailable';
}

export interface UsageAuthSummary {
  truncated?: boolean;
  performance?: UsagePerformance;
  cost?: UsageAuthCost;
  auth_index?: string | number | null;
  authIndex?: string | number | null;
  id?: string;
  name?: string;
  provider?: string;
  type?: string;
  label?: string;
  status?: string;
  disabled?: boolean;
  account_type?: string;
  accountType?: string;
  account?: string;
  email?: string;
  stale?: boolean;
  total_requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: UsageTokens;
  [key: string]: unknown;
}

export interface UsageAuthsResponse {
  search_applied?: boolean;
  tps_supported?: boolean;
  auths?: UsageAuthSummary[];
  total?: number;
  pagination?: {
    enabled?: boolean;
    page?: number;
    page_size?: number;
    total_pages?: number;
  };
  [key: string]: unknown;
}

export interface UsageSourceFacet {
  value?: string;
  label?: string;
  total_requests?: number;
  total_tokens?: number;
  last_used_at?: string | null;
}

export interface UsageFacetsQuery extends UsageRangeQuery {
  kind?: 'source' | 'caller';
  /** For caller facets this is sent only in X-CPA-Usage-Search. */
  q?: string;
  limit?: number;
}

export interface UsageFacetsResponse {
  search_applied?: boolean;
  kind?: string;
  items?: UsageSourceFacet[];
  total?: number;
}

export interface UsageCallerFacet {
  value: string;
  label: string;
  total_requests?: number;
}

export interface UsageCallerFacetsResponse extends UsageFacetsResponse {
  kind: 'caller';
  items: UsageCallerFacet[];
  total: number;
}

export interface UsageAuthModelsResponse {
  truncated?: boolean;
  range_supported?: boolean;
  models?: UsageAuthSummary[];
  [key: string]: unknown;
}

export type UsageSeriesBucket = 'minute' | 'hour' | 'day';
export type UsageSeriesGroupBy = 'api' | 'model' | 'auth_index' | 'source' | 'failed';

export interface UsageSeriesQuery extends UsageRangeQuery {
  bucket?: UsageSeriesBucket;
  group_by?: UsageSeriesGroupBy;
}

export interface UsageSeriesResponse {
  items?: UsageSeriesItem[];
  series?: unknown[];
  buckets?: unknown[];
  [key: string]: unknown;
}

export interface UsageSeriesItem {
  bucket?: string;
  group?: string;
  requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: UsageTokens;
  [key: string]: unknown;
}

export type UsageHealthBucket = '15m' | 'hour' | 'day';
export type UsageHealthGroupBy = 'none' | 'auth_index' | 'source';

export interface UsageHealthQuery extends UsageRangeQuery {
  bucket?: UsageHealthBucket;
  group_by?: UsageHealthGroupBy;
  auth_index?: string | string[];
  source?: string | string[];
}

export interface UsageHealthItem {
  bucket?: string;
  group?: string;
  requests?: number;
  success_count?: number;
  failure_count?: number;
  success_rate?: number | null;
  state?: 'no_data' | 'healthy' | 'degraded' | 'unhealthy' | string;
}

export interface UsageHealthResponse {
  as_of?: string;
  from?: string;
  to?: string;
  bucket?: UsageHealthBucket;
  group_by?: UsageHealthGroupBy;
  truncated?: boolean;
  items?: UsageHealthItem[];
}

export interface UsageRatesQuery {
  window_minutes?: number;
  sparkline_minutes?: number;
}

export interface UsageRateItem {
  bucket?: string;
  requests?: number;
  total_tokens?: number;
  rpm?: number;
  tpm?: number;
}

export interface UsageRatesResponse {
  truncated?: boolean;
  sparkline_truncated?: boolean;
  performance?: UsagePerformance;
  as_of?: string;
  window_minutes?: number;
  sparkline_minutes?: number;
  request_count?: number;
  token_count?: number;
  rpm?: number;
  tpm?: number;
  items?: UsageRateItem[];
}

export type UsageAggregateBucket = 'hour' | 'day';
export type UsageTokensGroupBy = 'none' | 'model' | 'api';

export interface UsageTokensQuery extends UsageRangeQuery {
  bucket?: UsageAggregateBucket;
  group_by?: UsageTokensGroupBy;
}

export type UsageTokenItem = UsageSeriesItem;

export interface UsageTokensResponse {
  as_of?: string;
  from?: string | null;
  to?: string | null;
  bucket?: UsageAggregateBucket;
  group_by?: UsageTokensGroupBy;
  truncated?: boolean;
  total_tokens?: number;
  tokens?: UsageTokens;
  items?: UsageTokenItem[];
}

export interface UsageCostsQuery extends UsageRangeQuery {
  bucket?: UsageAggregateBucket;
}

export interface UsageMoney {
  currency?: 'USD' | string;
  amount_micros?: number;
  amount?: number;
}

export interface UsageCostCoverage {
  estimated?: boolean;
  total_requests?: number;
  priced_requests?: number;
  calculated_requests?: number;
  request_coverage?: number | null;
  calculation_request_coverage?: number | null;
  total_tokens?: number;
  priced_tokens?: number;
  calculated_tokens?: number;
  token_coverage?: number | null;
  calculation_token_coverage?: number | null;
}

export type UsageMediaStatus = 'reported' | 'estimated' | 'partial' | 'unknown';

export interface UsageMediaMetrics {
  input_characters?: number;
  webrtc_mode?: 'direct' | 'auto' | 'relay';
  webrtc_transport?: 'direct' | 'relay';
  webrtc_control?: 'none' | 'automatic' | 'client' | 'shared';
  webrtc_fallback?: 'protocol' | 'control_unavailable' | 'single_offer';
  webrtc_reconnects?: number;
  webrtc_gap?: 'disconnected' | 'no_control' | 'no_final' | 'no_usage';
  kind: string;
  status: UsageMediaStatus;
  active_seconds?: number;
  video_seconds?: number;
  standby_seconds?: number;
  seconds?: number;
  project?: boolean;
}

export interface UsageMediaCost {
  status: UsageMediaStatus;
  amount_micros?: number;
  estimate_method?: 'audio_duration';
  estimated_input_tokens?: number;
  estimated_output_tokens?: number;
  input_only_micros?: number;
  output_only_micros?: number;
}

export interface UsageModelCost {
  model?: string;
  priced?: boolean;
  estimated?: boolean;
  media_status?: UsageMediaStatus;
  requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  calculated_requests?: number;
  calculated_tokens?: number;
  tokens?: UsageTokens;
  cost?: UsageMoney;
}

export interface UsageApiCost {
  api?: string;
  requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: UsageTokens;
  coverage?: UsageCostCoverage;
  cost?: UsageMoney;
  rounding_adjustment_micros?: number;
}

export interface UsageCostSeriesItem {
  bucket?: string;
  requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: UsageTokens;
  coverage?: UsageCostCoverage;
  cost?: UsageMoney;
  rounding_adjustment_micros?: number;
}

export interface UsageUnpricedModel {
  model?: string;
  requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: UsageTokens;
}

export interface UsageUncalculatedModel {
  model?: string;
  requests?: number;
  total_tokens?: number;
}

export interface UsageCostsResponse {
  as_of?: string;
  from?: string | null;
  to?: string | null;
  bucket?: UsageAggregateBucket;
  truncated?: boolean;
  total?: UsageMoney;
  total_tokens?: number;
  tokens?: UsageTokens;
  coverage?: UsageCostCoverage;
  by_model?: UsageModelCost[];
  by_api?: UsageApiCost[];
  series?: UsageCostSeriesItem[];
  unpriced_models?: UsageUnpricedModel[];
  uncalculated_models?: UsageUncalculatedModel[];
}

export interface UsageModelPriceConfig {
  'input-per-million': number;
  'output-per-million': number;
  'cached-input-per-million': number;
}

export type UsageModelPrices = Record<string, UsageModelPriceConfig>;

/** Read-only server rates. Token prices are per million, time prices per minute. */
export interface UsageMediaPrice {
  kind: 'image' | 'realtime' | 'live' | 'speech' | 'audio';
  character_input?: number;
  reference?: boolean;
  text_input?: number;
  cached_text?: number;
  text_output?: number;
  image_input?: number;
  cached_image?: number;
  image_output?: number;
  audio_input?: number;
  cached_audio?: number;
  audio_output?: number;
  active?: number;
  standby?: number;
  video?: number;
  minimum_seconds?: number;
}

export interface UsageLongContextPrice extends UsageModelPriceConfig {
  'min-input-tokens': number;
}

export interface UsageAcceleratedPrice extends UsageModelPriceConfig {
  'long-context'?: UsageLongContextPrice;
}

export interface UsageBillingSwitches {
  'long-context': boolean;
  accelerated: boolean;
}

export type UsageBillingOverrides = Record<string, Partial<UsageBillingSwitches>>;

export interface UsageBilling extends UsageBillingSwitches {
  priorities?: UsageBillingOverrides;
  credentials?: UsageBillingOverrides;
}

export interface UsageBillingUpdate {
  billing: UsageBilling;
  billing_revision: string;
}

/** Official rates for estimates. A custom price replaces the whole entry. */
export type EffectiveUsageModelPrices = Record<
  string,
  UsageModelPriceConfig & {
    readonly longContext?: UsageLongContextPrice;
    readonly fast?: UsageAcceleratedPrice;
    readonly ultrafast?: UsageAcceleratedPrice;
    readonly billing?: UsageBilling;
  }
>;

export interface UsagePricesResponse {
  models?: UsageModelPrices;
  defaults?: UsageModelPrices;
  media_defaults?: Record<string, UsageMediaPrice>;
  media_defaults_as_of?: string;
  long_context_defaults?: Record<string, UsageLongContextPrice>;
  fast_defaults?: Record<string, UsageAcceleratedPrice>;
  ultrafast_defaults?: Record<string, UsageAcceleratedPrice>;
  billing?: UsageBilling;
  billing_revision?: string;
  defaults_as_of?: string;
}
