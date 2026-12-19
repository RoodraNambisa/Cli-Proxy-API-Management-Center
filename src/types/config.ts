import type { CodexIdentityOverride } from './codexIdentity';
import type { QueueSettings } from '@/features/traffic/types';
/**
 * 配置相关类型定义
 * 与基线 /config 返回结构保持一致（内部使用驼峰形式）
 */

import type { GeminiKeyConfig, ProviderKeyConfig, OpenAIProviderConfig } from './provider';
import type { OAuthRequestScopedErrors } from './requestScopedErrors';
import type { CodexLiveMediaConfig } from './codexLiveMedia';

export interface QuotaExceededConfig {
  antigravityCredits?: boolean;
}

export type FixedErrorCooldownScope = 'model' | 'auth';

export interface FixedErrorCooldownConfig {
  statusCode?: number;
  messageContains?: string;
  cooldownSeconds?: number;
  scope?: FixedErrorCooldownScope | string;
}

export interface NonRetryableErrorConfig {
  statusCode?: number;
  type?: string;
  code?: string;
  messageContains?: string;
}

export interface ErrorResponseRewriteConfig {
  sources?: string[];
  authPriorities?: number[];
  statusCode?: number;
  messageContains?: string;
  responseStatusCode?: number;
  responseBody?: Record<string, unknown>;
}

export interface AuthModelExclusionConfig {
  providers?: string[];
  models?: string[];
  priorities?: number[];
  keywordContains?: string[];
  disableImageGeneration?: boolean;
  disableImageGenerationPriorities?: number[];
}

export type DisabledImageGenerationToolAction = 'remove' | 'error';

export interface DisabledImageGenerationToolErrorConfig {
  statusCode?: number;
  message?: string;
  type?: string;
  code?: string;
}

export interface RequestBodyReleaseConfig {
  enable: boolean;
  logOnly: boolean;
  afterSeconds: number;
  minBodyBytes: number;
}

export const COOLDOWN_STATUS_PATH = 'routing.cooldown.status-code';

export function validCooldownStatusCode(value: unknown): value is number {
  return (
    value === 0 ||
    (typeof value === 'number' && Number.isInteger(value) && value >= 400 && value <= 599)
  );
}

export function normalizeCooldownStatusCode(value: unknown): number {
  if (!validCooldownStatusCode(value)) {
    throw new Error(COOLDOWN_STATUS_PATH + ' must be 0 or an integer from 400 to 599');
  }
  return value;
}

export type RoutingStrategy = 'round-robin' | 'fill-first' | 'random' | 'weighted-round-robin';

export interface RoutingSubscriptionOverrideConfig {
  credentials?: string[];
  providers?: string[];
  planTypes: string[];
  perAuthRequestLimit?: number | null;
  perAuthRequestWindowMinutes?: number | null;
}

export interface RoutingPriorityOverrideConfig {
  serviceTierPolicy?: import('@/utils/serviceTierPolicy').TierPolicy;
  codex?: CodexIdentityOverride;
  priority: number;
  strategy?: RoutingStrategy | string;
  maxRetryCredentials?: number | null;
  fillFirstRange?: number | null;
  fillFirstPerAuthRpm?: number | null;
  perAuthRequestLimit?: number | null;
  perAuthRequestWindowMinutes?: number | null;
  subscriptionOverrides?: RoutingSubscriptionOverrideConfig[];
}

export interface RequestBodyAuditErrorConfig {
  statusCode?: number;
  message?: string;
  type?: string;
  code?: string;
}

export interface RequestBodyAuditConfig {
  enable?: boolean;
  keywords?: string[];
  keywordsBase64?: string[];
  caseSensitive?: boolean;
  maxBodyBytes?: number;
  rejectOversize?: boolean;
  error?: RequestBodyAuditErrorConfig;
}

export interface AuthMaintenanceConfig {
  enable?: boolean;
  scanIntervalSeconds?: number;
  deleteIntervalSeconds?: number;
  deleteStatusCodes?: number[];
  deleteQuotaExceeded?: boolean;
  quotaStrikeThreshold?: number;
  disableQuotaExceeded?: boolean;
  disableQuotaStrikeThreshold?: number;
}

export interface NativeImageEndpointConfig {
  enabled?: boolean;
  models?: string[];
  paramRules?: string[];
  unsupportedModelStatusCode?: number;
  unsupportedModelMessage?: string;
}

export interface NativeImagesConfig {
  generations?: NativeImageEndpointConfig;
  edits?: NativeImageEndpointConfig;
}

export interface ImagesConfig {
  codexRequestTimeoutSeconds?: number;
  codexModel?: string;
  imageModel?: string;
  imageModels?: string[];
  enableFreePlanImageModel?: boolean;
  enableNAggregation?: boolean;
  enableStreamFlush?: boolean;
  unsupportedStatusCode?: number;
  overrideUnsupportedParams?: boolean;
  overrideResponseFormatUrl?: boolean;
  responseFormatUrlDataUrl?: boolean;
  overrideTransparentBackground?: boolean;
  overrideInputFidelity?: boolean;
  streamFlushIntervalMs?: number;
  streamFlushMinBytes?: number;
  chatgptWeb?: {
    requestTimeoutSeconds?: number;
    bootstrapTimeoutSeconds?: number;
    bootstrapRetries?: number;
    imageModels?: string[];
    modelOutputFormats?: Record<string, string[]>;
    upstreamModel?: string;
    reasoningMode?: string;
    sanitizeErrorResponses?: boolean;
    autoCleanupLibraryOnFull?: boolean;
    normalizeMismatchedImageMime?: boolean;
    normalizeRemoteImageMime?: boolean;
    gifAllowAspectRatioMismatch?: boolean;
    gifAspectRatioMaxErrorPercent?: number;
    pollStallBreakerEnabled?: boolean;
    pollStallSeconds?: number;
  };
  native?: NativeImagesConfig;
}

export interface StreamingConfig {
  keepaliveSeconds?: number;
  bootstrapRetries?: number;
  enableStreamFlush?: boolean;
  streamFlushIntervalMs?: number;
  streamFlushMinBytes?: number;
  trustUpstreamSSE?: boolean;
}

export const CODEX_FINGERPRINT_MODES = ['off', 'device', 'session', 'full'] as const;

export type CodexFingerprintDefaultMode = (typeof CODEX_FINGERPRINT_MODES)[number];

export const DEFAULT_CODEX_FINGERPRINT_MODE: CodexFingerprintDefaultMode = 'device';

export const DEFAULT_CODEX_SESSION_IDENTITY_POOL_SIZE = 1;
export const MIN_CODEX_SESSION_IDENTITY_POOL_SIZE = 1;
export const MAX_CODEX_SESSION_IDENTITY_POOL_SIZE = 64;

export const normalizeCodexFingerprintMode = (value: unknown): CodexFingerprintDefaultMode => {
  if (typeof value !== 'string') return DEFAULT_CODEX_FINGERPRINT_MODE;
  const normalized = value.trim().toLowerCase();
  return CODEX_FINGERPRINT_MODES.includes(normalized as CodexFingerprintDefaultMode)
    ? (normalized as CodexFingerprintDefaultMode)
    : DEFAULT_CODEX_FINGERPRINT_MODE;
};

export const normalizeCodexSessionIdentityPoolSize = (value: unknown): number => {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  return Number.isSafeInteger(parsed) &&
    parsed >= MIN_CODEX_SESSION_IDENTITY_POOL_SIZE &&
    parsed <= MAX_CODEX_SESSION_IDENTITY_POOL_SIZE
    ? parsed
    : DEFAULT_CODEX_SESSION_IDENTITY_POOL_SIZE;
};

export interface CodexFingerprintConfig {
  ja3?: boolean;
  forceHTTP1?: boolean;
  imagesForceHTTP1?: boolean;
  sessionIdentityPoolSize?: number;
  defaultMode?: CodexFingerprintDefaultMode;
}

export interface CodexHeaderDefaultsConfig {
  userAgent?: string;
  betaFeatures?: string;
  originator?: string;
}

export const CODEX_TURN_STATE_POLICIES = [
  'passthrough',
  'guard-cross-account',
  'same-account-only',
  'strip',
] as const;

export type CodexTurnStatePolicy = (typeof CODEX_TURN_STATE_POLICIES)[number];

export const DEFAULT_CODEX_TURN_STATE_POLICY: CodexTurnStatePolicy = 'guard-cross-account';

export const normalizeCodexTurnStatePolicy = (value: unknown): CodexTurnStatePolicy => {
  if (typeof value !== 'string') return DEFAULT_CODEX_TURN_STATE_POLICY;
  const normalized = value.trim().toLowerCase();
  return CODEX_TURN_STATE_POLICIES.includes(normalized as CodexTurnStatePolicy)
    ? (normalized as CodexTurnStatePolicy)
    : DEFAULT_CODEX_TURN_STATE_POLICY;
};

export interface ClientApiKeyGroup {
  concurrencyLimit?: number; rpmLimit?: number; queue?: QueueSettings;
  allowCredentialTargeting?: boolean;
  credentialTargetRespectStatePolicy?: boolean;
  credentialTargetRespectRequestLimit?: boolean;
  credentialTargetResponseModelRewrite?: boolean;
  credentialTargetResponseGuard?: boolean;
  apiKey: string;
  name?: string;
  providers: string[];
  allowedPriorities?: number[];
  excludedPriorities?: number[];
}

export type CodexRequestCompression = 'off' | 'zstd';

export interface CodexConfig {
  baseUrl?: string;
  allowClientServiceTier?: boolean;
  serviceTierRules?: Array<{ models: string[]; tiers: string[]; default: string }>;
  upstreamRequestCompression?: CodexRequestCompression;
  autoCookie?: boolean;
  autoCookieOverride?: boolean;
  liveEnabled?: boolean;
  liveMediaRelay?: CodexLiveMediaConfig;
  optimizeMultiAgentV2?: boolean;
  // Preserve client cache keys and Session IDs at the final outbound stage.
  passthroughPromptCacheKey?: boolean;
  streamBootstrapBuffering?: boolean;
  streamBootstrapTimeout?: string;
  responseSteering?: boolean;
  estimateClaudeInputTokens?: boolean;
  observeQuota?: boolean;
  orphanDelegationCompatibility?: boolean;
  identityConfuse?: boolean;
  identityConfuseRequireSessionAffinity?: boolean;
  identityConfuseRestoreResponse?: boolean;
  spoofSessionIdentity?: boolean;
  turnStatePolicy?: CodexTurnStatePolicy;
  enforceSoftwareIdentity?: boolean;
}

export interface RemoteManagementConfig {
  allowRemote?: boolean;
  secretKey?: string;
  disableControlPanel?: boolean;
  accessPath?: string;
  panelGithubRepository?: string;
  authFilesPagination?: {
    enabled?: boolean;
  };
  liveLogs?: {
    enabled?: boolean;
  };
  diagnostics?: {
    detailLevel?: 'safe' | 'full' | string;
  };
}

export interface PprofManagementConfig {
  profiles?: string[];
  formats?: string[];
  goToolAvailable?: boolean;
  graphvizAvailable?: boolean;
  maxSeconds?: number;
}

export interface PprofConfig {
  enable?: boolean;
  addr?: string;
  management?: PprofManagementConfig;
}

export const CODEX_CUSTOM_MODEL_GROUPS = ['free', 'plus', 'pro', 'team', 'business', 'go'] as const;

export type CodexCustomModelGroup = (typeof CODEX_CUSTOM_MODEL_GROUPS)[number];

export interface CodexCustomModelConfig {
  id: string;
  displayName?: string;
  groups: CodexCustomModelGroup[];
}

export interface Config {
  managementUIReadFailed?: boolean;
  runtimeRole?: 'proxy' | 'sentinel-solver';
  sentinelSolver?: import('./sentinelCompute').SentinelSolverConfig;
  xai?: Record<string, unknown>;
  debug?: boolean;
  proxyUrl?: string;
  requestRetry?: number;
  maxRetryCredentials?: number;
  maxRetryInterval?: number;
  noCooldownStatusCodes?: number[];
  fixedErrorCooldowns?: FixedErrorCooldownConfig[];
  errorResponseRewrites?: ErrorResponseRewriteConfig[];
  nonRetryableErrors?: NonRetryableErrorConfig[];
  oauthRequestScopedErrors?: OAuthRequestScopedErrors;
  authModelExclusions?: AuthModelExclusionConfig[];
  disabledImageGenerationToolFallback?: boolean;
  disabledImageGenerationToolAction?: DisabledImageGenerationToolAction | string;
  disabledImageGenerationToolError?: DisabledImageGenerationToolErrorConfig;
  quotaExceeded?: QuotaExceededConfig;
  usageStatisticsEnabled?: boolean;
  usageStatisticsMemoryMaxDetails?: number;
  usageStatisticsMemoryRetentionDays?: number;
  usageStatisticsPersistenceEnabled?: boolean;
  usageStatisticsPersistIntervalSeconds?: number;
  usageStatisticsDetailRetentionDays?: number;
  usageStatisticsMaxStorageMegabytes?: number;
  commercialMode?: boolean;
  commercialModeActive?: boolean;
  logManagementV2Supported?: boolean;
  requestLog?: boolean;
  requestErrorLog?: boolean;
  errorLogsMaxFiles?: number;
  requestLogRetention?: { maxTotalSizeMb: number; days: number };
  requestBodyRelease?: RequestBodyReleaseConfig;
  requestBodyAudit?: RequestBodyAuditConfig;
  loggingToFile?: boolean;
  logsMaxTotalSizeMb?: number;
  logsRetentionDays?: number;
  wsAuth?: boolean;
  forceModelPrefix?: boolean;
  remoteManagement?: RemoteManagementConfig;
  codex?: CodexConfig;
  multimedia?: { codexVideo: boolean; liveSessions: boolean };
  codexFingerprint?: CodexFingerprintConfig;
  codexHeaderDefaults?: CodexHeaderDefaultsConfig;
  pprof?: PprofConfig;
  authMaintenance?: AuthMaintenanceConfig;
  images?: ImagesConfig;
  streaming?: StreamingConfig;
  routingStrategy?: string;
  routingCooldownStatusCode?: number;
  routingFillFirstRange?: number;
  routingFillFirstPerAuthRpm?: number;
  routingPerAuthRequestLimit?: number;
  routingPerAuthRequestWindowMinutes?: number;
  routingPriorityOverrides?: RoutingPriorityOverrideConfig[];
  routingSessionAffinity?: boolean;
  routingSessionAffinityUseHistory?: boolean;
  routingSessionAffinityAcrossPriorities?: boolean;
  routingSessionAffinitySubagents?: boolean;
  routingSessionAffinityLCP?: boolean;
  routingSessionAffinityFailover?: boolean;
  routingSessionAffinityTTL?: string;
  apiKeys?: string[];
  apiKeyGroups?: ClientApiKeyGroup[];
  geminiApiKeys?: GeminiKeyConfig[];
  interactionsApiKeys?: GeminiKeyConfig[];
  codexApiKeys?: ProviderKeyConfig[];
  xaiApiKeys?: ProviderKeyConfig[];
  claudeApiKeys?: ProviderKeyConfig[];
  vertexApiKeys?: ProviderKeyConfig[];
  openaiCompatibility?: OpenAIProviderConfig[];
  oauthExcludedModels?: Record<string, string[]>;
  codexCustomModels?: CodexCustomModelConfig[];
  raw?: Record<string, unknown>;
}

export type RawConfigSection =
  | 'management-ui'
  | 'debug'
  | 'proxy-url'
  | 'request-retry'
  | 'max-retry-credentials'
  | 'max-retry-interval'
  | 'no-cooldown-status-codes'
  | 'fixed-error-cooldowns'
  | 'error-response-rewrites'
  | 'oauth-request-scoped-errors'
  | 'quota-exceeded'
  | 'usage-statistics-enabled'
  | 'usage-statistics-memory-max-details'
  | 'usage-statistics-memory-retention-days'
  | 'usage-statistics-persistence-enabled'
  | 'usage-statistics-persist-interval-seconds'
  | 'usage-statistics-detail-retention-days'
  | 'usage-statistics-max-storage-megabytes'
  | 'request-log'
  | 'request-body-release'
  | 'request-body-audit'
  | 'logging-to-file'
  | 'logs-max-total-size-mb'
  | 'logs-retention-days'
  | 'ws-auth'
  | 'force-model-prefix'
  | 'remote-management'
  | 'codex'
  | 'codex-fingerprint'
  | 'codex-header-defaults'
  | 'pprof'
  | 'auth-maintenance'
  | 'images'
  | 'streaming'
  | 'routing/strategy'
  | 'routing/fill-first-range'
  | 'routing/fill-first-per-auth-rpm'
  | 'routing/per-auth-request-limit'
  | 'routing/per-auth-request-window-minutes'
  | 'routing/priority-overrides'
  | 'routing/session-affinity'
  | 'routing/session-affinity-use-history'
  | 'routing/session-affinity-across-priorities'
  | 'routing/session-affinity-subagents'
  | 'routing/session-affinity-lcp'
  | 'routing/session-affinity-failover'
  | 'routing/session-affinity-ttl'
  | 'api-keys'
  | 'gemini-api-key'
  | 'interactions-api-key'
  | 'codex-api-key'
  | 'xai-api-key'
  | 'claude-api-key'
  | 'vertex-api-key'
  | 'openai-compatibility'
  | 'oauth-excluded-models'
  | 'codex-custom-models';

export interface ConfigCache {
  data: Config;
  timestamp: number;
}
