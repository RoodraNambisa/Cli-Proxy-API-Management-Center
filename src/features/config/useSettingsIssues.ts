import { captureLimits } from './document/requestCapture';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { type ConfigPageId } from '@/components/config/configCatalog';
import type { VisualConfigFieldPath } from '@/types/visualConfig';
import { getValidationMessage } from '@/features/config/settingsFields';
import { type VisualConfigEditorProps } from '@/features/config/settingsTypes';

export function useSettingsIssues({
  validationErrors,
  codexCustomModelValidationErrors,
  requestBodyErrorCount = 0,
  chatGptWebSentinelErrorCount = 0,
  hasPayloadValidationErrors = false,
}: VisualConfigEditorProps) {
  const { t } = useTranslation();

  const maxRetryCredentialsError = getValidationMessage(t, validationErrors?.maxRetryCredentials);

  const fixedErrorCooldownsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('fixedErrorCooldowns.'))
        .length,
    [validationErrors]
  );

  const nonRetryableErrorsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('nonRetryableErrors.'))
        .length,
    [validationErrors]
  );

  const errorResponseRewritesErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('errorResponseRewrites.'))
        .length,
    [validationErrors]
  );

  const oauthRequestScopedErrorsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) =>
        key.startsWith('oauthRequestScopedErrors.')
      ).length,
    [validationErrors]
  );

  const authModelExclusionsErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) => key.startsWith('authModelExclusions.'))
        .length,
    [validationErrors]
  );

  const routingAdmissionErrorCount = Object.entries(validationErrors ?? {}).filter(
    ([key, error]) => key.startsWith('routingAdmission') && error
  ).length;

  const routingPriorityOverridesErrorCount = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter((key) =>
        key.startsWith('routingPriorityOverrides.')
      ).length,
    [validationErrors]
  );

  const liveMediaErrorCount = Object.entries(validationErrors ?? {}).filter(
    ([key, error]) => key.startsWith('codexLiveMediaRelay.') && error
  ).length;

  const countErrors = useCallback(
    (fields: VisualConfigFieldPath[]) =>
      fields.reduce((total, field) => total + (validationErrors?.[field] ? 1 : 0), 0),
    [validationErrors]
  );

  const authSectionErrorCount = useMemo(
    () =>
      Object.values(codexCustomModelValidationErrors ?? {}).reduce(
        (total, entry) => total + (entry.id ? 1 : 0) + (entry.groups ? 1 : 0),
        0
      ),
    [codexCustomModelValidationErrors]
  );

  const pageErrorCounts = useMemo<Record<ConfigPageId, number>>(
    () => ({
      'global-basics': countErrors(['port', 'rmAccessPath']),
      'global-interface': 0,
      'global-credentials': authModelExclusionsErrorCount + countErrors(['oauthSettings', 'wsAuth']),
      'global-network':
        countErrors([
          'network',
          'requestRetry',
          'maxRetryCredentials',
          'maxRetryInterval',
          'routingCooldownStatusCode',
          'routingFillFirstRange',
          'routingFillFirstPerAuthRpm',
          'routingPerAuthRequestLimit',
          'routingPerAuthRequestWindowMinutes',
        ]) +
        routingAdmissionErrorCount +
        routingPriorityOverridesErrorCount,
      'global-request':
        countErrors(['responseModelRewrite']) +
        nonRetryableErrorsErrorCount +
        oauthRequestScopedErrorsErrorCount +
        errorResponseRewritesErrorCount +
        fixedErrorCooldownsErrorCount +
        countErrors(['noCooldownStatusCodes', 'cooldownSeconds']) +
        requestBodyErrorCount,
      'global-observability': countErrors([
        ...captureLimits.map(({ field }) => field),
        'errorLogsMaxFiles',
        'requestLogRetentionMaxTotalSizeMb',
        'requestLogRetentionDays',
        'logsMaxTotalSizeMb',
        'logsRetentionDays',
        'usageStatisticsMemoryMaxDetails',
        'usageStatisticsMemoryRetentionDays',
        'usageStatisticsPersistIntervalSeconds',
        'usageStatisticsDetailRetentionDays',
        'usageStatisticsMaxStorageMegabytes',
        'authMaintenance.scanIntervalSeconds',
        'authMaintenance.deleteIntervalSeconds',
        'authMaintenance.deleteStatusCodes',
        'authMaintenance.quotaStrikeThreshold',
        'authMaintenance.disableQuotaStrikeThreshold',
      ]),
      'global-streaming': countErrors([
        'streaming.keepaliveSeconds',
        'streaming.bootstrapRetries',
        'streaming.streamFlushIntervalMs',
        'streaming.streamFlushMinBytes',
        'streaming.nonstreamKeepaliveInterval',
      ]),
      'provider-codex':
        authSectionErrorCount +
        liveMediaErrorCount +
        countErrors([
          'codexClientTools.cacheTTL',
          'codexClientTools.cacheLimit',
          'codexServiceTierRules',
          'codexStreamBootstrapTimeout',
          'codexQuotaAutoDisable',
          'codexAutoCookie',
          'codexStateOverride',
          'codexResponseGuard',
          'codexFingerprintSessionIdentityPoolSize',
          'disabledImageGenerationToolError.statusCode',
          'images.unsupportedStatusCode',
          'images.codexRequestTimeoutSeconds',
          'images.streamFlushIntervalMs',
          'images.streamFlushMinBytes',
          'images.native.generations.unsupportedModelStatusCode',
          'images.native.edits.unsupportedModelStatusCode',
        ]),
      'provider-antigravity': 0,
      'provider-chatgpt-web':
        chatGptWebSentinelErrorCount +
        countErrors([
          'chatgptWebAutoDeleteDeadPriorities',
          'chatgptWebStrictSize',
          'chatgptWebGIFAllowAspectRatioMismatch',
          'chatgptWebGIFAspectRatioMaxErrorPercent',
          'chatgptWebAspectRatioMaxErrorPercent',
          'chatgptWebMaxResizeEdgePixels',
          'chatgptWebResizeToRequestedSize',
          'chatgptWebResizeFilter',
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
          'chatgptWebImagePollStallSeconds',
          'chatgptWebImageRequestTimeoutSeconds',
          'chatgptWebImageBootstrapTimeoutSeconds',
          'chatgptWebImageBootstrapRetries',
          'chatgptWebImageMemoryFinalizerConcurrency',
        ]),
      'provider-grok': countErrors(['videoBindingTTL']),
      'advanced-payload': hasPayloadValidationErrors ? 1 : 0,
    }),
    [
      authModelExclusionsErrorCount,
      authSectionErrorCount,
      liveMediaErrorCount,
      countErrors,
      errorResponseRewritesErrorCount,
      fixedErrorCooldownsErrorCount,
      hasPayloadValidationErrors,
      nonRetryableErrorsErrorCount,
      oauthRequestScopedErrorsErrorCount,
      routingPriorityOverridesErrorCount,
      routingAdmissionErrorCount,
      requestBodyErrorCount,
      chatGptWebSentinelErrorCount,
    ]
  );
  return {
    maxRetryCredentialsError,
    fixedErrorCooldownsErrorCount,
    nonRetryableErrorsErrorCount,
    errorResponseRewritesErrorCount,
    oauthRequestScopedErrorsErrorCount,
    authModelExclusionsErrorCount,
    routingPriorityOverridesErrorCount,
    routingAdmissionErrorCount,
    countErrors,
    authSectionErrorCount,
    liveMediaErrorCount,
    pageErrorCounts,
  };
}
