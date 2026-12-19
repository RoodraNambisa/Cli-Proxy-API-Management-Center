import { defaultStorage, storageFields } from '@/features/config/observabilityDefaults';
import {
  readCaptureValues,
  type CaptureField,
  type CaptureValues,
} from '@/features/config/document/requestCapture';
import { usageMemoryMaxDetails, usageMemoryRetentionDays } from '@/features/config/usageMemory';
import type { ReplacementRule } from '@/utils/payloadReplace';
import { defaultClientTools, type CodexClientTools } from '@/utils/codexClientTools';
import { defaultNetwork, type NetworkSettings } from '@/features/network/settings';
import type { CodexIdentityOverride } from './codexIdentity';
import type { RoutingAdmission, QueueSettings } from '@/features/traffic/types';
import type { CodexServiceTierRule } from '@/utils/codexServiceTiers';
import {timeContextDefaults, type TimeContext} from '@/features/proxyIp/settings';
import { readResponseGuard, type CodexResponseGuard } from '@/utils/codexResponseGuard';
import { DEFAULT_CODEX_STATE, type CodexStateOverride } from '@/utils/codexStateOverride';
import { DEFAULT_CODEX_QUOTA_AUTO_DISABLE, type CodexQuotaAutoDisableConfig } from '@/utils/codexQuotaAutoDisable';
import { DEFAULT_GROK_CONFIG, type GrokVisualConfig } from './grok';
import { DEFAULT_RESPONSE_MODEL_REWRITE, type ResponseModelRewriteConfig } from '@/utils/responseModelRewrite';
import type {
  CodexCustomModelGroup,
  CodexFingerprintDefaultMode,
  CodexRequestCompression,
  CodexTurnStatePolicy,
} from './config';
import type { OAuthRequestScopedErrors } from './requestScopedErrors';
import { DEFAULT_CODEX_LIVE_MEDIA, type CodexLiveMediaVisualConfig, type CodexLiveMediaValidationCode } from './codexLiveMedia';
import {
  DEFAULT_CODEX_FINGERPRINT_MODE,
  DEFAULT_CODEX_SESSION_IDENTITY_POOL_SIZE,
  DEFAULT_CODEX_TURN_STATE_POLICY,
} from './config';

export type PayloadParamValueType = 'string' | 'number' | 'boolean' | 'json';
export type PayloadParamValidationErrorCode =
  | 'payload_invalid_number'
  | 'payload_invalid_boolean'
  | 'payload_invalid_json';

export type VisualConfigFieldPath =
  | CaptureField
  | 'videoBindingTTL'
  | 'network'
  | 'codexBaseUrl'
  | 'codexStreamBootstrapTimeout'
  | 'codexClientTools.cacheTTL'
  | 'codexClientTools.cacheLimit'
  | 'codexServiceTierRules'
  | 'port'
  | 'rmAccessPath'
  | 'errorLogsMaxFiles'
  | 'requestLogRetentionMaxTotalSizeMb'
  | 'requestLogRetentionDays'
  | 'logsMaxTotalSizeMb'
  | 'logsRetentionDays'
  | 'usageStatisticsMemoryMaxDetails'
  | 'usageStatisticsMemoryRetentionDays'
  | 'usageStatisticsPersistIntervalSeconds'
  | 'usageStatisticsDetailRetentionDays'
  | 'usageStatisticsMaxStorageMegabytes'
  | 'requestRetry'
  | 'maxRetryCredentials'
  | 'maxRetryInterval'
  | 'routingCooldownStatusCode'
  | 'codexFingerprintSessionIdentityPoolSize'
  | 'cooldownSeconds'
  | 'noCooldownStatusCodes'
  | 'chatgptWebAutoDeleteDeadPriorities'
  | 'chatgptWebAutoReloginWorkers'
  | 'chatgptWebAutoReloginQueueSize'
  | 'chatgptWebManualReloginConcurrency'
  | 'chatgptWebStrictSize'
  | 'chatgptWebGIFAllowAspectRatioMismatch'
  | 'chatgptWebGIFAspectRatioMaxErrorPercent'
  | 'chatgptWebAspectRatioMaxErrorPercent'
  | 'chatgptWebMaxResizeEdgePixels'
  | 'chatgptWebResizeToRequestedSize'
  | 'chatgptWebResizeFilter'
  | 'chatgptWebMaxImageResponseMegabytes'
  | 'chatgptWebMaxN'
  | 'chatgptWebNAggregationConcurrency'
  | 'chatgptWebNAggregationMaxRetries'
  | 'chatgptWebNAggregationReturnPartial'
  | 'chatgptWebImageMaxInFlight'
  | 'chatgptWebImageAdmissionQueueSize'
  | 'chatgptWebImageAdmissionWaitMilliseconds'
  | 'chatgptWebImageMaxFinalizers'
  | 'chatgptWebImageCompletionReserveMegabytes'
  | 'chatgptWebImageMemoryCapacityMegabytes'
  | 'chatgptWebImagePollConcurrency'
  | 'chatgptWebImagePollStallSeconds'
  | 'chatgptWebImageRequestTimeoutSeconds'
  | 'chatgptWebImageBootstrapTimeoutSeconds'
  | 'chatgptWebImageBootstrapRetries'
  | 'images.codexRequestTimeoutSeconds'
  | 'chatgptWebImageMemoryFinalizerConcurrency'
  | 'routingFillFirstRange'
  | 'routingFillFirstPerAuthRpm'
  | 'routingAdmission'
  | 'trafficVisibility'
  | 'credentialUsageCost'
  | 'routingPerAuthRequestLimit'
  | 'routingPerAuthRequestWindowMinutes'
  | 'fixedErrorCooldowns'
  | 'errorResponseRewrites'
  | 'responseModelRewrite'
  | 'codexQuotaAutoDisable'
  | 'codexTimeContext'
  | 'codexAutoCookie'
  | 'codexAutoCookieOverride'
  | 'codexStateOverride'
  | 'codexResponseGuard'
  | 'nonRetryableErrors'
  | 'oauthSettings'
  | 'oauthRequestScopedErrors'
  | 'authModelExclusions'
  | 'disabledImageGenerationToolError.statusCode'
  | 'routingPriorityOverrides'
  | 'authMaintenance.scanIntervalSeconds'
  | 'authMaintenance.deleteIntervalSeconds'
  | 'authMaintenance.deleteStatusCodes'
  | 'authMaintenance.quotaStrikeThreshold'
  | 'authMaintenance.disableQuotaStrikeThreshold'
  | 'images.unsupportedStatusCode'
  | 'images.streamFlushIntervalMs'
  | 'images.streamFlushMinBytes'
  | 'images.native.generations.unsupportedModelStatusCode'
  | 'images.native.edits.unsupportedModelStatusCode'
  | 'streaming.keepaliveSeconds'
  | 'streaming.bootstrapRetries'
  | 'streaming.streamFlushIntervalMs'
  | 'streaming.streamFlushMinBytes'
  | 'streaming.nonstreamKeepaliveInterval';

export type VisualConfigValidationErrorCode =
  | 'request_capture_range'
  | 'video_binding_ttl'
  | 'network_settings_invalid'
  | 'image_output_formats'
  | 'image_usage_profiles'
  | 'codex_time_context'
  | 'codex_base_url'
  | 'codex_stream_bootstrap_timeout'
  | 'codex_identity_user_agent'
  | 'codex_cache_duration'
  | 'codex_cache_limit'
  | 'codex_service_tiers'
  | CodexLiveMediaValidationCode
  | 'port_range'
  | 'management_access_path'
  | 'http_status_range'
  | 'oauth_settings'
  | 'non_negative_integer'
  | 'positive_integer'
  | 'http_status_code'
  | 'integer'
  | 'priority_duplicate'
  | 'routing_subscription_plan_required'
  | 'routing_subscription_limit_required'
  | 'routing_subscription_overlap'
  | 'routing_credentials_invalid'
  | 'fill_first_controls_conflict'
  | 'fixed_error_cooldown_match_required'
  | 'non_retryable_error_match_required'
  | 'request_scoped_error_action'
  | 'request_scoped_error_match_required'
  | 'error_response_rewrite_match_required'
  | 'error_response_rewrite_result_required'
  | 'grok_headers'
  | 'grok_parameter'
  | 'grok_upstream_mode'
  | 'grok_chat_mode'
  | 'grok_image_tool_policy'
  | 'grok_model_routing'
  | 'json_object'
  | 'auth_model_exclusion_models_required'
  | 'auth_model_exclusion_match_required'
  | 'auth_model_exclusion_image_priorities_required'
  | 'auth_model_exclusion_image_priorities_outside'
  | 'integer_list'
  | 'codex_quota_auto_disable'
  | 'codex_auto_cookie_conflict'
  | 'codex_state_override'
  | 'codex_response_guard'
  | 'http_status_list'
  | 'codex_custom_model_id_required'
  | 'codex_custom_model_id_duplicate'
  | 'codex_custom_model_groups_required'
  | 'number_range_0_10'
  | 'integer_range_1_3840'
  | 'integer_range_1_256'
  | 'integer_range_1_64'
  | 'integer_range_1_1000000'
  | 'integer_range_1_10'
  | 'integer_range_0_512'
  | 'integer_range_30_3600'
  | 'integer_range_0_2147483647'
  | 'integer_range_0_36500'
  | 'integer_range_0_86400'
  | 'integer_range_0_3600'
  | 'integer_range_0_5'
  | 'integer_range_0_3'
  | 'integer_range_0_9223372036'
  | 'strict_size_requires_aspect_adaptation'
  | 'resize_requires_aspect_adaptation'
  | 'resize_filter'
  | 'image_reasoning_mode'
  | 'image_instant_requires_auto';

export type VisualConfigValidationErrors = Partial<
  Record<VisualConfigFieldPath | string, VisualConfigValidationErrorCode>
>;

export type PayloadParamEntry = {
  id: string;
  path: string;
  valueType: PayloadParamValueType;
  value: string;
};

export type PayloadModelEntry = {
  fromProtocol?: string;
  id: string;
  name: string;
  protocol?: string;
};

export type PayloadRule = {
  id: string;
  models: PayloadModelEntry[];
  params: PayloadParamEntry[];
};

export type PayloadFilterRule = {
  id: string;
  models: PayloadModelEntry[];
  params: string[];
};

export interface StreamingConfig {
  keepaliveSeconds: string;
  bootstrapRetries: string;
  enableStreamFlush: boolean;
  streamFlushIntervalMs: string;
  streamFlushMinBytes: string;
  trustUpstreamSSE: boolean;
  nonstreamKeepaliveInterval: string;
}

export interface AuthMaintenanceVisualConfig {
  enable: boolean;
  scanIntervalSeconds: string;
  deleteIntervalSeconds: string;
  deleteStatusCodes: string;
  deleteQuotaExceeded: boolean;
  quotaStrikeThreshold: string;
  disableQuotaExceeded: boolean;
  disableQuotaStrikeThreshold: string;
}

export interface NativeImageEndpointVisualConfig {
  enabled: boolean;
  models: string[];
  paramRules: string[];
  unsupportedModelStatusCode: string;
  unsupportedModelMessage: string;
}

export interface NativeImagesVisualConfig {
  generations: NativeImageEndpointVisualConfig;
  edits: NativeImageEndpointVisualConfig;
}

export interface ImagesVisualConfig {
  codexRequestTimeoutSeconds: string;
  codexModel: string;
  imageModel: string;
  imageModels: string[];
  enableFreePlanImageModel: boolean;
  enableNAggregation: boolean;
  enableStreamFlush: boolean;
  overrideResponseFormatUrl: boolean;
  responseFormatUrlDataUrl: boolean;
  overrideTransparentBackground: boolean;
  overrideInputFidelity: boolean;
  unsupportedStatusCode: string;
  streamFlushIntervalMs: string;
  streamFlushMinBytes: string;
  native: NativeImagesVisualConfig;
}

export interface CodexCustomModelVisualEntry {
  clientId: string;
  id: string;
  displayName: string;
  groups: CodexCustomModelGroup[];
}

export type FixedErrorCooldownScope = 'model' | 'auth';

export interface FixedErrorCooldownVisualEntry {
  clientId: string;
  statusCode: string;
  messageContains: string;
  cooldownSeconds: string;
  scope: FixedErrorCooldownScope;
}

export interface NonRetryableErrorVisualEntry {
  clientId: string;
  statusCode: string;
  type: string;
  code: string;
  messageContains: string;
}

export interface ErrorResponseRewriteVisualEntry {
  clientId: string;
  sources: string[];
  authPriorities: string[];
  statusCode: string;
  messageContains: string;
  responseStatusCode: string;
  responseBodyEnabled: boolean;
  responseBody: string;
}

export interface AuthModelExclusionVisualEntry {
  clientId: string;
  sourceIndex?: number;
  providers: string[];
  models: string[];
  priorities: string[];
  keywordContains: string[];
  disableImageGeneration: boolean;
  disableImageGenerationScope?: 'all' | 'selected';
  disableImageGenerationPriorities?: string[];
}

export type DisabledImageGenerationToolAction = 'remove' | 'error';

export interface DisabledImageGenerationToolErrorVisualConfig {
  statusCode: string;
  message: string;
  type: string;
  code: string;
}

export type RoutingPriorityOverrideStrategy = '' | 'round-robin' | 'fill-first' | 'random' | 'weighted-round-robin';

export interface RoutingSubscriptionOverrideVisualEntry {
  credentials?: string[];
  clientId: string;
  providers: string[];
  planTypes: string[];
  perAuthConcurrency?: string;
  perAuthRequestLimit: string;
  perAuthRequestWindowMinutes: string;
}

export interface RoutingPriorityOverrideVisualEntry {
  serviceTierPolicy?: import('@/utils/serviceTierPolicy').TierPolicy;
  sessionAffinityCapacitySpillover?: boolean;
  codex?: CodexIdentityOverride;
  queue?: QueueSettings;
  clientId: string;
  priority: string;
  strategy: RoutingPriorityOverrideStrategy;
  maxRetryCredentials: string;
  fillFirstRange: string;
  fillFirstPerAuthRpm: string;
  perAuthConcurrency?: string;
  perAuthRequestLimit: string;
  perAuthRequestWindowMinutes: string;
  subscriptionOverrides: RoutingSubscriptionOverrideVisualEntry[];
}

export type CodexCustomModelValidationErrors = Record<
  string,
  {
    id?: Extract<
      VisualConfigValidationErrorCode,
      'codex_custom_model_id_required' | 'codex_custom_model_id_duplicate'
    >;
    groups?: Extract<VisualConfigValidationErrorCode, 'codex_custom_model_groups_required'>;
  }
>;

export type VisualConfigValues = CaptureValues & {
  videoBindingTTL: string;
  network:NetworkSettings;
  grok: GrokVisualConfig;
  host: string;
  port: string;
  tlsEnable: boolean;
  tlsCert: string;
  tlsKey: string;
  rmAllowRemote: boolean;
  rmSecretKey: string;
  rmDisableControlPanel: boolean;
  rmAuthFilesPagination: boolean;
  rmLiveLogs: boolean;
  rmDiagnosticsDetailLevel: 'safe' | 'full';
  rmAccessPath: string;
  rmPanelRepo: string;
  authDir: string;
  apiKeysText: string;
  apiKeyNames: Record<string, string>;
  codexCustomModels: CodexCustomModelVisualEntry[];
  debug: boolean;
  commercialMode: boolean;
  loggingToFile: boolean;
  requestLog: boolean;
  requestErrorLog: boolean;
  errorLogsMaxFiles: string;
  requestLogRetentionMaxTotalSizeMb: string;
  requestLogRetentionDays: string;
  logsMaxTotalSizeMb: string;
  logsRetentionDays: string;
  usageStatisticsEnabled: boolean;
  usageStatisticsMemoryMaxDetails: string;
  usageStatisticsMemoryRetentionDays: string;
  usageCorrelationIdMode: 'masked' | 'raw' | 'off';
  usageStatisticsPersistenceEnabled: boolean;
  usageStatisticsPersistIntervalSeconds: string;
  usageStatisticsDetailRetentionDays: string;
  usageStatisticsMaxStorageMegabytes: string;
  pprofEnable: boolean;
  pprofAddr: string;
  proxyUrl: string;
  forceModelPrefix: boolean;
  codexIdentityConfuse: boolean;
  codexIdentityConfuseRequireSessionAffinity: boolean;
  codexIdentityConfuseRestoreResponse: boolean;
  modelCatalogSource: string;
  codexCatalogSource: string;
  devinCatalogSource: string;
  codexBaseUrl: string;
  codexAllowClientServiceTier: boolean;
  codexServiceTierRules: CodexServiceTierRule[];
  codexUpstreamRequestCompression: CodexRequestCompression;
  codexLiveEnabled: boolean;
  multimediaCodexVideo: boolean;
  multimediaLiveSessions: boolean;
  codexLiveMediaRelay: CodexLiveMediaVisualConfig;
  codexPassthroughPromptCacheKey: boolean;
  codexStreamBootstrapBuffering: boolean;
  codexStreamBootstrapTimeout: string;
  codexResponseSteering: boolean;
  codexEstimateClaudeInputTokens: boolean;
  codexObserveQuota: boolean;
  codexQuotaAutoDisable: CodexQuotaAutoDisableConfig;
  codexTimeContext: TimeContext;
  codexAutoCookie: boolean;
  codexAutoCookieOverride: boolean;
  codexStateOverride: CodexStateOverride;
  codexResponseGuard: CodexResponseGuard;
  codexOrphanDelegationCompatibility: boolean;
  codexClientTools: CodexClientTools;
  codexOptimizeMultiAgentV2: boolean;
  codexSpoofSessionIdentity: boolean;
  codexTurnStatePolicy: CodexTurnStatePolicy;
  codexEnforceSoftwareIdentity: boolean;
  codexFingerprintJA3: boolean;
  codexFingerprintForceHTTP1: boolean;
  codexFingerprintImagesForceHTTP1: boolean;
  codexFingerprintSessionIdentityPoolSize: string;
  codexFingerprintDefaultMode: CodexFingerprintDefaultMode;
  codexHeaderDefaultsUserAgent: string;
  codexHeaderDefaultsBetaFeatures: string;
  codexHeaderDefaultsOriginator: string;
  chatgptWebAutoRelogin: boolean;
  chatgptWebAutoReloginWorkers: string;
  chatgptWebAutoReloginQueueSize: string;
  chatgptWebManualReloginConcurrency: string;
  chatgptWebApi798AutoLoginEnabled: boolean;
  chatgptWebSessionCookieRefreshOnTokenFailure: boolean;
  chatgptWebTLSTrustAnchorsEnabled: boolean;
  chatgptWebForceSessionRefreshOnImport: boolean;
  chatgptWebAutoDeleteDeadAuths: boolean;
  chatgptWebInvalidPasskeyResponseAsDead: boolean;
  chatgptWebAutoDeleteDeadPriorities: string[];
  chatgptWebImageUpstreamModel: string;
  chatgptWebImageReasoningMode: string;
  chatgptWebImageModels: string[];
  chatgptWebModelOutputFormats: Record<string, ('png' | 'jpeg' | 'webp' | 'gif')[]>;
  chatgptWebImageUsageProfile: import('@/features/chatgptWeb/imageUsageProfiles').ImageUsageMode;
  chatgptWebImageUsageModelProfiles: import('@/features/chatgptWeb/imageUsageProfiles').ImageUsageModelProfiles;
  chatgptWebIgnoreUnsupportedImageParams: boolean;
  chatgptWebSanitizeErrorResponses: boolean;
  chatgptWebAutoCleanupLibraryOnFull: boolean;
  chatgptWebNormalizeMismatchedImageMime: boolean;
  chatgptWebRemoteImageUrlEnabled: boolean;
  chatgptWebRemoteImageUrlDownloadMode: 'direct' | 'credential-proxy';
  chatgptWebNormalizeRemoteImageMime: boolean;
  chatgptWebAdaptSizeToAspectRatio: boolean;
  chatgptWebStrictSize: boolean;
  chatgptWebGIFAllowAspectRatioMismatch: boolean;
  chatgptWebGIFAspectRatioMaxErrorPercent: string;
  chatgptWebAspectRatioMaxErrorPercent: string;
  chatgptWebResizeToRequestedSize: boolean;
  chatgptWebResizeFilter: string;
  chatgptWebMaxResizeEdgePixels: string;
  chatgptWebMaxImageResponseMegabytes: string;
  chatgptWebMaxN: string;
  chatgptWebNAggregationConcurrency: string;
  chatgptWebNAggregationMaxRetries: string;
  chatgptWebNAggregationReturnPartial: boolean;
  chatgptWebImageMaxInFlight: string;
  chatgptWebImageAdmissionQueueSize: string;
  chatgptWebImageAdmissionWaitMilliseconds: string;
  chatgptWebImageMaxFinalizers: string;
  chatgptWebImageCompletionReserveMegabytes: string;
  chatgptWebImageMemoryCapacityMegabytes: string;
  chatgptWebImagePollConcurrency: string;
  chatgptWebImagePollStallBreakerEnabled: boolean;
  chatgptWebImagePollStallSeconds: string;
  chatgptWebImageRequestTimeoutSeconds: string;
  chatgptWebImageBootstrapTimeoutSeconds: string;
  chatgptWebImageBootstrapRetries: string;
  chatgptWebImageMemoryFinalizerConcurrency: string;
  requestRetry: string;
  maxRetryCredentials: string;
  maxRetryInterval: string;
  routingCooldownStatusCode: string;
  routingRebind: 'any' | 'quota' | 'never';
  routingNeverModels: string;
  cooldownPersist: boolean;
  cooldownSeconds: string;
  cooldownScopes: Record<string, boolean>;
  noCooldownStatusCodes: string;
  fixedErrorCooldowns: FixedErrorCooldownVisualEntry[];
  errorResponseRewrites: ErrorResponseRewriteVisualEntry[];
  responseModelRewrite: ResponseModelRewriteConfig;
  nonRetryableErrors: NonRetryableErrorVisualEntry[];
  oauthSettings: import('@/utils/oauthSettings').OAuthWindowRule[];
  oauthRequestScopedErrors: OAuthRequestScopedErrors;
  authModelExclusions: AuthModelExclusionVisualEntry[];
  disabledImageGenerationToolFallback: boolean;
  disabledImageGenerationToolAction: DisabledImageGenerationToolAction;
  disabledImageGenerationToolError: DisabledImageGenerationToolErrorVisualConfig;
  quotaAntigravityCredits: boolean;
  authMaintenance: AuthMaintenanceVisualConfig;
  images: ImagesVisualConfig;
  routingStrategy: 'round-robin' | 'fill-first' | 'random' | 'weighted-round-robin';
  routingFillFirstRange: string;
  routingFillFirstPerAuthRpm: string;
  routingAdmission?: RoutingAdmission;
  trafficVisibility?: import('@/features/traffic/visibility').TrafficVisibility;
  credentialUsageCost: boolean;
  routingPerAuthRequestLimit: string;
  routingPerAuthRequestWindowMinutes: string;
  routingPriorityOverrides: RoutingPriorityOverrideVisualEntry[];
  routingSessionAffinity: boolean;
  routingSessionAffinityUseHistory: boolean;
  routingSessionAffinityAcrossPriorities: boolean;
  routingServiceTierPolicy: import('@/utils/serviceTierPolicy').TierPolicy;
  routingSessionAffinityCapacitySpillover: boolean;
  routingSessionAffinitySubagents: boolean;
  routingSessionAffinityLCP: boolean;
  routingSessionAffinityFailover: boolean;
  routingSessionAffinityTTL: string;
  wsAuth: boolean;
  payloadDefaultRules: PayloadRule[];
  payloadDefaultRawRules: PayloadRule[];
  payloadOverrideRules: PayloadRule[];
  payloadOverrideRawRules: PayloadRule[];
  payloadReplaceRules: ReplacementRule[];
  payloadFilterRules: PayloadFilterRule[];
  streaming: StreamingConfig;
};

export const makeClientId = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

export const DEFAULT_VISUAL_VALUES: VisualConfigValues = {
  grok: DEFAULT_GROK_CONFIG,
  host: '',
  port: '',
  tlsEnable: false,
  tlsCert: '',
  tlsKey: '',
  rmAllowRemote: false,
  rmSecretKey: '',
  rmDisableControlPanel: false,
  rmAuthFilesPagination: false,
  rmLiveLogs: false,
  ...readCaptureValues(),
  rmDiagnosticsDetailLevel: 'safe',
  rmAccessPath: '',
  rmPanelRepo: '',
  authDir: '',
  apiKeysText: '',
  apiKeyNames: {},
  codexCustomModels: [],
  debug: false,
  commercialMode: false,
  loggingToFile: false,
  ...storageFields(defaultStorage),
  errorLogsMaxFiles: '10',
  usageStatisticsEnabled: false,
  usageStatisticsMemoryMaxDetails: String(usageMemoryMaxDetails.defaultValue),
  usageStatisticsMemoryRetentionDays: String(usageMemoryRetentionDays.defaultValue),
  usageCorrelationIdMode: 'masked',
  pprofEnable: false,
  pprofAddr: '',
  proxyUrl: '',
  forceModelPrefix: false,
  codexIdentityConfuse: false,
  codexIdentityConfuseRequireSessionAffinity: true,
  codexIdentityConfuseRestoreResponse: true,
  modelCatalogSource: '',
  codexCatalogSource: '',
  devinCatalogSource: '',
  codexBaseUrl: '',
  codexAllowClientServiceTier: false,
  codexServiceTierRules: [],
  videoBindingTTL: '3h',
  network: defaultNetwork,
  codexUpstreamRequestCompression: 'off',
  codexLiveEnabled: false,
  multimediaCodexVideo: false,
  multimediaLiveSessions: false,
  codexLiveMediaRelay: DEFAULT_CODEX_LIVE_MEDIA,
  codexPassthroughPromptCacheKey: false,
  codexStreamBootstrapBuffering: false,
  codexStreamBootstrapTimeout: '',
  codexResponseSteering: false,
  codexEstimateClaudeInputTokens: false,
  codexObserveQuota: false,
  codexQuotaAutoDisable: DEFAULT_CODEX_QUOTA_AUTO_DISABLE,
  codexTimeContext: timeContextDefaults,
  codexAutoCookie: false,
  codexAutoCookieOverride: true,
  codexStateOverride: DEFAULT_CODEX_STATE,
  codexResponseGuard: readResponseGuard(undefined),
  codexOrphanDelegationCompatibility: false,
  codexClientTools: defaultClientTools,
  codexOptimizeMultiAgentV2: false,
  codexSpoofSessionIdentity: false,
  codexTurnStatePolicy: DEFAULT_CODEX_TURN_STATE_POLICY,
  codexEnforceSoftwareIdentity: true,
  codexFingerprintJA3: false,
  codexFingerprintForceHTTP1: false,
  codexFingerprintImagesForceHTTP1: false,
  codexFingerprintSessionIdentityPoolSize: String(DEFAULT_CODEX_SESSION_IDENTITY_POOL_SIZE),
  codexFingerprintDefaultMode: DEFAULT_CODEX_FINGERPRINT_MODE,
  codexHeaderDefaultsUserAgent: '',
  codexHeaderDefaultsBetaFeatures: '',
  codexHeaderDefaultsOriginator: '',
  chatgptWebAutoRelogin: false,
  chatgptWebAutoReloginWorkers: '4',
  chatgptWebAutoReloginQueueSize: '4096',
  chatgptWebManualReloginConcurrency: '4',
  chatgptWebApi798AutoLoginEnabled: false,
  chatgptWebSessionCookieRefreshOnTokenFailure: false,
  chatgptWebTLSTrustAnchorsEnabled: true,
  chatgptWebForceSessionRefreshOnImport: true,
  chatgptWebAutoDeleteDeadAuths: false,
  chatgptWebInvalidPasskeyResponseAsDead: false,
  chatgptWebAutoDeleteDeadPriorities: [],
  chatgptWebImageUpstreamModel: 'auto',
  chatgptWebImageReasoningMode: 'auto',
  chatgptWebImageModels: [],
  chatgptWebModelOutputFormats: {},
  chatgptWebImageUsageProfile: 'by-model',
  chatgptWebImageUsageModelProfiles: {},
  chatgptWebIgnoreUnsupportedImageParams: false,
  chatgptWebSanitizeErrorResponses: false,
  chatgptWebAutoCleanupLibraryOnFull: false,
  chatgptWebNormalizeMismatchedImageMime: false,
  chatgptWebRemoteImageUrlEnabled: false,
  chatgptWebRemoteImageUrlDownloadMode: 'direct',
  chatgptWebNormalizeRemoteImageMime: true,
  chatgptWebAdaptSizeToAspectRatio: false,
  chatgptWebStrictSize: false,
  chatgptWebGIFAllowAspectRatioMismatch: false,
  chatgptWebGIFAspectRatioMaxErrorPercent: '',
  chatgptWebAspectRatioMaxErrorPercent: '1',
  chatgptWebResizeToRequestedSize: false,
  chatgptWebResizeFilter: 'catmull-rom',
  chatgptWebMaxResizeEdgePixels: '3840',
  chatgptWebMaxImageResponseMegabytes: '128',
  chatgptWebMaxN: '1',
  chatgptWebNAggregationConcurrency: '3',
  chatgptWebNAggregationMaxRetries: '1',
  chatgptWebNAggregationReturnPartial: false,
  chatgptWebImageMaxInFlight: '64',
  chatgptWebImageAdmissionQueueSize: '64',
  chatgptWebImageAdmissionWaitMilliseconds: '1000',
  chatgptWebImageMaxFinalizers: '8',
  chatgptWebImageCompletionReserveMegabytes: '1',
  chatgptWebImageMemoryCapacityMegabytes: '512',
  chatgptWebImagePollConcurrency: '64',
  chatgptWebImagePollStallBreakerEnabled: true,
  chatgptWebImagePollStallSeconds: '120',
  chatgptWebImageRequestTimeoutSeconds: '0',
  chatgptWebImageBootstrapTimeoutSeconds: '0',
  chatgptWebImageBootstrapRetries: '0',
  chatgptWebImageMemoryFinalizerConcurrency: '1',
  requestRetry: '',
  maxRetryCredentials: '',
  maxRetryInterval: '',
  routingCooldownStatusCode: '',
  routingRebind: 'any',
  routingNeverModels: '',
  cooldownPersist: false,
  cooldownSeconds: '0',
  cooldownScopes: {},
  noCooldownStatusCodes: '',
  fixedErrorCooldowns: [],
  errorResponseRewrites: [],
  responseModelRewrite: DEFAULT_RESPONSE_MODEL_REWRITE,
  oauthSettings: [],
  oauthRequestScopedErrors: {},
  nonRetryableErrors: [
    {
      clientId: 'default-non-retryable-invalid-value',
      statusCode: '400',
      type: 'image_generation_user_error',
      code: 'invalid_value',
      messageContains: '',
    },
    {
      clientId: 'default-non-retryable-moderation-blocked',
      statusCode: '400',
      type: 'image_generation_user_error',
      code: 'moderation_blocked',
      messageContains: '',
    },
  ],
  authModelExclusions: [],
  disabledImageGenerationToolFallback: false,
  disabledImageGenerationToolAction: 'remove',
  disabledImageGenerationToolError: {
    statusCode: '400',
    message: 'image_generation tool is disabled for this credential',
    type: 'image_generation_disabled',
    code: 'image_generation_disabled',
  },
  quotaAntigravityCredits: true,
  authMaintenance: {
    enable: false,
    scanIntervalSeconds: '30',
    deleteIntervalSeconds: '5',
    deleteStatusCodes: '401',
    deleteQuotaExceeded: false,
    quotaStrikeThreshold: '6',
    disableQuotaExceeded: false,
    disableQuotaStrikeThreshold: '6',
  },
  images: {
    codexModel: 'gpt-5.4',
    codexRequestTimeoutSeconds: '0',
    imageModel: 'gpt-image-2',
    imageModels: [],
    enableFreePlanImageModel: false,
    enableNAggregation: false,
    enableStreamFlush: true,
    overrideResponseFormatUrl: false,
    responseFormatUrlDataUrl: false,
    overrideTransparentBackground: false,
    overrideInputFidelity: false,
    unsupportedStatusCode: '400',
    streamFlushIntervalMs: '0',
    streamFlushMinBytes: '0',
    native: {
      generations: {
        enabled: false,
        models: [
          'gpt-image-2',
          'gpt-image-1.5',
          'gpt-image-2.5',
          'gpt-image-2.5-flare',
          'gpt-image-2.5-sunburst',
        ],
        paramRules: [],
        unsupportedModelStatusCode: '400',
        unsupportedModelMessage: 'Native image generation is not enabled for model {model}',
      },
      edits: {
        enabled: false,
        models: [
          'gpt-image-2',
          'gpt-image-1.5',
          'gpt-image-2.5',
          'gpt-image-2.5-flare',
          'gpt-image-2.5-sunburst',
        ],
        paramRules: [],
        unsupportedModelStatusCode: '400',
        unsupportedModelMessage: 'Native image edit is not enabled for model {model}',
      },
    },
  },
  routingStrategy: 'round-robin',
  routingFillFirstRange: '1',
  routingFillFirstPerAuthRpm: '0',
  credentialUsageCost: false,
  routingPerAuthRequestLimit: '0',
  routingPerAuthRequestWindowMinutes: '1',
  routingPriorityOverrides: [],
  routingSessionAffinity: false,
  routingSessionAffinityUseHistory: true,
  routingSessionAffinityAcrossPriorities: false,
  routingServiceTierPolicy: 'inherit',
  routingSessionAffinityCapacitySpillover: false,
  routingSessionAffinitySubagents: false,
  routingSessionAffinityLCP: false,
  routingSessionAffinityFailover: true,
  routingSessionAffinityTTL: '',
  wsAuth: false,
  payloadDefaultRules: [],
  payloadDefaultRawRules: [],
  payloadOverrideRules: [],
  payloadOverrideRawRules: [],
  payloadReplaceRules: [],
  payloadFilterRules: [],
  streaming: {
    keepaliveSeconds: '',
    bootstrapRetries: '',
    enableStreamFlush: false,
    streamFlushIntervalMs: '0',
    streamFlushMinBytes: '0',
    trustUpstreamSSE: false,
    nonstreamKeepaliveInterval: '',
  },
};
