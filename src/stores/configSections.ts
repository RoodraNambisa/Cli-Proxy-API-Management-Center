import type { Config, RawConfigSection } from '@/types/config';

// Cache population, optimistic writes and section reads must agree. The
// management preferences intentionally retain their wire-format property names.
const properties = {
  debug: 'debug',
  'proxy-url': 'proxyUrl',
  'request-retry': 'requestRetry',
  'max-retry-credentials': 'maxRetryCredentials',
  'max-retry-interval': 'maxRetryInterval',
  'no-cooldown-status-codes': 'noCooldownStatusCodes',
  'fixed-error-cooldowns': 'fixedErrorCooldowns',
  'error-response-rewrites': 'errorResponseRewrites',
  'oauth-request-scoped-errors': 'oauthRequestScopedErrors',
  'quota-exceeded': 'quotaExceeded',
  'usage-statistics-enabled': 'usageStatisticsEnabled',
  'usage-statistics-memory-max-details': 'usageStatisticsMemoryMaxDetails',
  'usage-statistics-memory-retention-days': 'usageStatisticsMemoryRetentionDays',
  'usage-statistics-persistence-enabled': 'usageStatisticsPersistenceEnabled',
  'usage-statistics-persist-interval-seconds': 'usageStatisticsPersistIntervalSeconds',
  'usage-statistics-detail-retention-days': 'usageStatisticsDetailRetentionDays',
  'usage-statistics-max-storage-megabytes': 'usageStatisticsMaxStorageMegabytes',
  'request-log': 'requestLog',
  'request-body-release': 'requestBodyRelease',
  'request-body-audit': 'requestBodyAudit',
  'logging-to-file': 'loggingToFile',
  'logs-max-total-size-mb': 'logsMaxTotalSizeMb',
  'logs-retention-days': 'logsRetentionDays',
  'ws-auth': 'wsAuth',
  'force-model-prefix': 'forceModelPrefix',
  'remote-management': 'remoteManagement',
  codex: 'codex',
  'codex-fingerprint': 'codexFingerprint',
  'codex-header-defaults': 'codexHeaderDefaults',
  pprof: 'pprof',
  'auth-maintenance': 'authMaintenance',
  images: 'images',
  'routing/strategy': 'routingStrategy',
  'routing/fill-first-range': 'routingFillFirstRange',
  'routing/fill-first-per-auth-rpm': 'routingFillFirstPerAuthRpm',
  'routing/per-auth-request-limit': 'routingPerAuthRequestLimit',
  'routing/per-auth-request-window-minutes': 'routingPerAuthRequestWindowMinutes',
  'routing/priority-overrides': 'routingPriorityOverrides',
  'routing/session-affinity': 'routingSessionAffinity',
  'routing/session-affinity-use-history': 'routingSessionAffinityUseHistory',
  'routing/session-affinity-across-priorities': 'routingSessionAffinityAcrossPriorities',
  'routing/session-affinity-subagents': 'routingSessionAffinitySubagents',
  'routing/session-affinity-lcp': 'routingSessionAffinityLCP',
  'routing/session-affinity-failover': 'routingSessionAffinityFailover',
  'routing/session-affinity-ttl': 'routingSessionAffinityTTL',
  'api-keys': 'apiKeys',
  'gemini-api-key': 'geminiApiKeys',
  'interactions-api-key': 'interactionsApiKeys',
  'codex-api-key': 'codexApiKeys',
  'xai-api-key': 'xaiApiKeys',
  'claude-api-key': 'claudeApiKeys',
  'vertex-api-key': 'vertexApiKeys',
  'openai-compatibility': 'openaiCompatibility',
  'oauth-excluded-models': 'oauthExcludedModels',
  'codex-custom-models': 'codexCustomModels',
  'management-ui': null,
  'google-ultra': null,
  streaming: 'streaming',
} as const satisfies Record<RawConfigSection, Exclude<keyof Config, 'raw'> | null>;

export const configSections = Object.keys(properties) as RawConfigSection[];

export function sectionValue(config: Config, section: RawConfigSection) {
  const property = properties[section];
  return property ? config[property] : config.raw?.[section];
}

export function withSection(
  config: Config | null,
  section: RawConfigSection,
  value: unknown
): Config {
  const property = properties[section];
  const raw = { ...config?.raw, [section]: value };
  return property ? { ...config, raw, [property]: value } : { ...config, raw };
}
