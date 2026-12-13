import type { TierPolicy } from '@/utils/serviceTierPolicy';

export type Strategy = 'round-robin' | 'fill-first' | 'random' | 'weighted-round-robin' | 'custom';
export const strategies: Strategy[] = [
  'round-robin',
  'fill-first',
  'random',
  'weighted-round-robin',
];
export type Source =
  | 'global'
  | 'priority'
  | 'credential'
  | 'model'
  | 'channel'
  | 'channel-model'
  | 'pool'
  | 'payload';
export type LimitsSource = 'global' | 'priority' | 'subscription' | 'credential' | 'fill_first';
export type Reason =
  | 'image'
  | 'pool'
  | 'model'
  | 'excluded'
  | 'allowlist'
  | 'channel_models'
  | 'weight_zero'
  | 'state'
  | 'quota'
  | 'cooldown'
  | 'disabled'
  | 'concurrency'
  | 'rpm'
  | 'provider_scope'
  | 'priority_scope'
  | 'format'
  | 'unavailable'
  | 'refreshing';
export type Scope = 'candidate' | 'blocked' | 'available' | Reason | '';
export type QueuePolicy = {
  enabled: boolean;
  'wait-timeout-seconds': number;
  'max-waiting': number;
};
export type RoutingLayer = {
  priority: number;
  strategy: Strategy;
  strategy_source: 'global' | 'priority';
  service_tier: TierPolicy | '';
  tier_source: Source;
  tier_counts?: Partial<Record<Exclude<TierPolicy, 'inherit'> | 'payload' | 'pool', number>>;
  tier_applicable?: number;
  tier_exceptions?: number;
  override: boolean;
  max_retry_credentials: number;
  limit_overrides?: number;
  request_limit: number;
  window_minutes: number;
  concurrency_limit: number;
  fill_range?: number;
  fill_rpm?: number;
  spillover: boolean;
  queue: QueuePolicy;
  queued: number;
  active: number;
  total: number;
  available: number;
  candidates: number;
  sessions: number;
  concurrency_slots: number;
  unlimited_concurrency: number;
  requests_remaining: number;
  unlimited_requests: number;
  rpm_60s: number;
  reasons: Partial<Record<Reason, number>>;
  earliest_retry_ms?: number;
};
export type Credential = {
  weight_editable?: boolean;
  pool_size?: number;
  pool_ready?: number;
  auth_index: string;
  name: string;
  provider: string;
  kind: 'file' | 'api';
  revision?: string;
  priority: number;
  weight: number;
  fill_position?: number;
  websocket: boolean;
  candidate: boolean;
  reason?: Reason;
  exclusion_rule?: number;
  retry_at_ms?: number;
  active: number;
  concurrency_limit: number;
  window_used: number;
  request_limit: number;
  window_minutes: number;
  sessions: number;
  rpm_60s: number;
  request_source: LimitsSource;
  concurrency_source: LimitsSource;
  service_tier?: TierPolicy;
  tier_source?: Source;
};
export type CredentialPage = {
  priority: number;
  page: number;
  page_size: number;
  total: number;
  items: Credential[];
};
export type KeyInfo = {
  id?: string;
  as_of?: string;
  active: number;
  queued: number;
  concurrency_limit: number;
  rpm_limit: number;
  window_used: number;
};
export type Binding = {
  session_id: string;
  auth_index: string;
  provider: string;
  model: string;
  kind: 'session' | 'history';
  expires_at: string;
};
export type Preview = {
  config_etag?: string;
  snapshot: string;
  as_of: string;
  providers: string[];
  model: string;
  models: string[];
  client_tier: boolean;
  keys: { id: string; name?: string }[];
  key?: KeyInfo;
  key_block?: 'key_rpm' | 'key_concurrency' | 'key_queue';
  key_queue?: boolean;
  strategy: Strategy;
  affinity: boolean;
  strict: boolean;
  across_priorities: boolean;
  bound_index?: string;
  binding_state?:
    | 'bound'
    | 'strict_blocked'
    | 'spillover'
    | 'wait_then_spillover'
    | 'fill_rpm'
    | 'higher_priority'
    | 'failover';
  websocket_preferred: boolean;
  first_priority: number | null;
  candidates: number;
  total: number;
  available: number;
  priorities: RoutingLayer[];
  page?: CredentialPage;
};
export type Comparison = { before: Preview; after: Preview & { config_etag: string } };
export type Query = {
  provider: string;
  model: string;
  websocket: boolean;
  key_id: string;
  binding: string;
};
export const defaultQuery: Query = {
  provider: '',
  model: '',
  websocket: false,
  key_id: '',
  binding: '',
};
export type PageFilter = {
  priority: number;
  page: number;
  page_size: number;
  state: Scope;
  search: string;
};
export const filterFor = (priority: number, state: Scope = ''): PageFilter => ({
  priority,
  page: 1,
  page_size: 25,
  state,
  search: '',
});
export type Edit = { priority?: number; weight?: number };
export type Change = Edit & { auth_index: string; revision: string };
export type PendingEdit = { before: Credential; change: Change };
export type Draft = ReadonlyMap<string, PendingEdit>;
export const maxBatch = 200;
