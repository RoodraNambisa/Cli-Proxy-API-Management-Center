import { captureFields } from './requestCapture';
import { parseUsageMemoryInput, usageMemoryFields } from '../usageMemory';
import { clientToolsEqual } from '@/utils/codexClientTools';
import { codexServiceTiersEqual } from '@/utils/codexServiceTiers';
import { responseGuardEqual } from '@/utils/codexResponseGuard';
import { codexStateEqual } from '@/utils/codexStateOverride';
import { codexQuotaAutoDisableEqual } from '@/utils/codexQuotaAutoDisable';
import { responseModelRewriteEqual } from '@/utils/responseModelRewrite';
import { apiKeyNamesEqual } from '@/utils/apiKeyGroups';
import { codexLiveMediaEqual } from '@/utils/codexLiveMedia';
import type { VisualConfigValues } from '@/types/visualConfig';
import { areStringArraysEqual } from '@/features/config/document/yaml';
import {
  areDisabledImageGenerationToolErrorsEqual,
  areNativeImagesEqual,
} from '@/features/config/document/images';
import {
  catalogSourceFields,
  areCodexCustomModelsEqual,
} from '@/features/config/document/modelCatalog';
import {
  areFixedErrorCooldownsEqual,
  areNonRetryableErrorsEqual,
  areErrorResponseRewritesEqual,
} from '@/features/config/document/errors';
import { areRoutingPriorityOverridesEqual } from '@/features/config/document/routing';
import { areAuthModelExclusionsEqual } from '@/features/config/document/exclusions';
import {
  arePayloadRulesEqual,
  arePayloadFilterRulesEqual,
} from '@/features/config/document/payload';

const scalarFields = new Set<keyof VisualConfigValues>([
  'host',
  'port',
  'tlsEnable',
  'tlsCert',
  'tlsKey',
  'rmAllowRemote',
  'rmSecretKey',
  'rmDisableControlPanel',
  'rmAuthFilesPagination',
  'rmLiveLogs',
  ...captureFields,
  'rmDiagnosticsDetailLevel',
  'rmAccessPath',
  'rmPanelRepo',
  'authDir',
  'apiKeysText',
  'debug',
  'commercialMode',
  'loggingToFile',
  'requestLog',
  'requestErrorLog',
  'errorLogsMaxFiles',
  'requestLogRetentionMaxTotalSizeMb',
  'requestLogRetentionDays',
  'logsMaxTotalSizeMb',
  'logsRetentionDays',
  'usageStatisticsEnabled',
  'usageCorrelationIdMode',
  'usageStatisticsPersistenceEnabled',
  'usageStatisticsPersistIntervalSeconds',
  'usageStatisticsDetailRetentionDays',
  'usageStatisticsMaxStorageMegabytes',
  'pprofEnable',
  'pprofAddr',
  'proxyUrl',
  'forceModelPrefix',
  'codexIdentityConfuse',
  'codexIdentityConfuseRequireSessionAffinity',
  'codexIdentityConfuseRestoreResponse',
  'codexBaseUrl',
  'codexPassthroughPromptCacheKey',
  'codexSpoofSessionIdentity',
  'codexStreamBootstrapBuffering',
  'codexEstimateClaudeInputTokens',
  'codexObserveQuota',
  'codexOrphanDelegationCompatibility',
  'codexLiveEnabled',
  'multimediaCodexVideo',
  'multimediaLiveSessions',
  'codexOptimizeMultiAgentV2',
  'codexTurnStatePolicy',
  'codexEnforceSoftwareIdentity',
  'codexFingerprintJA3',
  'codexFingerprintForceHTTP1',
  'codexFingerprintImagesForceHTTP1',
  'codexFingerprintSessionIdentityPoolSize',
  'codexFingerprintDefaultMode',
  'codexHeaderDefaultsUserAgent',
  'codexHeaderDefaultsBetaFeatures',
  'codexHeaderDefaultsOriginator',
  'chatgptWebAutoRelogin',
  'chatgptWebAutoReloginWorkers',
  'chatgptWebAutoReloginQueueSize',
  'chatgptWebManualReloginConcurrency',
  'chatgptWebApi798AutoLoginEnabled',
  'chatgptWebSessionCookieRefreshOnTokenFailure',
  'chatgptWebTLSTrustAnchorsEnabled',
  'chatgptWebForceSessionRefreshOnImport',
  'chatgptWebAutoDeleteDeadAuths',
  'chatgptWebInvalidPasskeyResponseAsDead',
  'chatgptWebImageUpstreamModel',
  'chatgptWebImageReasoningMode',
  'chatgptWebIgnoreUnsupportedImageParams',
  'chatgptWebSanitizeErrorResponses',
  'chatgptWebAutoCleanupLibraryOnFull',
  'chatgptWebNormalizeMismatchedImageMime',
  'chatgptWebRemoteImageUrlEnabled',
  'chatgptWebRemoteImageUrlDownloadMode',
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
  'chatgptWebNAggregationConcurrency',
  'chatgptWebMaxN',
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
  'chatgptWebImageMemoryFinalizerConcurrency',
  'requestRetry',
  'maxRetryCredentials',
  'maxRetryInterval',
  'noCooldownStatusCodes',
  'disabledImageGenerationToolFallback',
  'disabledImageGenerationToolAction',
  'wsAuth',
  'quotaAntigravityCredits',
  'routingStrategy',
  'routingFillFirstRange',
  'routingFillFirstPerAuthRpm',
  'credentialUsageCost',
  'routingPerAuthRequestLimit',
  'routingPerAuthRequestWindowMinutes',
  'routingSessionAffinity',
  'routingSessionAffinityFailover',
  'routingSessionAffinityUseHistory',
  'routingSessionAffinityAcrossPriorities',
  'routingServiceTierPolicy',
  'routingSessionAffinityCapacitySpillover',
  'routingSessionAffinitySubagents',
  'routingSessionAffinityLCP',
  'routingSessionAffinityTTL',
]);

type Equal<T> = (next: T, baseline: T) => boolean;

function sameValue(next: unknown, baseline: unknown) {
  return next === baseline;
}

function sameJson(next: unknown, baseline: unknown) {
  return JSON.stringify(next) === JSON.stringify(baseline);
}

function updateDirty(dirty: Set<string>, key: string, equal: boolean) {
  if (equal) dirty.delete(key);
  else dirty.add(key);
}

// Each section follows the writer's paths and the existing dirty-set order.
// Enumerate only these known fields, even for a full document comparison.
type Section = 'authMaintenance' | 'images' | 'streaming';
type Comparisons<T> = { [K in keyof T]-?: Equal<T[K]> };

function sectionChanges<K extends Section>(section: K, equals: Comparisons<VisualConfigValues[K]>) {
  type Field = keyof VisualConfigValues[K] & string;
  const fields = (Object.keys(equals) as Field[]).map((field) => ({
    field,
    path: `${section}.${field}`,
    equal: equals[field],
  }));
  return (
    dirty: Set<string>,
    patch: Partial<VisualConfigValues>,
    next: VisualConfigValues,
    baseline: VisualConfigValues
  ) => {
    const changed = patch[section];
    if (!changed) return;
    const values = next[section],
      initial = baseline[section];
    for (const { field, path, equal } of fields) {
      if (Object.prototype.hasOwnProperty.call(changed, field)) {
        updateDirty(dirty, path, equal(values[field], initial[field]));
      }
    }
  };
}

const updateMaintenance = sectionChanges('authMaintenance', {
  enable: sameValue,
  scanIntervalSeconds: sameValue,
  deleteIntervalSeconds: sameValue,
  deleteStatusCodes: sameValue,
  deleteQuotaExceeded: sameValue,
  quotaStrikeThreshold: sameValue,
  disableQuotaExceeded: sameValue,
  disableQuotaStrikeThreshold: sameValue,
});

const updateImages = sectionChanges('images', {
  codexRequestTimeoutSeconds: sameValue,
  codexModel: sameValue,
  imageModel: sameValue,
  imageModels: areStringArraysEqual,
  enableFreePlanImageModel: sameValue,
  enableNAggregation: sameValue,
  enableStreamFlush: sameValue,
  overrideResponseFormatUrl: sameValue,
  responseFormatUrlDataUrl: sameValue,
  overrideTransparentBackground: sameValue,
  overrideInputFidelity: sameValue,
  unsupportedStatusCode: sameValue,
  streamFlushIntervalMs: sameValue,
  streamFlushMinBytes: sameValue,
  native: areNativeImagesEqual,
});

const updateStreaming = sectionChanges('streaming', {
  keepaliveSeconds: sameValue,
  bootstrapRetries: sameValue,
  enableStreamFlush: sameValue,
  streamFlushIntervalMs: sameValue,
  streamFlushMinBytes: sameValue,
  trustUpstreamSSE: sameValue,
  nonstreamKeepaliveInterval: sameValue,
});

function effectiveMemoryLimit(input: string, max: number, defaultValue: number) {
  const value = parseUsageMemoryInput(input, max);
  return value === 0 ? defaultValue : (value ?? input);
}

function effectiveCooldownCode(input: string) {
  const text = input.trim();
  return /^\d*$/.test(text) ? Number(text) : text;
}

function updateEffectiveLimits(
  dirty: Set<string>,
  patch: Partial<VisualConfigValues>,
  next: VisualConfigValues,
  baseline: VisualConfigValues
) {
  // Zero selects the server default. Invalid inputs retain their original text.
  for (const { field, max, defaultValue } of usageMemoryFields) {
    if (patch[field] === undefined) continue;
    updateDirty(
      dirty,
      field,
      effectiveMemoryLimit(next[field], max, defaultValue) ===
        effectiveMemoryLimit(baseline[field], max, defaultValue)
    );
  }
  if (patch.routingCooldownStatusCode !== undefined) {
    updateDirty(
      dirty,
      'routingCooldownStatusCode',
      effectiveCooldownCode(next.routingCooldownStatusCode) ===
        effectiveCooldownCode(baseline.routingCooldownStatusCode)
    );
  }
}

// Most edits touch one field. Look it up directly. For multi-field patches
// keep the established iteration order even if the patch keys were reordered.
function groupChanges<K extends keyof VisualConfigValues>(
  equals: Comparisons<Pick<VisualConfigValues, K>>
) {
  const fields = Object.keys(equals) as K[];
  return (
    dirty: Set<string>,
    patch: Partial<VisualConfigValues>,
    next: VisualConfigValues,
    baseline: VisualConfigValues,
    only?: keyof VisualConfigValues
  ) => {
    if (only !== undefined) {
      if (!Object.prototype.hasOwnProperty.call(equals, only)) return;
      const field = only as K;
      updateDirty(dirty, field, equals[field](next[field], baseline[field]));
    } else {
      for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(patch, field))
          updateDirty(dirty, field, equals[field](next[field], baseline[field]));
      }
    }
  };
}

const updateAccess = groupChanges({
  grok: sameJson,
  apiKeyNames: apiKeyNamesEqual,
  codexCustomModels: areCodexCustomModelsEqual,
  codexServiceTierRules: codexServiceTiersEqual,
});

const updatePolicies = groupChanges({
  codexAllowClientServiceTier: sameValue,
  codexUpstreamRequestCompression: sameValue,
  codexStreamBootstrapTimeout: sameValue,
  codexResponseSteering: sameValue,
  codexTimeContext: sameJson,
  codexAutoCookie: sameValue,
  codexAutoCookieOverride: sameValue,
  codexLiveMediaRelay: codexLiveMediaEqual,

  chatgptWebAutoDeleteDeadPriorities: areStringArraysEqual,
  chatgptWebImageUsageProfile: sameJson,
  chatgptWebImageUsageModelProfiles: sameJson,
  chatgptWebModelOutputFormats: sameJson,
  chatgptWebImageModels: areStringArraysEqual,
  chatgptWebNAggregationMaxRetries: sameValue,
  chatgptWebNAggregationReturnPartial: sameValue,
  chatgptWebImageBootstrapTimeoutSeconds: sameValue,
  chatgptWebImageBootstrapRetries: sameValue,

  routingRebind: sameJson,
  routingNeverModels: sameJson,
  cooldownPersist: sameJson,
  cooldownSeconds: sameJson,
  cooldownScopes: sameJson,
  fixedErrorCooldowns: areFixedErrorCooldownsEqual,
  errorResponseRewrites: areErrorResponseRewritesEqual,
  codexResponseGuard: responseGuardEqual,
  codexStateOverride: codexStateEqual,
  codexQuotaAutoDisable: codexQuotaAutoDisableEqual,
  responseModelRewrite: responseModelRewriteEqual,
  nonRetryableErrors: areNonRetryableErrorsEqual,
  oauthSettings: sameJson,
  oauthRequestScopedErrors: sameJson,
  authModelExclusions: areAuthModelExclusionsEqual,
  disabledImageGenerationToolError: areDisabledImageGenerationToolErrorsEqual,
});

const updateRules = groupChanges({
  routingAdmission: sameJson,
  trafficVisibility: sameJson,
  routingPriorityOverrides: areRoutingPriorityOverridesEqual,

  payloadDefaultRules: arePayloadRulesEqual,
  payloadDefaultRawRules: arePayloadRulesEqual,
  payloadOverrideRules: arePayloadRulesEqual,
  payloadOverrideRawRules: arePayloadRulesEqual,
});

export function getNextDirtyFields(
  currentDirtyFields: Set<string>,
  patch: Partial<VisualConfigValues>,
  nextValues: VisualConfigValues,
  baselineValues: VisualConfigValues
): Set<string> {
  const dirty = new Set(currentDirtyFields);
  // Full-document conflict checks pass the complete next snapshot as the patch.
  // For incremental edits include non-enumerable own keys, since clearing an
  // optional override can be distinct from omitting it. Scalars are enumerable.
  const full = patch === nextValues;
  const fields = (
    full ? Object.keys(patch) : Object.getOwnPropertyNames(patch)
  ) as (keyof VisualConfigValues)[];
  for (const field of fields) {
    if (
      scalarFields.has(field) &&
      (full || Object.prototype.propertyIsEnumerable.call(patch, field))
    )
      updateDirty(dirty, field, nextValues[field] === baselineValues[field]);
  }
  updateEffectiveLimits(dirty, patch, nextValues, baselineValues);
  const only = !full && fields.length === 1 ? fields[0] : undefined;
  if (patch.videoBindingTTL !== undefined)
    updateDirty(
      dirty,
      'videoBindingTTL',
      nextValues.videoBindingTTL === baselineValues.videoBindingTTL
    );
  if (patch.network)
    updateDirty(dirty, 'network', sameJson(nextValues.network, baselineValues.network));
  updateAccess(dirty, patch, nextValues, baselineValues, only);
  for (const [field] of catalogSourceFields)
    if (Object.prototype.hasOwnProperty.call(patch, field))
      updateDirty(dirty, field, nextValues[field] === baselineValues[field]);
  if (patch.codexClientTools)
    updateDirty(
      dirty,
      'codexClientTools',
      clientToolsEqual(nextValues.codexClientTools, baselineValues.codexClientTools)
    );
  updatePolicies(dirty, patch, nextValues, baselineValues, only);

  updateMaintenance(dirty, patch, nextValues, baselineValues);
  updateImages(dirty, patch, nextValues, baselineValues);
  updateRules(dirty, patch, nextValues, baselineValues, only);
  if (patch.payloadReplaceRules)
    updateDirty(
      dirty,
      'payloadReplaceRules',
      sameJson(nextValues.payloadReplaceRules, baselineValues.payloadReplaceRules)
    );
  if (Object.prototype.hasOwnProperty.call(patch, 'payloadFilterRules'))
    updateDirty(
      dirty,
      'payloadFilterRules',
      arePayloadFilterRulesEqual(nextValues.payloadFilterRules, baselineValues.payloadFilterRules)
    );
  updateStreaming(dirty, patch, nextValues, baselineValues);
  return dirty;
}
