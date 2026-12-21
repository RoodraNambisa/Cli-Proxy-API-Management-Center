export interface CodexCookieBundleSnapshot {
  version: number;
  digest: string;
  received_at: string;
  age_seconds: number;
  expires_at?: string;
  local_expires_at?: string;
  members: Array<{
    version?: number;
    name: string;
    digest: string;
    domain?: string;
    path: string;
    secure: boolean;
    expires_at?: string;
  }>;
}
export interface CodexCookieSnapshot extends CodexStateSnapshot {
  pool?: string;
  acquisition_model?: string;
  shared_models?: string[];
  backups?: CodexCookieBundleSnapshot[];
  backup_target?: number;
  promotions?: number;
  main?: CodexCookieBundleSnapshot;
  candidate?: CodexCookieBundleSnapshot;
  observation?: string;
}
export type CodexStateData = {
  models: CodexStateSnapshot[];
  cookie?: CodexCookieSnapshot | null;
  cookies?: CodexCookieSnapshot[];
};
export interface CodexStateSnapshot {
  rule_id?: string;
  rule_name?: string;
  allowed_lengths?: number[];
  length_mode?: string;
  retry_seconds?: number;
  max_attempts?: number;
  retry_round_interval_minutes?: number;
  max_retry_rounds?: number;
  retry_rounds_used?: number;
  round_waiting?: boolean;
  model: string;
  status: string;
  length: number;
  digest?: string;
  expires_at?: string;
  next_attempt?: string;
  attempts: number;
  acquired: number;
  uses: number;
  current_uses: number;
  completed: number;
  misses: number;
  consecutive_failures: number;
  exhausted: boolean;
  acquisition_tokens: number;
  last_error?: string;
  last_status?: number;
  last_returned_length?: number;
  last_returned_model?: string;
  invalidations?: number;
  last_invalidation?: string;
  invalidation_length?: number;
  invalidation_model?: string;
  routing_hidden?: boolean;
  manual_only?: boolean;
}
/**
 * 认证文件相关类型
 * 基于原项目 src/modules/auth-files.js
 */

export type AuthFileType =
  | 'google-ultra'
  | 'kimi'
  | 'copilot'
  | 'devin'
  | 'meta'
  | 'gemini'
  | 'gemini-cli'
  | 'aistudio'
  | 'claude'
  | 'codex'
  | 'antigravity'
  | 'xai'
  | 'chatgpt-web'
  | 'vertex'
  | 'empty'
  | 'unknown';

export type AuthCooldownScope = 'auth' | 'model';
export type CodexAuthMode = 'oauth' | 'agentIdentity';
export type CodexFingerprintMode = 'off' | 'device' | 'session' | 'full';
export type ChatGptWebQuotaState = 'unknown' | 'available' | 'exhausted';
export type ChatGptWebAccountInfoRecoveryState =
  | 'idle'
  | 'auto_retrying'
  | 'manual_checking'
  | 'manual_recovery_required'
  | 'relogin_pending'
  | 'reauth_required'
  | 'interaction_required';

export interface AuthFileModelItem {
  supports_decisions?: boolean;
  catalog_sources?: string[] | null;
  upstream_url?: string;
  websocket_upstream_url?: string;
  upstream_source?: string;
  routing_error?: string;
  upstream_id?: string;
  id: string;
  display_name?: string;
  type?: string;
  owned_by?: string;
  cooldown_active?: boolean;
  cooldownActive?: boolean;
  scope?: AuthCooldownScope | string;
  until?: string;
  quota_state?: ChatGptWebQuotaState | string;
  quota_stale?: boolean;
  image_quota_remaining?: number | null;
  image_quota_reset_at?: string;
  quota_next_refresh_at?: string;
  image_quota_model?: boolean;
}

export interface AuthFileProxyBinding {
  pool?: string;
  entry?: string;
  port?: number;
  binding_id?: string;
  bound_at?: string;
  healthy?: boolean | null;
  last_check_at?: string;
  ip?: string;
  loc?: string;
  elapsed_ms?: number;
  error?: string;
  error_message?: string;
}

export interface AuthFileProxyRoute {
  id: string;
  source: string;
  mode: 'proxy' | 'direct' | 'inherit' | 'invalid';
  address?: string;
  pending?: boolean;
  linked?: boolean;
  pool?: string;
  ip?: string;
  loc?: string;
  checked_at?: string;
  ok?: boolean;
  error?: string;
}

export interface AuthErrorDiagnostic {
  provider?: string;
  auth_index?: string;
  stage?: string;
  code?: string;
  response_type?: string;
  content_type?: string;
  cf_ray?: string;
  target_host?: string;
  target_path?: string;
  persona?: string;
  ua_major?: string;
  platform?: string;
  response_bytes?: number;
  response_body?: string;
  response_body_truncated?: boolean;
  attempts?: number;
  http_status?: number;
  cloudflare?: boolean;
  retryable?: boolean;
}

export interface AuthErrorSummary {
  code?: string;
  message?: string;
  retryable?: boolean;
  http_status?: number;
  diagnostic?: AuthErrorDiagnostic;
}

export interface CodexQuotaObservation {
  observed_at: string;
  source: 'http' | 'websocket';
  signals: Record<string, string>;
  pools?: CodexQuotaPool[];
}

export interface CodexQuotaPool {
  id: string;
  name?: string;
  observed_at: string;
  source: 'http' | 'websocket';
  signals: Record<string, string>;
}

export interface CodexObservedQuotaWindow {
  id: string;
  group: string;
  name?: string;
  kind: 'primary' | 'secondary';
  usedPercent: number | null;
  minutes: number | null;
  resetAt: string | null;
  poolId?: string;
  observedAt?: string;
  source?: 'http' | 'websocket';
}

export type CodexRenewalState =
  | 'sign_in_required'
  | 'expired_sign_in_required'
  | 'retry_scheduled'
  | 'awaiting_first_renewal'
  | 'renewal_verified'
  | 'refresh_outcome_unknown';

export type CodexRecoveryStage =
  | 'sign_in_required'
  | 'quota_blocked'
  | 'loaded'
  | 'inference_verified'
  | 'renewal_verified'
  | 'refresh_outcome_unknown';

export interface CodexRenewalFields {
  codex_reauthorize_supported?: boolean;
  access_token_expires_at?: string | number;
  renewal_verified_at?: string | number;
  next_refresh_after?: string | number;
  requires_sign_in?: boolean;
  renewal_state?: CodexRenewalState;
  recovery_stage?: CodexRecoveryStage;
  adopted?: boolean;
  inference_verified?: boolean;
  renewal_verified?: boolean;
  refresh_error?: { code?: string; message?: string; http_status?: number; stage?: string };
  next_action?: string;
}

export interface AuthFileItem extends CodexRenewalFields {
  user_name?: string;
  quota_signals?: Record<string, string>;
  subs_tier_name?: string;
  subs_tier_id?: string;
  is_subs_active?: boolean;
  dca_expired?: string;
  entry_kind?: 'file' | 'api';
  display_name?: string;
  config_ref?: import('@/types/providerCredential').ConfigRef;
  api_key_mask?: string;
  models_count?: number;
  fill_order?: { record_id: string; joined_sequence: string; position: string };
  fill_order_revision?: string;
  error_history?: AuthErrorHistorySummary;
  response_model_rewrite?: import('@/utils/responseModelRewrite').ResponseModelRewriteSummary;
  /** Opaque record identity for conditional edits. Do not persist it across logins. */
  credential_revision?: string;
  routing_alias?: string;
  base_url?: string;
  upstream_base_url?: string;
  upstream_mode?: string;
  upstream_source?: 'global' | 'credential';
  quota_observation_enabled?: boolean;
  quota_observation_version?: string;
  quota_observation?: CodexQuotaObservation;
  weight?: number;
  name: string;
  email?: string;
  type?: AuthFileType | string;
  provider?: string;
  planType?: string | null;
  size?: number;
  authIndex?: string | number | null;
  runtimeOnly?: boolean | string;
  disabled?: boolean;
  unavailable?: boolean;
  status?: string;
  statusMessage?: string;
  lastErrorStatusCode?: number;
  cooldown_active?: boolean;
  cooldown_scope?: AuthCooldownScope | string;
  cooldown_until?: string;
  upload_cooldown_active?: boolean;
  upload_cooldown_until?: string;
  uploadCooldownActive?: boolean;
  uploadCooldownUntil?: string;
  cooldown_model_count?: number;
  cooldownActive?: boolean;
  cooldownScope?: AuthCooldownScope | string;
  cooldownUntil?: string;
  cooldownModelCount?: number;
  lifecycle_state?: string;
  lifecycle_reason?: string;
  lifecycle_updated_at?: string;
  token_expires_at?: string;
  token_expired?: boolean;
  token_refreshable?: boolean;
  last_login_at?: string;
  last_refresh_at?: string;
  last_relogin_at?: string;
  account_type?: string;
  plan_type?: string;
  image_quota_remaining?: number | null;
  image_quota_reset_at?: string;
  quota_state?: ChatGptWebQuotaState | string;
  quota_updated_at?: string;
  quota_stale?: boolean;
  quota_refreshing?: boolean;
  quota_next_refresh_at?: string;
  quota_last_error?: string;
  account_info_refreshable?: boolean;
  account_info_manual_recheckable?: boolean;
  account_info_recovery_state?: ChatGptWebAccountInfoRecoveryState | string;
  account_info_recovery_attempts?: number;
  account_info_recovery_max_attempts?: number;
  account_info_consecutive_failures?: number;
  account_info_recovery_stop_reason?: string;
  account_info_last_failure?: string;
  account_info_last_failure_at?: string;
  account_info_last_success_at?: string;
  credential_mode?: string;
  refresh_strategy?: string;
  token_only?: boolean;
  source_auth_id?: string;
  source_missing?: boolean;
  deletion_state?: string;
  retained_for_dependents?: boolean;
  dependent_count?: number;
  dependent_names?: string[];
  deletion_requested_at?: string;
  proxy_binding?: AuthFileProxyBinding;
  proxy_route?: AuthFileProxyRoute;
  codex_state?: {
    enabled: boolean;
    models: CodexStateSnapshot[];
    cookie?: CodexCookieSnapshot | null;
    cookies?: CodexCookieSnapshot[];
  };
  request_limit?: {
    limit: number;
    window_minutes: number;
    source: string;
    priority: number;
    rule?: number;
    concurrency_limit?: number;
    concurrency_source?: string;
    concurrency_rule?: number;
  };
  last_error?: AuthErrorSummary;
  last_diagnostic?: AuthErrorDiagnostic;
  auth_mode?: CodexAuthMode | string;
  auth_mode_label?: string;
  can_convert_to_agent_identity?: boolean;
  can_convert_to_oauth?: boolean;
  authMode?: CodexAuthMode | string;
  authModeLabel?: string;
  canConvertToAgentIdentity?: boolean;
  canConvertToOauth?: boolean;
  service_tier_policy?: string;
  service_tier_models_count?: number;
  'disable-image-generation'?: import('@/utils/codexImageGeneration').CodexImageMode;
  disable_image_generation?: import('@/utils/codexImageGeneration').CodexImageMode;
  capabilities?: Record<string, boolean>;
  codex_fingerprint_mode?: CodexFingerprintMode | string;
  codexFingerprintMode?: CodexFingerprintMode | string;
  lastRefresh?: string | number;
  modified?: number;
  [key: string]: unknown;
}

export interface AuthFilesResponse {
  files: AuthFileItem[];
  total?: number;
  pagination?: AuthFilesPagination;
  facets?: AuthFilesFacets;
}

export interface AuthFilesPagination {
  enabled: boolean;
  page?: number;
  page_size?: number;
  total_pages?: number;
}

export interface AuthFilesFacetValue {
  value: string;
  count: number;
}

export interface AuthFilesFacets {
  providers: AuthFilesFacetValue[];
  priorities: AuthFilesFacetValue[];
  plans: AuthFilesFacetValue[];
}

export type CodexPlanTypeRefreshState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'completed_with_errors'
  | 'failed';

export type CodexPlanTypeRefreshMode = 'all' | 'failed';

export type CodexPlanTypeRefreshResultStatus = 'updated' | 'unchanged' | 'skipped' | 'failed';

export interface CodexPlanTypeRefreshSummary {
  eligible: number;
  processed: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

export interface CodexPlanTypeRefreshResult {
  name: string;
  authId?: string;
  status: CodexPlanTypeRefreshResultStatus | string;
  errorCategory?: string;
  planTypeBefore?: string;
  planTypeAfter?: string;
  httpStatus?: number;
  error?: string;
}

export interface CodexPlanTypeRefreshTask {
  taskId?: string;
  state: CodexPlanTypeRefreshState | string;
  running: boolean;
  paused?: boolean;
  pauseRequested?: boolean;
  mode?: CodexPlanTypeRefreshMode | string;
  canRetryFailed: boolean;
  startedAt?: string;
  finishedAt?: string;
  currentName?: string;
  summary: CodexPlanTypeRefreshSummary;
  results: CodexPlanTypeRefreshResult[];
}

export interface AuthErrorModelCount {
  model: string;
  count: number;
  last_at: string;
}
export interface AuthErrorHistorySummary {
  total: number;
  retained_total: number;
  distinct: number;
  limit: number;
  since?: string;
  current_model?: string;
  other_models?: number;
  models?: AuthErrorModelCount[];
  recent?: Array<{
    id: string;
    http_status?: number;
    code?: string;
    type?: string;
    message: string;
    details?: string;
    truncated?: boolean;
    count: number;
    first_at: string;
    last_at: string;
    last_model?: string;
    models: AuthErrorModelCount[];
    other_models?: number;
  }>;
}
