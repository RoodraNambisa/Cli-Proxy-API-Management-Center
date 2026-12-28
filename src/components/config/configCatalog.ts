import { projectVisualFields } from '@/types/projectMedia';
import { codexPolicyFields } from '@/types/codexBooleanPolicies';
import type { ConfigPageId, ConfigPageDefinition, ConfigSearchDefinition } from './catalog/types';
import { accessSettings } from './catalog/access';
import { routingSettings } from './catalog/routing';
import { observabilitySettings } from './catalog/observability';
import { codexSettings } from './catalog/codex';
import { chatgptWebSettings } from './catalog/chatgptWeb';
import { antigravitySettings, grokSettings } from './catalog/providers';

export type {
  ConfigPageGroupId,
  ConfigPageId,
  ConfigPageDefinition,
  ConfigSearchDefinition,
} from './catalog/types';
export { maintenanceTargets } from './catalog/observability';

export const DEFAULT_CONFIG_PAGE_ID: ConfigPageId = 'global-basics';

export const CONFIG_PAGE_DEFINITIONS: ConfigPageDefinition[] = [
  {
    id: 'global-basics',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_basics.title',
    descriptionKey: 'config_management.settings_center.pages.global_basics.description',
    dirtyPrefixes: [
      'host',
      'port',
      'tls',
      'rmAllowRemote',
      'rmDisableControlPanel',
      'rmAuthFilesPagination',
      'rmAccessPath',
      'rmPanelRepo',
    ],
  },
  {
    id: 'global-interface',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_interface.title',
    descriptionKey: 'config_management.settings_center.pages.global_interface.description',
    dirtyPrefixes: ['trafficVisibility', 'credentialUsageCost'],
  },
  {
    id: 'global-credentials',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_credentials.title',
    descriptionKey: 'config_management.settings_center.pages.global_credentials.description',
    dirtyPrefixes: [
      'authDir',
      'rmSecretKey',
      'apiKeysText',
      'apiKeyNames',
      'wsAuth',
      'authModelExclusions',
      'oauthSettings',
    ],
  },
  {
    id: 'global-network',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_network.title',
    descriptionKey: 'config_management.settings_center.pages.global_network.description',
    dirtyPrefixes: [
      'network',
      'proxyUrl',
      'requestRetry',
      'maxRetry',
      'routing',
      'forceModelPrefix',
    ],
  },
  {
    id: 'global-request',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_request.title',
    descriptionKey: 'config_management.settings_center.pages.global_request.description',
    dirtyPrefixes: [
      'nonRetryableErrors',
      'oauthRequestScopedErrors',
      'errorResponseRewrites',
      'responseModelRewrite',
      'fixedErrorCooldowns',
      'cooldown',
      'noCooldownStatusCodes',
    ],
  },
  {
    id: 'global-observability',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_observability.title',
    descriptionKey: 'config_management.settings_center.pages.global_observability.description',
    dirtyPrefixes: [
      'authMaintenance',
      'debug',
      'commercialMode',
      'loggingToFile',
      'rmLiveLogs',
      'rmDiagnosticsDetailLevel',
      'requestLog',
      'requestCapture',
      'requestErrorLog',
      'errorLogsMaxFiles',
      'logsMaxTotalSizeMb',
      'logsRetentionDays',
      'usageStatistics',
      'usageCorrelationIdMode',
      'pprof',
    ],
  },
  {
    id: 'global-streaming',
    group: 'global',
    titleKey: 'config_management.settings_center.pages.global_streaming.title',
    descriptionKey: 'config_management.settings_center.pages.global_streaming.description',
    dirtyPrefixes: ['streaming'],
  },
  {
    id: 'provider-codex',
    group: 'providers',
    titleKey: 'config_management.settings_center.pages.provider_codex.title',
    descriptionKey: 'config_management.settings_center.pages.provider_codex.description',
    dirtyPrefixes: [
      'codexCustomModels',
      'modelCatalogSource',
      'codexCatalogSource',
      'devinCatalogSource',
      'codexBaseUrl',
      'codexEnforceSoftwareIdentity',
      ...codexPolicyFields,
      'codexServiceTierRules',
      'codexUpstreamRequestCompression',
      'codexLiveEnabled',
      'multimediaCodexVideo',
      'multimediaLiveSessions',
      ...projectVisualFields,
      'codexLiveMediaRelay',
      'codexIdentityConfuse',
      'codexIdentityConfuseRequireSessionAffinity',
      'codexIdentityConfuseRestoreResponse',
      'codexStreamBootstrapTimeout',
      'codexQuotaAutoDisable',
      'codexTimeContext',
      'codexAutoCookie',
      'codexAutoCookieOverride',
      'codexStateOverride',
      'codexResponseGuard',
      'codexClientTools',
      'codexSpoofSessionIdentity',
      'codexTurnStatePolicy',
      'codexFingerprint',
      'codexHeaderDefaults',
      'disabledImageGenerationTool',
      'images',
    ],
  },
  {
    id: 'provider-antigravity',
    group: 'providers',
    titleKey: 'config_management.settings_center.pages.provider_antigravity.title',
    descriptionKey: 'config_management.settings_center.pages.provider_antigravity.description',
    dirtyPrefixes: ['quotaAntigravityCredits'],
  },
  {
    id: 'provider-chatgpt-web',
    group: 'providers',
    titleKey: 'config_management.settings_center.pages.provider_chatgpt_web.title',
    descriptionKey: 'config_management.settings_center.pages.provider_chatgpt_web.description',
    dirtyPrefixes: [
      'chatgptWebAutoRelogin',
      'chatgptWebAutoReloginWorkers',
      'chatgptWebAutoReloginQueueSize',
      'chatgptWebManualReloginConcurrency',
      'chatgptWebApi798AutoLoginEnabled',
      'chatgptWebSessionCookieRefreshOnTokenFailure',
      'chatgptWebForceSessionRefreshOnImport',
      'chatgptWebTLSTrustAnchorsEnabled',
      'chatgptWebAutoDeleteDead',
      'chatgptWebInvalidPasskeyResponseAsDead',
      'chatgptWebImageUpstreamModel',
      'chatgptWebImageReasoningMode',
      'chatgptWebImageModels',
      'chatgptWebModelOutputFormats',
      'chatgptWebImageUsageProfile',
      'chatgptWebImageUsageModelProfiles',
      'chatgptWebIgnoreUnsupportedImageParams',
      'chatgptWebSanitizeErrorResponses',
      'chatgptWebAutoCleanupLibraryOnFull',
      'chatgptWebRemoteImageUrlEnabled',
      'chatgptWebRemoteImageUrlDownloadMode',
      'chatgptWebNormalizeMismatchedImageMime',
      'chatgptWebNormalizeRemoteImageMime',
      'chatgptWebAdaptSizeToAspectRatio',
      'chatgptWebStrictSize',
      'chatgptWebGIFAllowAspectRatioMismatch',
      'chatgptWebGIFAspectRatioMaxErrorPercent',
      'chatgptWebAspectRatioMaxErrorPercent',
      'chatgptWebResizeToRequestedSize',
      'chatgptWebResizeFilter',
      'chatgptWebMaxResizeEdgePixels',
      'chatgptWebMaxImageResponseMegabytes',
      'chatgptWebMaxN',
      'chatgptWebNAggregationMaxRetries',
      'chatgptWebNAggregationReturnPartial',
      'chatgptWebNAggregationConcurrency',
      'chatgptWebImageMaxInFlight',
      'chatgptWebImageAdmissionQueueSize',
      'chatgptWebImageAdmissionWaitMilliseconds',
      'chatgptWebImageMaxFinalizers',
      'chatgptWebImageCompletionReserveMegabytes',
      'chatgptWebImageMemoryCapacityMegabytes',
      'chatgptWebImagePollConcurrency',
      'chatgptWebImagePollStallBreakerEnabled',
      'chatgptWebImagePollStallSeconds',
      'chatgptWebImageRequestTimeoutSeconds',
      'chatgptWebImageBootstrapTimeoutSeconds',
      'chatgptWebImageBootstrapRetries',
      'chatgptWebImageMemoryFinalizerConcurrency',
    ],
  },
  {
    id: 'provider-grok',
    group: 'providers',
    titleKey: 'config_management.settings_center.pages.provider_grok.title',
    descriptionKey: 'config_management.settings_center.pages.provider_grok.description',
    dirtyPrefixes: ['grok', 'videoBindingTTL'],
  },
  {
    id: 'advanced-payload',
    group: 'advanced',
    titleKey: 'config_management.settings_center.pages.advanced_payload.title',
    descriptionKey: 'config_management.settings_center.pages.advanced_payload.description',
    dirtyPrefixes: ['payload'],
  },
];

export const CONFIG_PAGE_IDS = new Set<ConfigPageId>(
  CONFIG_PAGE_DEFINITIONS.map((page) => page.id)
);

// Search order also determines the first matching YAML target.
export const CONFIG_SEARCH_DEFINITIONS: ConfigSearchDefinition[] = [
  ...accessSettings,
  ...routingSettings,
  ...observabilitySettings,
  ...codexSettings,
  ...antigravitySettings,
  ...chatgptWebSettings,
  ...grokSettings,
  {
    id: 'config-payload-replace',
    capability: 'showReplacements',
    pageId: 'advanced-payload',
    labelKey: 'payload_replace.title',
    yamlKeys: [
      'payload.replace',
      'payload.replace.target.role',
      'payload.replace.target.positions',
      'payload.replace.target.paths',
      'payload.replace.replacements',
    ],
    aliases: ['from-protocol', 'RE2', 'regex', '正则', '正規表示式', 'замена'],
  },
  {
    id: 'config-payload-rules',
    pageId: 'advanced-payload',
    labelKey: 'config_management.visual.sections.payload.title',
    yamlKeys: ['payload.default', 'payload.override', 'payload.filter'],
  },
];

export function isConfigPageId(value: string | null | undefined): value is ConfigPageId {
  return Boolean(value && CONFIG_PAGE_IDS.has(value as ConfigPageId));
}

const CONFIG_SECTION_ALIASES: Record<string, { pageId: ConfigPageId; targetId?: string }> = {
  'config-ai-studio': { pageId: 'global-credentials', targetId: 'config-ws-auth' },
  'config-network-proxy': { pageId: 'global-network', targetId: 'config-network-proxy' },
  'config-network-retry': { pageId: 'global-network', targetId: 'config-network-retry' },
  'config-network-routing': { pageId: 'global-network', targetId: 'config-network-routing' },
  'config-network-session': { pageId: 'global-network', targetId: 'config-network-session' },
  'config-codex-request-policies': {
    pageId: 'provider-codex',
    targetId: 'config-codex-request-policies',
  },
  'config-codex-collaboration': {
    pageId: 'provider-codex',
    targetId: 'config-codex-collaboration',
  },
  'config-codex-live': { pageId: 'provider-codex', targetId: 'config-codex-live-enabled' },
  'config-codex-image-endpoints': {
    pageId: 'provider-codex',
    targetId: 'config-codex-image-endpoints',
  },
  'codex-images': { pageId: 'provider-codex', targetId: 'images-native-generations' },
  'request-body': { pageId: 'global-request', targetId: 'request-body-release' },
};

export function resolveConfigSection(value: string | null | undefined): {
  pageId: ConfigPageId;
  targetId?: string;
  capability?: ConfigSearchDefinition['capability'];
} | null {
  if (!value) return null;
  if (isConfigPageId(value)) return { pageId: value };
  const alias = CONFIG_SECTION_ALIASES[value];
  if (alias) return alias;
  const searchItem = CONFIG_SEARCH_DEFINITIONS.find(
    (item) => item.id === value || Object.values(item.fieldTargets ?? {}).includes(value)
  );
  return searchItem
    ? { pageId: searchItem.pageId, targetId: value, capability: searchItem.capability }
    : null;
}

export function configPageHasDirtyFields(
  page: ConfigPageDefinition,
  dirtyFields: string[]
): boolean {
  return dirtyFields.some((field) =>
    page.dirtyPrefixes.some((prefix) => field === prefix || field.startsWith(prefix))
  );
}
