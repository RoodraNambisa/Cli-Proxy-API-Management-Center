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
export function getNextDirtyFields(
  currentDirtyFields: Set<string>,
  patch: Partial<VisualConfigValues>,
  nextValues: VisualConfigValues,
  baselineValues: VisualConfigValues
): Set<string> {
  const nextDirtyFields = new Set(currentDirtyFields);
  const updateDirty = (key: string, isEqual: boolean) => {
    if (isEqual) {
      nextDirtyFields.delete(key);
    } else {
      nextDirtyFields.add(key);
    }
  };

  for (const name of Object.keys(patch) as (keyof VisualConfigValues)[]) {
    if (scalarFields.has(name)) updateDirty(name, nextValues[name] === baselineValues[name]);
  }
  // An explicit zero and the corresponding default have the same effect.
  // Returning to that limit must not add a key to a legacy document.
  for (const { field, max, defaultValue } of usageMemoryFields) {
    if (patch[field] === undefined) continue;
    const effective = (input: string) => {
      const value = parseUsageMemoryInput(input, max);
      return value === 0 ? defaultValue : (value ?? input);
    };
    updateDirty(field, effective(nextValues[field]) === effective(baselineValues[field]));
  }
  if (patch.routingCooldownStatusCode !== undefined) {
    const effective = (input: string) => {
      const text = input.trim();
      return /^\d*$/.test(text) ? Number(text) : text;
    };
    updateDirty(
      'routingCooldownStatusCode',
      effective(nextValues.routingCooldownStatusCode) ===
        effective(baselineValues.routingCooldownStatusCode)
    );
  }
  if (patch.videoBindingTTL !== undefined) {
    updateDirty('videoBindingTTL', nextValues.videoBindingTTL === baselineValues.videoBindingTTL);
  }
  if (patch.network) {
    updateDirty(
      'network',
      JSON.stringify(nextValues.network) === JSON.stringify(baselineValues.network)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'grok')) {
    updateDirty('grok', JSON.stringify(nextValues.grok) === JSON.stringify(baselineValues.grok));
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'apiKeyNames')) {
    updateDirty(
      'apiKeyNames',
      apiKeyNamesEqual(nextValues.apiKeyNames, baselineValues.apiKeyNames)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'codexCustomModels')) {
    updateDirty(
      'codexCustomModels',
      areCodexCustomModelsEqual(nextValues.codexCustomModels, baselineValues.codexCustomModels)
    );
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'codexServiceTierRules')) {
    updateDirty(
      'codexServiceTierRules',
      codexServiceTiersEqual(nextValues.codexServiceTierRules, baselineValues.codexServiceTierRules)
    );
  }
  for (const [field] of catalogSourceFields) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) {
      updateDirty(field, nextValues[field] === baselineValues[field]);
    }
  }
  if (patch.codexClientTools) {
    updateDirty(
      'codexClientTools',
      clientToolsEqual(nextValues.codexClientTools, baselineValues.codexClientTools)
    );
  }

  for (const field of [
    'codexAllowClientServiceTier',
    'codexUpstreamRequestCompression',
    'codexStreamBootstrapTimeout',
    'codexResponseSteering',
  ] as const) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) {
      updateDirty(field, nextValues[field] === baselineValues[field]);
    }
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'codexTimeContext'))
    updateDirty(
      'codexTimeContext',
      JSON.stringify(nextValues.codexTimeContext) ===
        JSON.stringify(baselineValues.codexTimeContext)
    );
  for (const field of ['codexAutoCookie', 'codexAutoCookieOverride'] as const) {
    if (Object.prototype.hasOwnProperty.call(patch, field))
      updateDirty(field, nextValues[field] === baselineValues[field]);
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'codexLiveMediaRelay')) {
    updateDirty(
      'codexLiveMediaRelay',
      codexLiveMediaEqual(nextValues.codexLiveMediaRelay, baselineValues.codexLiveMediaRelay)
    );
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'chatgptWebAutoDeleteDeadPriorities')) {
    updateDirty(
      'chatgptWebAutoDeleteDeadPriorities',
      areStringArraysEqual(
        nextValues.chatgptWebAutoDeleteDeadPriorities,
        baselineValues.chatgptWebAutoDeleteDeadPriorities
      )
    );
  }

  for (const field of [
    'chatgptWebImageUsageProfile',
    'chatgptWebImageUsageModelProfiles',
  ] as const) {
    if (Object.prototype.hasOwnProperty.call(patch, field))
      updateDirty(
        field,
        JSON.stringify(nextValues[field]) === JSON.stringify(baselineValues[field])
      );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'chatgptWebModelOutputFormats')) {
    updateDirty(
      'chatgptWebModelOutputFormats',
      JSON.stringify(nextValues.chatgptWebModelOutputFormats) ===
        JSON.stringify(baselineValues.chatgptWebModelOutputFormats)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'chatgptWebImageModels')) {
    updateDirty(
      'chatgptWebImageModels',
      areStringArraysEqual(nextValues.chatgptWebImageModels, baselineValues.chatgptWebImageModels)
    );
  }

  for (const field of [
    'chatgptWebNAggregationMaxRetries',
    'chatgptWebNAggregationReturnPartial',
  ] as const) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) {
      updateDirty(field, nextValues[field] === baselineValues[field]);
    }
  }

  for (const field of [
    'chatgptWebImageBootstrapTimeoutSeconds',
    'chatgptWebImageBootstrapRetries',
  ] as const) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) {
      updateDirty(field, nextValues[field] === baselineValues[field]);
    }
  }

  for (const key of [
    'routingRebind',
    'routingNeverModels',
    'cooldownPersist',
    'cooldownSeconds',
    'cooldownScopes',
  ] as const) {
    if (Object.prototype.hasOwnProperty.call(patch, key))
      updateDirty(key, JSON.stringify(nextValues[key]) === JSON.stringify(baselineValues[key]));
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'fixedErrorCooldowns')) {
    updateDirty(
      'fixedErrorCooldowns',
      areFixedErrorCooldownsEqual(
        nextValues.fixedErrorCooldowns,
        baselineValues.fixedErrorCooldowns
      )
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'errorResponseRewrites')) {
    updateDirty(
      'errorResponseRewrites',
      areErrorResponseRewritesEqual(
        nextValues.errorResponseRewrites,
        baselineValues.errorResponseRewrites
      )
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'codexResponseGuard'))
    updateDirty(
      'codexResponseGuard',
      responseGuardEqual(nextValues.codexResponseGuard, baselineValues.codexResponseGuard)
    );
  if (Object.prototype.hasOwnProperty.call(patch, 'codexStateOverride'))
    updateDirty(
      'codexStateOverride',
      codexStateEqual(nextValues.codexStateOverride, baselineValues.codexStateOverride)
    );
  if (Object.prototype.hasOwnProperty.call(patch, 'codexQuotaAutoDisable')) {
    updateDirty(
      'codexQuotaAutoDisable',
      codexQuotaAutoDisableEqual(
        nextValues.codexQuotaAutoDisable,
        baselineValues.codexQuotaAutoDisable
      )
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'responseModelRewrite')) {
    updateDirty(
      'responseModelRewrite',
      responseModelRewriteEqual(
        nextValues.responseModelRewrite,
        baselineValues.responseModelRewrite
      )
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'nonRetryableErrors')) {
    updateDirty(
      'nonRetryableErrors',
      areNonRetryableErrorsEqual(nextValues.nonRetryableErrors, baselineValues.nonRetryableErrors)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'oauthSettings')) {
    updateDirty(
      'oauthSettings',
      JSON.stringify(nextValues.oauthSettings) === JSON.stringify(baselineValues.oauthSettings)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'oauthRequestScopedErrors')) {
    updateDirty(
      'oauthRequestScopedErrors',
      JSON.stringify(nextValues.oauthRequestScopedErrors) ===
        JSON.stringify(baselineValues.oauthRequestScopedErrors)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'authModelExclusions')) {
    updateDirty(
      'authModelExclusions',
      areAuthModelExclusionsEqual(
        nextValues.authModelExclusions,
        baselineValues.authModelExclusions
      )
    );
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'disabledImageGenerationToolError')) {
    updateDirty(
      'disabledImageGenerationToolError',
      areDisabledImageGenerationToolErrorsEqual(
        nextValues.disabledImageGenerationToolError,
        baselineValues.disabledImageGenerationToolError
      )
    );
  }

  if (patch.authMaintenance) {
    const authMaintenancePatch = patch.authMaintenance;
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'enable')) {
      updateDirty(
        'authMaintenance.enable',
        nextValues.authMaintenance.enable === baselineValues.authMaintenance.enable
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'scanIntervalSeconds')) {
      updateDirty(
        'authMaintenance.scanIntervalSeconds',
        nextValues.authMaintenance.scanIntervalSeconds ===
          baselineValues.authMaintenance.scanIntervalSeconds
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'deleteIntervalSeconds')) {
      updateDirty(
        'authMaintenance.deleteIntervalSeconds',
        nextValues.authMaintenance.deleteIntervalSeconds ===
          baselineValues.authMaintenance.deleteIntervalSeconds
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'deleteStatusCodes')) {
      updateDirty(
        'authMaintenance.deleteStatusCodes',
        nextValues.authMaintenance.deleteStatusCodes ===
          baselineValues.authMaintenance.deleteStatusCodes
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'deleteQuotaExceeded')) {
      updateDirty(
        'authMaintenance.deleteQuotaExceeded',
        nextValues.authMaintenance.deleteQuotaExceeded ===
          baselineValues.authMaintenance.deleteQuotaExceeded
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'quotaStrikeThreshold')) {
      updateDirty(
        'authMaintenance.quotaStrikeThreshold',
        nextValues.authMaintenance.quotaStrikeThreshold ===
          baselineValues.authMaintenance.quotaStrikeThreshold
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'disableQuotaExceeded')) {
      updateDirty(
        'authMaintenance.disableQuotaExceeded',
        nextValues.authMaintenance.disableQuotaExceeded ===
          baselineValues.authMaintenance.disableQuotaExceeded
      );
    }
    if (Object.prototype.hasOwnProperty.call(authMaintenancePatch, 'disableQuotaStrikeThreshold')) {
      updateDirty(
        'authMaintenance.disableQuotaStrikeThreshold',
        nextValues.authMaintenance.disableQuotaStrikeThreshold ===
          baselineValues.authMaintenance.disableQuotaStrikeThreshold
      );
    }
  }
  if (patch.images) {
    const imagesPatch = patch.images;
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'codexRequestTimeoutSeconds')) {
      updateDirty(
        'images.codexRequestTimeoutSeconds',
        nextValues.images.codexRequestTimeoutSeconds ===
          baselineValues.images.codexRequestTimeoutSeconds
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'codexModel')) {
      updateDirty(
        'images.codexModel',
        nextValues.images.codexModel === baselineValues.images.codexModel
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'imageModel')) {
      updateDirty(
        'images.imageModel',
        nextValues.images.imageModel === baselineValues.images.imageModel
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'imageModels')) {
      updateDirty(
        'images.imageModels',
        areStringArraysEqual(nextValues.images.imageModels, baselineValues.images.imageModels)
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'enableFreePlanImageModel')) {
      updateDirty(
        'images.enableFreePlanImageModel',
        nextValues.images.enableFreePlanImageModel ===
          baselineValues.images.enableFreePlanImageModel
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'enableNAggregation')) {
      updateDirty(
        'images.enableNAggregation',
        nextValues.images.enableNAggregation === baselineValues.images.enableNAggregation
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'enableStreamFlush')) {
      updateDirty(
        'images.enableStreamFlush',
        nextValues.images.enableStreamFlush === baselineValues.images.enableStreamFlush
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'overrideResponseFormatUrl')) {
      updateDirty(
        'images.overrideResponseFormatUrl',
        nextValues.images.overrideResponseFormatUrl ===
          baselineValues.images.overrideResponseFormatUrl
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'responseFormatUrlDataUrl')) {
      updateDirty(
        'images.responseFormatUrlDataUrl',
        nextValues.images.responseFormatUrlDataUrl ===
          baselineValues.images.responseFormatUrlDataUrl
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'overrideTransparentBackground')) {
      updateDirty(
        'images.overrideTransparentBackground',
        nextValues.images.overrideTransparentBackground ===
          baselineValues.images.overrideTransparentBackground
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'overrideInputFidelity')) {
      updateDirty(
        'images.overrideInputFidelity',
        nextValues.images.overrideInputFidelity === baselineValues.images.overrideInputFidelity
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'unsupportedStatusCode')) {
      updateDirty(
        'images.unsupportedStatusCode',
        nextValues.images.unsupportedStatusCode === baselineValues.images.unsupportedStatusCode
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'streamFlushIntervalMs')) {
      updateDirty(
        'images.streamFlushIntervalMs',
        nextValues.images.streamFlushIntervalMs === baselineValues.images.streamFlushIntervalMs
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'streamFlushMinBytes')) {
      updateDirty(
        'images.streamFlushMinBytes',
        nextValues.images.streamFlushMinBytes === baselineValues.images.streamFlushMinBytes
      );
    }
    if (Object.prototype.hasOwnProperty.call(imagesPatch, 'native')) {
      updateDirty(
        'images.native',
        areNativeImagesEqual(nextValues.images.native, baselineValues.images.native)
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'routingAdmission')) {
    updateDirty(
      'routingAdmission',
      JSON.stringify(nextValues.routingAdmission) ===
        JSON.stringify(baselineValues.routingAdmission)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'trafficVisibility')) {
    updateDirty(
      'trafficVisibility',
      JSON.stringify(nextValues.trafficVisibility) ===
        JSON.stringify(baselineValues.trafficVisibility)
    );
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'routingPriorityOverrides')) {
    updateDirty(
      'routingPriorityOverrides',
      areRoutingPriorityOverridesEqual(
        nextValues.routingPriorityOverrides,
        baselineValues.routingPriorityOverrides
      )
    );
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'payloadDefaultRules')) {
    updateDirty(
      'payloadDefaultRules',
      arePayloadRulesEqual(nextValues.payloadDefaultRules, baselineValues.payloadDefaultRules)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'payloadDefaultRawRules')) {
    updateDirty(
      'payloadDefaultRawRules',
      arePayloadRulesEqual(nextValues.payloadDefaultRawRules, baselineValues.payloadDefaultRawRules)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'payloadOverrideRules')) {
    updateDirty(
      'payloadOverrideRules',
      arePayloadRulesEqual(nextValues.payloadOverrideRules, baselineValues.payloadOverrideRules)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'payloadOverrideRawRules')) {
    updateDirty(
      'payloadOverrideRawRules',
      arePayloadRulesEqual(
        nextValues.payloadOverrideRawRules,
        baselineValues.payloadOverrideRawRules
      )
    );
  }
  if (patch.payloadReplaceRules) {
    updateDirty(
      'payloadReplaceRules',
      JSON.stringify(nextValues.payloadReplaceRules) ===
        JSON.stringify(baselineValues.payloadReplaceRules)
    );
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'payloadFilterRules')) {
    updateDirty(
      'payloadFilterRules',
      arePayloadFilterRulesEqual(nextValues.payloadFilterRules, baselineValues.payloadFilterRules)
    );
  }
  if (patch.streaming) {
    const streamingPatch = patch.streaming;
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'keepaliveSeconds')) {
      updateDirty(
        'streaming.keepaliveSeconds',
        nextValues.streaming.keepaliveSeconds === baselineValues.streaming.keepaliveSeconds
      );
    }
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'bootstrapRetries')) {
      updateDirty(
        'streaming.bootstrapRetries',
        nextValues.streaming.bootstrapRetries === baselineValues.streaming.bootstrapRetries
      );
    }
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'enableStreamFlush')) {
      updateDirty(
        'streaming.enableStreamFlush',
        nextValues.streaming.enableStreamFlush === baselineValues.streaming.enableStreamFlush
      );
    }
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'streamFlushIntervalMs')) {
      updateDirty(
        'streaming.streamFlushIntervalMs',
        nextValues.streaming.streamFlushIntervalMs ===
          baselineValues.streaming.streamFlushIntervalMs
      );
    }
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'streamFlushMinBytes')) {
      updateDirty(
        'streaming.streamFlushMinBytes',
        nextValues.streaming.streamFlushMinBytes === baselineValues.streaming.streamFlushMinBytes
      );
    }
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'trustUpstreamSSE')) {
      updateDirty(
        'streaming.trustUpstreamSSE',
        nextValues.streaming.trustUpstreamSSE === baselineValues.streaming.trustUpstreamSSE
      );
    }
    if (Object.prototype.hasOwnProperty.call(streamingPatch, 'nonstreamKeepaliveInterval')) {
      updateDirty(
        'streaming.nonstreamKeepaliveInterval',
        nextValues.streaming.nonstreamKeepaliveInterval ===
          baselineValues.streaming.nonstreamKeepaliveInterval
      );
    }
  }

  return nextDirtyFields;
}
