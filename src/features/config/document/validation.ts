import { captureValidationErrors } from './requestCapture';
import { parseUsageMemoryInput, usageMemoryFields } from '../usageMemory';
import { validOAuthWindow } from '@/utils/oauthSettings';
import { imageUsageProfilesInvalid } from '@/features/chatgptWeb/imageUsageProfiles';
import { imageFormatsInvalid } from '@/features/chatgptWeb/imageOutputFormats';
import { networkErrors, validVideoBindingTTL } from '@/features/network/settings';
import { defaultRoutingAdmission, type QueueSettings } from '@/features/traffic/types';
import { validSearchDuration, validSearchLimit } from '@/utils/codexClientTools';
import { codexServiceTiersError } from '@/utils/codexServiceTiers';
import { validTimeContext } from '@/features/proxyIp/settings';
import { autoCookieConflict } from '@/utils/codexAutoCookie';
import { normalizeCodexBaseUrl } from '@/utils/codexUpstream';
import { responseGuardError } from '@/utils/codexResponseGuard';
import { stateNeedsTurnState } from '@/utils/codexStateStrategy';
import { normalizeRoutingCredentials, validRoutingCredential } from '@/utils/routingCredentials';
import { codexStateError } from '@/utils/codexStateOverride';
import { codexQuotaAutoDisableError } from '@/utils/codexQuotaAutoDisable';
import { grokConfigErrors } from '@/utils/grokConfig';
import { responseModelRewriteError } from '@/utils/responseModelRewrite';
import { authImagePriorityError } from '@/utils/authModelExclusions';
import { codexLiveMediaErrors } from '@/utils/codexLiveMedia';
import { validCodexStreamTimeout } from '@/utils/codexStreamTimeout';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import type {
  VisualConfigValues,
  VisualConfigValidationErrorCode,
  VisualConfigValidationErrors,
} from '@/types/visualConfig';
import {
  MAX_CODEX_SESSION_IDENTITY_POOL_SIZE,
  MIN_CODEX_SESSION_IDENTITY_POOL_SIZE,
} from '@/types/config';
import { normalizeAuthModelExclusionProviders } from '@/utils/authModelExclusions';
import {
  parseIntegerListText,
  normalizeStringListItems,
  parsePositiveIntegerString,
  parseIntegerString,
  parseNonNegativeIntegerString,
} from '@/features/config/document/yaml';
import { parseJsonObject } from '@/features/config/document/errors';
import {
  normalizeRoutingPlanTypes,
  routingProviderScopesOverlap,
} from '@/features/config/document/routing';

function getNonNegativeIntegerError(value: string): 'non_negative_integer' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^-?\d+$/.test(trimmed)) return 'non_negative_integer';
  return Number(trimmed) >= 0 ? undefined : 'non_negative_integer';
}

function getIntegerListError(value: string): 'integer_list' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return parseIntegerListText(value).valid ? undefined : 'integer_list';
}

function getPortError(value: string): 'port_range' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return 'port_range';
  const parsed = Number(trimmed);
  return parsed >= 1 && parsed <= 65535 ? undefined : 'port_range';
}

function getIntegerError(value: string): 'integer' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'integer';
  if (!/^-?\d+$/.test(trimmed)) return 'integer';
  return Number.isSafeInteger(Number(trimmed)) ? undefined : 'integer';
}

function getManagementAccessPathError(value: string): 'management_access_path' | undefined {
  const normalized = value.trim().replace(/^\/+|\/+$/g, '');
  if (!normalized) return undefined;
  if (normalized.length > 128) return 'management_access_path';
  if (normalized === '.' || normalized === '..') return 'management_access_path';
  return /^[A-Za-z0-9._-]+$/.test(normalized) ? undefined : 'management_access_path';
}

function getHttpStatusRangeError(value: string): 'http_status_range' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return 'http_status_range';
  const parsed = Number(trimmed);
  return parsed >= 400 && parsed <= 599 ? undefined : 'http_status_range';
}

function getOptionalHttpStatusCodeError(value: string): 'http_status_code' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return 'http_status_code';
  const parsed = Number(trimmed);
  return parsed >= 100 && parsed <= 599 ? undefined : 'http_status_code';
}

function getOptionalNonRetryableStatusCodeError(value: string): 'http_status_code' | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '0') return undefined;
  return getOptionalHttpStatusCodeError(value);
}

function getOptionalResponseStatusCodeError(value: string): 'http_status_range' | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '0') return undefined;
  return getHttpStatusRangeError(value);
}

function getIntegerStringListError(values: string[]): 'integer_list' | undefined {
  return values.every((value) => {
    const trimmed = value.trim();
    return !trimmed || /^-?\d+$/.test(trimmed);
  })
    ? undefined
    : 'integer_list';
}

function getSafeIntegerStringListError(values: string[]): 'integer_list' | undefined {
  return values.every((value) => parseIntegerString(value) !== null) ? undefined : 'integer_list';
}

function getPositiveIntegerError(value: string): 'positive_integer' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'positive_integer';
  if (!/^\d+$/.test(trimmed)) return 'positive_integer';
  return Number(trimmed) > 0 ? undefined : 'positive_integer';
}

function getNumberRangeError(
  value: string,
  min: number,
  max: number,
  errorCode: 'number_range_0_10'
): 'number_range_0_10' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return errorCode;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? undefined : errorCode;
}

function getIntegerRangeError(
  value: string,
  min: number,
  max: number,
  errorCode: Extract<VisualConfigValidationErrorCode, `integer_range_${string}`>
): Extract<VisualConfigValidationErrorCode, `integer_range_${string}`> | undefined {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return errorCode;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? undefined : errorCode;
}

function getCapacityIntegerError(
  value: string,
  minimum: 0 | 1
): 'non_negative_integer' | 'positive_integer' | undefined {
  const errorCode = minimum === 0 ? 'non_negative_integer' : 'positive_integer';
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return errorCode;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= minimum ? undefined : errorCode;
}

function getHttpStatusListError(value: string): 'integer_list' | 'http_status_list' | undefined {
  const parsed = parseIntegerListText(value);
  if (!parsed.valid) return 'integer_list';
  return parsed.values.every((statusCode) => statusCode >= 100 && statusCode <= 599)
    ? undefined
    : 'http_status_list';
}

function optionalRoutingLimit(value?: string, minimum: 0 | 1 = 0) {
  return value?.trim() ? getCapacityIntegerError(value, minimum) : undefined;
}

function validateQueue(errors: VisualConfigValidationErrors, path: string, queue: QueueSettings) {
  const waiting = getCapacityIntegerError(String(queue['max-waiting']), 0);
  const timeout = getIntegerRangeError(
    String(queue['wait-timeout-seconds']),
    0,
    86400,
    'integer_range_0_86400'
  );
  if (waiting) errors[`${path}.max-waiting`] = waiting;
  if (timeout) errors[`${path}.wait-timeout-seconds`] = timeout;
}

export function getVisualConfigValidationErrors(
  values: VisualConfigValues,
  baseline: VisualConfigValues = values
): VisualConfigValidationErrors {
  const routingFillFirstRangeValue = parsePositiveIntegerString(values.routingFillFirstRange);
  const routingFillFirstPerAuthRpmValue = parseNonNegativeIntegerString(
    values.routingFillFirstPerAuthRpm
  );
  // Keep inactive legacy values untouched, but do not hide an invalid draft
  // when switching away from fill-first.
  const routingFillFirstRangeBaseError =
    values.routingStrategy === 'fill-first' ||
    values.routingFillFirstRange !== baseline.routingFillFirstRange
      ? getCapacityIntegerError(values.routingFillFirstRange, 1)
      : undefined;
  const routingFillFirstPerAuthRpmBaseError =
    values.routingStrategy === 'fill-first' ||
    values.routingFillFirstPerAuthRpm !== baseline.routingFillFirstPerAuthRpm
      ? optionalRoutingLimit(values.routingFillFirstPerAuthRpm)
      : undefined;
  const routingFillFirstControlsConflict =
    values.routingStrategy === 'fill-first' &&
    !routingFillFirstRangeBaseError &&
    !routingFillFirstPerAuthRpmBaseError &&
    (routingFillFirstRangeValue ?? 1) > 1 &&
    (routingFillFirstPerAuthRpmValue ?? 0) > 0;
  const routingFillFirstRangeError = routingFillFirstControlsConflict
    ? 'fill_first_controls_conflict'
    : routingFillFirstRangeBaseError;
  const routingFillFirstPerAuthRpmError = routingFillFirstControlsConflict
    ? 'fill_first_controls_conflict'
    : routingFillFirstPerAuthRpmBaseError;
  const routingAdmission = values.routingAdmission ?? defaultRoutingAdmission();
  const admissionErrors: VisualConfigValidationErrors = {
    routingAdmission: getCapacityIntegerError(String(routingAdmission.concurrency), 0),
    'routingAdmission.maxQueuedRequests': getCapacityIntegerError(
      String(routingAdmission.maxQueuedRequests),
      0
    ),
    'routingAdmission.maxQueuedBytes': getCapacityIntegerError(
      String(routingAdmission.maxQueuedBytes),
      0
    ),
  };
  validateQueue(admissionErrors, 'routingAdmission.queue', routingAdmission.queue);
  const routingPerAuthRequestLimitError = optionalRoutingLimit(values.routingPerAuthRequestLimit);
  const routingPerAuthRequestWindowMinutesError = getCapacityIntegerError(
    values.routingPerAuthRequestWindowMinutes,
    1
  );
  const priorityCounts = values.routingPriorityOverrides.reduce<Map<number, number>>(
    (result, rule) => {
      const priority = parseIntegerString(rule.priority);
      if (priority !== null) {
        result.set(priority, (result.get(priority) ?? 0) + 1);
      }
      return result;
    },
    new Map()
  );
  const savedRules = new Map(
    baseline.routingPriorityOverrides.map((rule) => [rule.clientId, rule])
  );
  const routingPriorityOverrideErrors =
    values.routingPriorityOverrides.reduce<VisualConfigValidationErrors>((result, rule) => {
      if (rule.codex?.['session-identity-pool-size'] !== undefined) {
        const error = getIntegerRangeError(
          String(rule.codex['session-identity-pool-size']),
          1,
          64,
          'integer_range_1_64'
        );
        if (error) result[`routingPriorityOverrides.${rule.clientId}.codex`] = error;
      }
      if (rule.codex?.['user-agent'] && /[\r\n\0]/.test(rule.codex['user-agent']))
        result[`routingPriorityOverrides.${rule.clientId}.codex`] = 'codex_identity_user_agent';
      const priorityError = getIntegerError(rule.priority);
      const priority = parseIntegerString(rule.priority);
      if (priorityError) {
        result[`routingPriorityOverrides.${rule.clientId}.priority`] = priorityError;
      } else if (priority !== null && (priorityCounts.get(priority) ?? 0) > 1) {
        result[`routingPriorityOverrides.${rule.clientId}.priority`] = 'priority_duplicate';
      }
      const maxRetryCredentialsError = optionalRoutingLimit(rule.maxRetryCredentials);
      if (maxRetryCredentialsError) {
        result[`routingPriorityOverrides.${rule.clientId}.maxRetryCredentials`] =
          maxRetryCredentialsError;
      }
      const effectiveStrategy = rule.strategy || values.routingStrategy;
      const saved = savedRules.get(rule.clientId);
      const fillFirstRangeError =
        effectiveStrategy === 'fill-first' || rule.fillFirstRange !== saved?.fillFirstRange
          ? optionalRoutingLimit(rule.fillFirstRange, 1)
          : undefined;
      if (fillFirstRangeError) {
        result[`routingPriorityOverrides.${rule.clientId}.fillFirstRange`] = fillFirstRangeError;
      }
      const fillFirstPerAuthRpmError =
        effectiveStrategy === 'fill-first' ||
        rule.fillFirstPerAuthRpm !== saved?.fillFirstPerAuthRpm
          ? optionalRoutingLimit(rule.fillFirstPerAuthRpm)
          : undefined;
      if (fillFirstPerAuthRpmError) {
        result[`routingPriorityOverrides.${rule.clientId}.fillFirstPerAuthRpm`] =
          fillFirstPerAuthRpmError;
      }
      const path = `routingPriorityOverrides.${rule.clientId}`;
      const concurrencyError = optionalRoutingLimit(rule.perAuthConcurrency);
      if (concurrencyError) result[`${path}.perAuthConcurrency`] = concurrencyError;
      if (rule.queue) validateQueue(result, `${path}.queue`, rule.queue);
      const perAuthRequestLimitError = optionalRoutingLimit(rule.perAuthRequestLimit);
      if (perAuthRequestLimitError) {
        result[`routingPriorityOverrides.${rule.clientId}.perAuthRequestLimit`] =
          perAuthRequestLimitError;
      }
      const perAuthRequestWindowMinutesError = optionalRoutingLimit(
        rule.perAuthRequestWindowMinutes,
        1
      );
      if (perAuthRequestWindowMinutesError) {
        result[`routingPriorityOverrides.${rule.clientId}.perAuthRequestWindowMinutes`] =
          perAuthRequestWindowMinutesError;
      }
      const hasOverrideFillControl =
        Boolean(rule.fillFirstRange.trim()) || Boolean(rule.fillFirstPerAuthRpm.trim());
      const effectiveFillFirstRange = rule.fillFirstRange.trim()
        ? parsePositiveIntegerString(rule.fillFirstRange)
        : (routingFillFirstRangeValue ?? 1);
      const effectiveFillFirstPerAuthRpm = rule.fillFirstPerAuthRpm.trim()
        ? parseNonNegativeIntegerString(rule.fillFirstPerAuthRpm)
        : (routingFillFirstPerAuthRpmValue ?? 0);
      if (
        effectiveStrategy === 'fill-first' &&
        (hasOverrideFillControl || values.routingStrategy !== 'fill-first') &&
        !fillFirstRangeError &&
        !fillFirstPerAuthRpmError &&
        (effectiveFillFirstRange ?? 1) > 1 &&
        (effectiveFillFirstPerAuthRpm ?? 0) > 0
      ) {
        result[`routingPriorityOverrides.${rule.clientId}.fillFirstRange`] =
          'fill_first_controls_conflict';
        result[`routingPriorityOverrides.${rule.clientId}.fillFirstPerAuthRpm`] =
          'fill_first_controls_conflict';
      }
      rule.subscriptionOverrides.forEach((subscriptionRule, subscriptionIndex) => {
        const pathPrefix = `routingPriorityOverrides.${rule.clientId}.subscriptionOverrides.${subscriptionRule.clientId}`;
        const planTypes = normalizeRoutingPlanTypes(subscriptionRule.planTypes);
        const credentials = normalizeRoutingCredentials(subscriptionRule.credentials ?? []);
        if (
          credentials.length > 1024 ||
          credentials.some((value) => !validRoutingCredential(value))
        ) {
          result[`${pathPrefix}.credentials`] = 'routing_credentials_invalid';
        }
        if (
          planTypes.length === 0 &&
          subscriptionRule.providers.every((provider) => !provider.trim()) &&
          credentials.length === 0
        ) {
          result[`${pathPrefix}.planTypes`] = 'routing_subscription_plan_required';
        }
        const subscriptionConcurrencyError = optionalRoutingLimit(
          subscriptionRule.perAuthConcurrency
        );
        if (subscriptionConcurrencyError)
          result[`${pathPrefix}.perAuthConcurrency`] = subscriptionConcurrencyError;
        const subscriptionLimitError = optionalRoutingLimit(subscriptionRule.perAuthRequestLimit);
        if (subscriptionLimitError) {
          result[`${pathPrefix}.perAuthRequestLimit`] = subscriptionLimitError;
        }
        const subscriptionWindowError = optionalRoutingLimit(
          subscriptionRule.perAuthRequestWindowMinutes,
          1
        );
        if (subscriptionWindowError) {
          result[`${pathPrefix}.perAuthRequestWindowMinutes`] = subscriptionWindowError;
        }
        if (
          !subscriptionRule.perAuthRequestLimit.trim() &&
          !subscriptionRule.perAuthRequestWindowMinutes.trim() &&
          !subscriptionRule.perAuthConcurrency?.trim()
        ) {
          result[`${pathPrefix}.perAuthRequestLimit`] = 'routing_subscription_limit_required';
          result[`${pathPrefix}.perAuthRequestWindowMinutes`] =
            'routing_subscription_limit_required';
        }
        const overlapsPreviousRule = rule.subscriptionOverrides
          .slice(0, subscriptionIndex)
          .some((previousRule) => {
            const previousCredentials = normalizeRoutingCredentials(previousRule.credentials ?? []);
            if (
              Boolean(previousCredentials.length) !== Boolean(credentials.length) ||
              (credentials.length > 0 &&
                !credentials.some((value) => previousCredentials.includes(value)))
            )
              return false;
            if (!routingProviderScopesOverlap(previousRule.providers, subscriptionRule.providers)) {
              return false;
            }
            const previousPlanTypes = new Set(normalizeRoutingPlanTypes(previousRule.planTypes));
            return (
              planTypes.length === 0 ||
              previousPlanTypes.size === 0 ||
              planTypes.some((planType) => previousPlanTypes.has(planType))
            );
          });
        if (overlapsPreviousRule) {
          result[`${pathPrefix}.planTypes`] = 'routing_subscription_overlap';
        }
      });
      return result;
    }, {});
  const fixedErrorCooldownErrors = values.fixedErrorCooldowns.reduce<VisualConfigValidationErrors>(
    (result, rule) => {
      const statusCodeError = getOptionalHttpStatusCodeError(rule.statusCode);
      if (statusCodeError) {
        result[`fixedErrorCooldowns.${rule.clientId}.statusCode`] = statusCodeError;
      }
      if (!rule.statusCode.trim() && !rule.messageContains.trim()) {
        result[`fixedErrorCooldowns.${rule.clientId}.statusCode`] =
          'fixed_error_cooldown_match_required';
        result[`fixedErrorCooldowns.${rule.clientId}.messageContains`] =
          'fixed_error_cooldown_match_required';
      }
      const cooldownSecondsError = getPositiveIntegerError(rule.cooldownSeconds);
      if (cooldownSecondsError) {
        result[`fixedErrorCooldowns.${rule.clientId}.cooldownSeconds`] = cooldownSecondsError;
      }
      return result;
    },
    {}
  );
  const nonRetryableErrorErrors = values.nonRetryableErrors.reduce<VisualConfigValidationErrors>(
    (result, rule) => {
      const statusCodeError = getOptionalNonRetryableStatusCodeError(rule.statusCode);
      if (statusCodeError) {
        result[`nonRetryableErrors.${rule.clientId}.statusCode`] = statusCodeError;
      }
      const hasStatusMatcher = Boolean(rule.statusCode.trim() && rule.statusCode.trim() !== '0');
      if (
        !hasStatusMatcher &&
        !rule.type.trim() &&
        !rule.code.trim() &&
        !rule.messageContains.trim()
      ) {
        result[`nonRetryableErrors.${rule.clientId}.match`] = 'non_retryable_error_match_required';
      }
      return result;
    },
    {}
  );
  const oauthRequestScopedErrorErrors: VisualConfigValidationErrors = {};
  Object.entries(values.oauthRequestScopedErrors).forEach(([provider, rules]) => {
    rules.forEach((rule, index) => {
      const issue = validateRequestScopedErrorRule(rule);
      if (issue) {
        oauthRequestScopedErrorErrors[`oauthRequestScopedErrors.${provider}.${index}.${issue}`] =
          issue === 'status'
            ? 'http_status_range'
            : issue === 'action'
              ? 'request_scoped_error_action'
              : 'request_scoped_error_match_required';
      }
    });
  });
  const errorResponseRewriteErrors =
    values.errorResponseRewrites.reduce<VisualConfigValidationErrors>((result, rule) => {
      const authPrioritiesError = getSafeIntegerStringListError(rule.authPriorities ?? []);
      if (authPrioritiesError) {
        result[`errorResponseRewrites.${rule.clientId}.authPriorities`] = authPrioritiesError;
      }
      const statusCodeError = getOptionalNonRetryableStatusCodeError(rule.statusCode);
      if (statusCodeError) {
        result[`errorResponseRewrites.${rule.clientId}.statusCode`] = statusCodeError;
      }
      const hasStatusMatcher = Boolean(rule.statusCode.trim() && rule.statusCode.trim() !== '0');
      if (!hasStatusMatcher && !rule.messageContains.trim()) {
        result[`errorResponseRewrites.${rule.clientId}.statusCode`] =
          'error_response_rewrite_match_required';
        result[`errorResponseRewrites.${rule.clientId}.messageContains`] =
          'error_response_rewrite_match_required';
      }

      const responseStatusCodeError = getOptionalResponseStatusCodeError(rule.responseStatusCode);
      if (responseStatusCodeError) {
        result[`errorResponseRewrites.${rule.clientId}.responseStatusCode`] =
          responseStatusCodeError;
      }
      const hasResponseStatus = Boolean(
        rule.responseStatusCode.trim() && rule.responseStatusCode.trim() !== '0'
      );
      if (!hasResponseStatus && !rule.responseBodyEnabled) {
        result[`errorResponseRewrites.${rule.clientId}.responseStatusCode`] =
          'error_response_rewrite_result_required';
        result[`errorResponseRewrites.${rule.clientId}.responseBody`] =
          'error_response_rewrite_result_required';
      } else if (rule.responseBodyEnabled && parseJsonObject(rule.responseBody) === null) {
        result[`errorResponseRewrites.${rule.clientId}.responseBody`] = 'json_object';
      }
      return result;
    }, {});
  const authModelExclusionErrors = values.authModelExclusions.reduce<VisualConfigValidationErrors>(
    (result, rule) => {
      if (normalizeStringListItems(rule.models).length === 0 && !rule.disableImageGeneration) {
        result[`authModelExclusions.${rule.clientId}.models`] =
          'auth_model_exclusion_models_required';
      }
      const prioritiesError = getIntegerStringListError(rule.priorities);
      const imagePrioritiesError = authImagePriorityError(rule);
      if (imagePrioritiesError) {
        result[`authModelExclusions.${rule.clientId}.disableImageGenerationPriorities`] =
          imagePrioritiesError;
      }
      if (prioritiesError) {
        result[`authModelExclusions.${rule.clientId}.priorities`] = prioritiesError;
      }
      if (
        normalizeAuthModelExclusionProviders(rule.providers).length === 0 &&
        normalizeStringListItems(rule.priorities).length === 0 &&
        normalizeStringListItems(rule.keywordContains).length === 0
      ) {
        result[`authModelExclusions.${rule.clientId}.match`] =
          'auth_model_exclusion_match_required';
      }
      return result;
    },
    {}
  );
  const usageMemoryErrors: VisualConfigValidationErrors = {};
  for (const { field, max, error } of usageMemoryFields) {
    if (parseUsageMemoryInput(values[field], max) === undefined) usageMemoryErrors[field] = error;
  }
  const disabledImageGenerationToolStatusCodeError =
    values.disabledImageGenerationToolAction === 'error'
      ? getOptionalHttpStatusCodeError(values.disabledImageGenerationToolError.statusCode)
      : undefined;

  return {
    port: getPortError(values.port),
    oauthSettings: values.oauthSettings.every(validOAuthWindow) ? undefined : 'oauth_settings',
    rmAccessPath: getManagementAccessPathError(values.rmAccessPath),
    ...captureValidationErrors(values),
    errorLogsMaxFiles: getCapacityIntegerError(values.errorLogsMaxFiles, 0),
    requestLogRetentionMaxTotalSizeMb: getCapacityIntegerError(
      values.requestLogRetentionMaxTotalSizeMb,
      0
    ),
    requestLogRetentionDays:
      getCapacityIntegerError(values.requestLogRetentionDays, 0) ??
      (Number(values.requestLogRetentionDays) > 36_500 ? 'integer_range_0_36500' : undefined),
    logsMaxTotalSizeMb: getNonNegativeIntegerError(values.logsMaxTotalSizeMb),
    logsRetentionDays: getNonNegativeIntegerError(values.logsRetentionDays),
    ...usageMemoryErrors,
    usageStatisticsPersistIntervalSeconds: getNonNegativeIntegerError(
      values.usageStatisticsPersistIntervalSeconds
    ),
    usageStatisticsDetailRetentionDays: getNonNegativeIntegerError(
      values.usageStatisticsDetailRetentionDays
    ),
    usageStatisticsMaxStorageMegabytes: getNonNegativeIntegerError(
      values.usageStatisticsMaxStorageMegabytes
    ),
    requestRetry: getNonNegativeIntegerError(values.requestRetry),
    maxRetryCredentials: getNonNegativeIntegerError(values.maxRetryCredentials),
    maxRetryInterval: getNonNegativeIntegerError(values.maxRetryInterval),
    routingCooldownStatusCode: getOptionalResponseStatusCodeError(values.routingCooldownStatusCode),
    'codexClientTools.cacheTTL': validSearchDuration(values.codexClientTools.cacheTTL)
      ? undefined
      : 'codex_cache_duration',
    'codexClientTools.cacheLimit': validSearchLimit(values.codexClientTools.cacheLimit)
      ? undefined
      : 'codex_cache_limit',
    codexServiceTierRules: codexServiceTiersError(values.codexServiceTierRules)
      ? 'codex_service_tiers'
      : undefined,
    codexStreamBootstrapTimeout: validCodexStreamTimeout(values.codexStreamBootstrapTimeout)
      ? undefined
      : 'codex_stream_bootstrap_timeout',
    codexBaseUrl:
      normalizeCodexBaseUrl(values.codexBaseUrl) === null ? 'codex_base_url' : undefined,
    codexFingerprintSessionIdentityPoolSize: getIntegerRangeError(
      values.codexFingerprintSessionIdentityPoolSize,
      MIN_CODEX_SESSION_IDENTITY_POOL_SIZE,
      MAX_CODEX_SESSION_IDENTITY_POOL_SIZE,
      'integer_range_1_64'
    ),
    cooldownSeconds:
      getIntegerError(values.cooldownSeconds) ||
      Number(values.cooldownSeconds) < -1 ||
      Number(values.cooldownSeconds) > 9223372036
        ? 'integer'
        : undefined,
    noCooldownStatusCodes: getHttpStatusListError(values.noCooldownStatusCodes),
    chatgptWebImageUsageModelProfiles: imageUsageProfilesInvalid(
      values.chatgptWebImageUsageProfile,
      values.chatgptWebImageUsageModelProfiles,
      values.chatgptWebImageModels,
      values.images.imageModel
    )
      ? 'image_usage_profiles'
      : undefined,
    chatgptWebModelOutputFormats: imageFormatsInvalid(
      values.chatgptWebModelOutputFormats,
      values.chatgptWebImageModels,
      values.images.imageModel
    )
      ? 'image_output_formats'
      : undefined,
    chatgptWebAutoDeleteDeadPriorities: getSafeIntegerStringListError(
      values.chatgptWebAutoDeleteDeadPriorities
    ),
    chatgptWebAutoReloginWorkers: getIntegerRangeError(
      values.chatgptWebAutoReloginWorkers,
      1,
      256,
      'integer_range_1_256'
    ),
    chatgptWebAutoReloginQueueSize: getIntegerRangeError(
      values.chatgptWebAutoReloginQueueSize,
      1,
      1_000_000,
      'integer_range_1_1000000'
    ),
    chatgptWebManualReloginConcurrency: getCapacityIntegerError(
      values.chatgptWebManualReloginConcurrency,
      1
    ),
    chatgptWebGIFAspectRatioMaxErrorPercent: values.chatgptWebGIFAspectRatioMaxErrorPercent.trim()
      ? getNumberRangeError(
          values.chatgptWebGIFAspectRatioMaxErrorPercent,
          0,
          10,
          'number_range_0_10'
        )
      : undefined,
    chatgptWebAspectRatioMaxErrorPercent: getNumberRangeError(
      values.chatgptWebAspectRatioMaxErrorPercent,
      0,
      10,
      'number_range_0_10'
    ),
    chatgptWebMaxResizeEdgePixels: getIntegerRangeError(
      values.chatgptWebMaxResizeEdgePixels,
      1,
      3840,
      'integer_range_1_3840'
    ),
    chatgptWebImageReasoningMode: ![
      'auto',
      'instant',
      'low',
      'medium',
      'high',
      'xhigh',
      '',
    ].includes(values.chatgptWebImageReasoningMode.trim().toLowerCase())
      ? 'image_reasoning_mode'
      : values.chatgptWebImageReasoningMode.trim().toLowerCase() === 'instant' &&
          !['', 'auto'].includes(values.chatgptWebImageUpstreamModel.trim())
        ? 'image_instant_requires_auto'
        : undefined,
    chatgptWebStrictSize:
      values.chatgptWebStrictSize && !values.chatgptWebAdaptSizeToAspectRatio
        ? 'strict_size_requires_aspect_adaptation'
        : undefined,
    chatgptWebResizeToRequestedSize:
      values.chatgptWebResizeToRequestedSize && !values.chatgptWebAdaptSizeToAspectRatio
        ? 'resize_requires_aspect_adaptation'
        : undefined,
    chatgptWebResizeFilter: ['catmull-rom', 'approx-bilinear'].includes(
      values.chatgptWebResizeFilter
    )
      ? undefined
      : 'resize_filter',
    chatgptWebMaxImageResponseMegabytes: getIntegerRangeError(
      values.chatgptWebMaxImageResponseMegabytes,
      1,
      256,
      'integer_range_1_256'
    ),
    chatgptWebNAggregationMaxRetries: getIntegerRangeError(
      values.chatgptWebNAggregationMaxRetries,
      0,
      3,
      'integer_range_0_3'
    ),
    chatgptWebMaxN: getIntegerRangeError(values.chatgptWebMaxN, 1, 10, 'integer_range_1_10'),
    chatgptWebNAggregationConcurrency: getIntegerRangeError(
      values.chatgptWebNAggregationConcurrency,
      1,
      10,
      'integer_range_1_10'
    ),
    chatgptWebImageMaxInFlight: getCapacityIntegerError(values.chatgptWebImageMaxInFlight, 1),
    chatgptWebImageAdmissionQueueSize: getCapacityIntegerError(
      values.chatgptWebImageAdmissionQueueSize,
      0
    ),
    chatgptWebImageAdmissionWaitMilliseconds: getCapacityIntegerError(
      values.chatgptWebImageAdmissionWaitMilliseconds,
      0
    ),
    chatgptWebImageMaxFinalizers: getCapacityIntegerError(values.chatgptWebImageMaxFinalizers, 1),
    chatgptWebImageCompletionReserveMegabytes: getCapacityIntegerError(
      values.chatgptWebImageCompletionReserveMegabytes,
      0
    ),
    chatgptWebImageMemoryCapacityMegabytes: getCapacityIntegerError(
      values.chatgptWebImageMemoryCapacityMegabytes,
      1
    ),
    chatgptWebImagePollConcurrency: getCapacityIntegerError(
      values.chatgptWebImagePollConcurrency,
      1
    ),
    chatgptWebImagePollStallSeconds: getIntegerRangeError(
      values.chatgptWebImagePollStallSeconds,
      30,
      3600,
      'integer_range_30_3600'
    ),
    chatgptWebImageRequestTimeoutSeconds: getIntegerRangeError(
      values.chatgptWebImageRequestTimeoutSeconds,
      0,
      86400,
      'integer_range_0_86400'
    ),
    chatgptWebImageBootstrapTimeoutSeconds: getIntegerRangeError(
      values.chatgptWebImageBootstrapTimeoutSeconds,
      0,
      3600,
      'integer_range_0_3600'
    ),
    chatgptWebImageBootstrapRetries: getIntegerRangeError(
      values.chatgptWebImageBootstrapRetries,
      0,
      5,
      'integer_range_0_5'
    ),
    'images.codexRequestTimeoutSeconds': getIntegerRangeError(
      values.images.codexRequestTimeoutSeconds,
      0,
      86400,
      'integer_range_0_86400'
    ),
    chatgptWebImageMemoryFinalizerConcurrency: getCapacityIntegerError(
      values.chatgptWebImageMemoryFinalizerConcurrency,
      1
    ),
    routingFillFirstRange: routingFillFirstRangeError,
    routingFillFirstPerAuthRpm: routingFillFirstPerAuthRpmError,
    ...admissionErrors,
    routingPerAuthRequestLimit: routingPerAuthRequestLimitError,
    routingPerAuthRequestWindowMinutes: routingPerAuthRequestWindowMinutesError,
    ...routingPriorityOverrideErrors,
    ...fixedErrorCooldownErrors,
    ...errorResponseRewriteErrors,
    ...codexLiveMediaErrors(values.codexLiveMediaRelay),
    videoBindingTTL: validVideoBindingTTL(values.videoBindingTTL) ? undefined : 'video_binding_ttl',
    network: networkErrors(values.network).size ? 'network_settings_invalid' : undefined,
    ...grokConfigErrors(values.grok),
    codexTimeContext: validTimeContext(values.codexTimeContext) ? undefined : 'codex_time_context',
    codexAutoCookie:
      values.codexAutoCookie && autoCookieConflict(values.codexStateOverride)
        ? 'codex_auto_cookie_conflict'
        : undefined,
    codexStateOverride:
      codexStateError(values.codexStateOverride) ||
      (values.codexStateOverride.enabled &&
        values.codexTurnStatePolicy === 'strip' &&
        stateNeedsTurnState(values.codexStateOverride))
        ? 'codex_state_override'
        : undefined,
    codexQuotaAutoDisable: codexQuotaAutoDisableError(values.codexQuotaAutoDisable)
      ? 'codex_quota_auto_disable'
      : undefined,
    codexResponseGuard: responseGuardError(values.codexResponseGuard)
      ? 'codex_response_guard'
      : undefined,
    responseModelRewrite: responseModelRewriteError(values.responseModelRewrite)
      ? 'integer_list'
      : undefined,
    ...nonRetryableErrorErrors,
    ...oauthRequestScopedErrorErrors,
    ...authModelExclusionErrors,
    'disabledImageGenerationToolError.statusCode': disabledImageGenerationToolStatusCodeError,
    'authMaintenance.scanIntervalSeconds': getNonNegativeIntegerError(
      values.authMaintenance.scanIntervalSeconds
    ),
    'authMaintenance.deleteIntervalSeconds': getNonNegativeIntegerError(
      values.authMaintenance.deleteIntervalSeconds
    ),
    'authMaintenance.deleteStatusCodes': getIntegerListError(
      values.authMaintenance.deleteStatusCodes
    ),
    'authMaintenance.quotaStrikeThreshold': getNonNegativeIntegerError(
      values.authMaintenance.quotaStrikeThreshold
    ),
    'authMaintenance.disableQuotaStrikeThreshold': getNonNegativeIntegerError(
      values.authMaintenance.disableQuotaStrikeThreshold
    ),
    'images.unsupportedStatusCode': getHttpStatusRangeError(values.images.unsupportedStatusCode),
    'images.streamFlushIntervalMs': getNonNegativeIntegerError(values.images.streamFlushIntervalMs),
    'images.streamFlushMinBytes': getNonNegativeIntegerError(values.images.streamFlushMinBytes),
    'images.native.generations.unsupportedModelStatusCode': getHttpStatusRangeError(
      values.images.native.generations.unsupportedModelStatusCode
    ),
    'images.native.edits.unsupportedModelStatusCode': getHttpStatusRangeError(
      values.images.native.edits.unsupportedModelStatusCode
    ),
    'streaming.keepaliveSeconds': values.streaming.keepaliveSeconds.trim()
      ? getIntegerRangeError(
          values.streaming.keepaliveSeconds,
          0,
          9223372036,
          'integer_range_0_9223372036'
        )
      : undefined,
    'streaming.bootstrapRetries': getNonNegativeIntegerError(values.streaming.bootstrapRetries),
    'streaming.streamFlushIntervalMs': getNonNegativeIntegerError(
      values.streaming.streamFlushIntervalMs
    ),
    'streaming.streamFlushMinBytes': getNonNegativeIntegerError(
      values.streaming.streamFlushMinBytes
    ),
    'streaming.nonstreamKeepaliveInterval': getNonNegativeIntegerError(
      values.streaming.nonstreamKeepaliveInterval
    ),
  };
}
