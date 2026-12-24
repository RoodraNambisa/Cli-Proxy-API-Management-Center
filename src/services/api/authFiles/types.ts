import type {
  AuthFilesResponse,
  CodexFingerprintMode,
  CodexPlanTypeRefreshSummary,
} from '@/types/authFile';
import type { GrokModelRoute } from '@/utils/grokModelRouting';
import type { CredentialProxyBinding } from '@/utils/proxyBinding';

export interface GrokCatalogRefreshInfo {
  source: string;
  updated_at: string;
  using_cached: boolean;
  error?: string;
  sources?: Array<{
    source: string;
    updated_at: string;
    using_cached: boolean;
    model_count: number;
    error?: string;
  }>;
}

export type StatusError = { status?: number };

export type CodexStateOptions = {
  auto_cookie_enabled?: boolean;
  features?: {
    quota_auto_disable_credits?: boolean;
    auto_cookie?: boolean;
    rule_model_overrides?: boolean;
    state_retry_rounds?: boolean;
    cookie_model_rules?: boolean;
    cookie_backup_pool?: boolean;
    cookie_only?: boolean;
    state_seconds?: boolean;
    response_guard?: boolean;
  };
  credentials: Array<{
    id: string;
    name: string;
    alias?: string;
    priority: number;
    plan: string;
    disabled: boolean;
  }>;
  models: Array<{ id: string; upstream_id: string }>;
  priorities: number[];
  plans: string[];
};

export type CodexStatePreview = {
  managed: boolean;
  registered: boolean;
  upstream_model: string;
  match: {
    rule_id?: string;
    rule_name?: string;
    rule_index: number;
    action: string;
    model_override_id?: string;
    conflicts?: string[];
    sources?: Record<string, string>;
  };
  policy: Record<string, string | number | boolean | number[] | null>;
};

export type CodexStateProxyResult = {
  ok: boolean;
  ip?: string;
  loc?: string;
  elapsed_ms?: number;
  error?: string;
  message?: string;
};

export type ModelProbeRequest = {
  codex_response_guard?: 'off' | 'observe' | 'enforce';
  codex_cookie?: { mode: 'configured' | 'none' | 'managed' | 'candidate' };
  name: string;
  model: string;
  protocol: string;
  stream: boolean;
  upstream?: string;
  prompt?: string;
  max_output_tokens?: number;
  request_body?: Record<string, unknown>;
  codex_state?: {
    mode: 'auto' | 'configured' | 'none' | 'custom' | 'managed' | 'acquired';
    'x-codex-turn-state'?: string;
  };
};

export type ModelProbeUsage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  cached_tokens?: number;
  reasoning_tokens?: number;
  cache_creation_tokens?: number;
};

export type ModelProbeResult = {
  codex_time_context?: {
    mode: string;
    timezone?: string;
    current_date?: string;
    source: string;
    reason?: string;
    changed: string[];
    region: import('@/types/proxyRegion').RegionSnapshot;
  }[];
  xai_diagnostics?: import('@/types/grokDiagnostics').GrokTransmission[];
  codex_response_guard?: import('@/types/responseDiagnostics').GuardRecord;
  codex_cookie?: {
    mode: string;
    source: string;
    sent: boolean;
    digest?: string;
    version?: number;
    names: string[];
  };
  success: boolean;
  name: string;
  provider?: string;
  model: string;
  upstream_model?: string;
  returned_model?: string;
  request_path: string;
  upstream_url?: string;
  stream: boolean;
  latency_ms: number;
  status_code?: number;
  request_id?: string;
  response_id?: string;
  finish_reason?: string;
  response?: string;
  error?: string;
  usage?: ModelProbeUsage;
  request_body?: string;
  upstream_request_body?: string;
  response_body?: string;
  details_truncated?: boolean;
  codex_state?: {
    mode: string;
    source: string;
    sent_length: number;
    sent_digest?: string;
    returned_length: number;
    returned_digest?: string;
    'x-codex-turn-state'?: string;
  };
};

export type RawHeaders = Record<string, unknown> | undefined;

export type AuthFileStatusResponse = { status: string; disabled: boolean };

export type AuthFileEntry = AuthFilesResponse['files'][number];

export type XaiAuthFileField = 'using_api' | 'websockets';

export type AuthFileFieldsPatch = {
  proxy_region?: Record<string, unknown> | null;
  codex_time_context?: Record<string, unknown> | null;
  chatgpt_web_browser_region?: Record<string, unknown> | null;
  routing_alias?: string;
  base_url?: string;
  xai_model_catalog_sources?: string[];
  xai_model_routes?: GrokModelRoute[];
  prefix?: string;
  proxy_url?: string;
  proxy_binding?: CredentialProxyBinding | null;
  headers?: Record<string, string>;
  priority?: number | null;
  weight?: number | null;
  request_scoped_errors?: Record<string, unknown>[] | null;
  note?: string;
  using_api?: boolean;
  stream_function_call_arguments?: boolean;
  websockets?: boolean;
  excluded_models?: string[];
  model_aliases?: import('@/domain/credentials/aliases').CredentialAlias[];
  disable_cooling?: boolean;
  login_method?: 'auto' | 'passkey' | 'password_totp' | 'api798';
  api798_url?: string;
  'service-tier-policy'?: import('@/utils/serviceTierPolicy').TierPolicy | null;
  'service-tier-models'?: Record<string, import('@/utils/serviceTierPolicy').TierPolicy> | null;
  'disable-image-generation'?: import('@/utils/codexImageGeneration').CodexImageMode | null;
  codex_fingerprint_mode?: CodexFingerprintMode;
};

export type XaiAuthFileFieldsPatch = Partial<Pick<AuthFileFieldsPatch, XaiAuthFileField>>;

export type AuthFileFieldsPatchResponse = { status: string };

export type AuthFileBatchFailure = {
  name: string;
  status?: number;
  error: string;
  error_category?: string;
};

export type AuthFileFieldsBatchResult = {
  status: string;
  matched: number;
  updated: number;
  files: string[];
  failed: AuthFileBatchFailure[];
};

export type AuthFileArchiveRequest = { names: string[] } | { all: true };

export type AuthFileArchiveResult = {
  blob: Blob;
  filename: string;
};

export type AuthCooldownClearAllResult = {
  status: string;
  total: number;
  updated: number;
};

export type AuthCooldownClearSelectedItem = {
  credential_revision?: string;
  name?: string;
  id?: string;
  models?: string[];
};

export type AuthCooldownClearSelectedRequest =
  | { names: string[] }
  | { items: AuthCooldownClearSelectedItem[] };

export type AuthCooldownClearSelectedResult = {
  status: string;
  matched: number;
  updated: number;
  missing: string[];
};

export type AuthFilesListParams = {
  source?: 'all' | 'file' | 'api';
  includeConfig?: boolean;
  page: number;
  pageSize: number;
  provider?: string;
  plan?: string;
  priority?: string;
  recoveryState?: string;
  problemOnly?: boolean;
  enabledOnly?: boolean;
  disabledOnly?: boolean;
  search?: string;
  sort?: string;
};

export type AuthFileBatchUploadResponse = {
  status?: string;
  uploaded?: number;
  files?: unknown;
  failed?: unknown;
};

export type AuthFileBatchDeleteResponse = {
  status?: unknown;
  deleted?: unknown;
  files?: unknown;
  retained?: unknown;
  retained_files?: unknown;
  name?: unknown;
  dependent_count?: unknown;
  dependent_names?: unknown;
  failed?: unknown;
};

export type AuthFileFieldsBatchResponse = {
  status?: unknown;
  matched?: unknown;
  updated?: unknown;
  files?: unknown;
  failed?: unknown;
};

export type AuthCooldownClearAllResponse = {
  status?: string;
  total?: unknown;
  updated?: unknown;
};

export type AuthCooldownClearSelectedResponse = {
  status?: string;
  matched?: unknown;
  updated?: unknown;
  missing?: unknown;
};

export type AuthFileBatchUploadResult = {
  status: string;
  uploaded: number;
  files: string[];
  failed: AuthFileBatchFailure[];
};

export type AuthFileDependencyAction = 'retain' | 'cascade';

export type AuthFileRetainedResult = {
  name: string;
  dependentCount: number;
  dependentNames: string[];
};

export type AuthFileBatchDeleteResult = {
  status: string;
  deleted: number;
  files: string[];
  retained: number;
  retainedFiles: AuthFileRetainedResult[];
  failed: AuthFileBatchFailure[];
};

export type AuthFileRestoreResult = {
  status: string;
  name: string;
  disabled: boolean;
};

export type RawCodexPlanTypeRefreshSummary = Partial<
  Record<keyof CodexPlanTypeRefreshSummary, unknown>
>;

export type RawCodexPlanTypeRefreshResult = Record<string, unknown>;

export type RawCodexPlanTypeRefreshTask = Record<string, unknown>;
