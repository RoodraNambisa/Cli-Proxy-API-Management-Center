import { captureValidationErrors } from '@/domain/config/requestCapture';
import { parseUsageMemoryInput, usageMemoryFields } from '@/domain/config/usageMemory';
import { validOAuthWindow } from '@/utils/oauthSettings';
import { networkErrors, validVideoBindingTTL } from '@/domain/network/settings';
import { validSearchDuration, validSearchLimit } from '@/utils/codexClientTools';
import { codexServiceTiersError } from '@/utils/codexServiceTiers';
import { validTimeContext } from '@/domain/proxy/settings';
import { autoCookieConflict } from '@/utils/codexAutoCookie';
import { normalizeCodexBaseUrl } from '@/utils/codexUpstream';
import { responseGuardError } from '@/utils/codexResponseGuard';
import { stateNeedsTurnState } from '@/utils/codexStateStrategy';
import { codexStateError } from '@/utils/codexStateOverride';
import { codexQuotaAutoDisableError } from '@/utils/codexQuotaAutoDisable';
import { grokConfigErrors } from '@/utils/grokConfig';
import { responseModelRewriteError } from '@/utils/responseModelRewrite';
import { codexLiveMediaErrors } from '@/utils/codexLiveMedia';
import { validCodexStreamTimeout } from '@/utils/codexStreamTimeout';
import type { VisualConfigValues, VisualConfigValidationErrors } from '@/types/visualConfig';
import {
  MAX_CODEX_SESSION_IDENTITY_POOL_SIZE,
  MIN_CODEX_SESSION_IDENTITY_POOL_SIZE,
} from '@/types/config';
import {
  validateExclusions,
  validateFixedCooldowns,
  validateNonRetryableErrors,
  validateOAuthErrors,
  validateResponseRewrites,
} from './validateErrorPolicy';
import { validateChatGPTWeb, validateImageCapacity, validateImages } from './validateImages';
import { validateRouting } from './validateRouting';
import {
  getCapacityIntegerError,
  getNonNegativeIntegerError,
  getIntegerError,
  getIntegerRangeError,
  getIntegerListError,
  getHttpStatusListError,
  getOptionalHttpStatusCodeError,
  getOptionalResponseStatusCodeError,
} from './validationNumbers';

function getPortError(value: string): 'port_range' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return 'port_range';
  const parsed = Number(trimmed);
  return parsed >= 1 && parsed <= 65535 ? undefined : 'port_range';
}

function getManagementAccessPathError(value: string): 'management_access_path' | undefined {
  const normalized = value.trim().replace(/^\/+|\/+$/g, '');
  if (!normalized) return undefined;
  if (normalized.length > 128) return 'management_access_path';
  if (normalized === '.' || normalized === '..') return 'management_access_path';
  return /^[A-Za-z0-9._-]+$/.test(normalized) ? undefined : 'management_access_path';
}

function validateObservability(values: VisualConfigValues, errors: VisualConfigValidationErrors) {
  errors.errorLogsMaxFiles = getCapacityIntegerError(values.errorLogsMaxFiles, 0);
  errors.requestLogRetentionMaxTotalSizeMb = getCapacityIntegerError(
    values.requestLogRetentionMaxTotalSizeMb,
    0
  );
  errors.requestLogRetentionDays =
    getCapacityIntegerError(values.requestLogRetentionDays, 0) ??
    (Number(values.requestLogRetentionDays) > 36_500 ? 'integer_range_0_36500' : undefined);
  errors.logsMaxTotalSizeMb = getNonNegativeIntegerError(values.logsMaxTotalSizeMb);
  errors.logsRetentionDays = getNonNegativeIntegerError(values.logsRetentionDays);
  for (const { field, max, error } of usageMemoryFields) {
    if (parseUsageMemoryInput(values[field], max) === undefined) errors[field] = error;
  }
  errors.usageStatisticsPersistIntervalSeconds = getNonNegativeIntegerError(
    values.usageStatisticsPersistIntervalSeconds
  );
  errors.usageStatisticsDetailRetentionDays = getNonNegativeIntegerError(
    values.usageStatisticsDetailRetentionDays
  );
  errors.usageStatisticsMaxStorageMegabytes = getNonNegativeIntegerError(
    values.usageStatisticsMaxStorageMegabytes
  );
}

function validateRequestPolicy(values: VisualConfigValues, errors: VisualConfigValidationErrors) {
  errors.requestRetry = getNonNegativeIntegerError(values.requestRetry);
  errors.maxRetryCredentials = getNonNegativeIntegerError(values.maxRetryCredentials);
  errors.maxRetryInterval = getNonNegativeIntegerError(values.maxRetryInterval);
  errors.routingCooldownStatusCode = getOptionalResponseStatusCodeError(
    values.routingCooldownStatusCode
  );
  errors['codexClientTools.cacheTTL'] = validSearchDuration(values.codexClientTools.cacheTTL)
    ? undefined
    : 'codex_cache_duration';
  errors['codexClientTools.cacheLimit'] = validSearchLimit(values.codexClientTools.cacheLimit)
    ? undefined
    : 'codex_cache_limit';
  errors.codexServiceTierRules = codexServiceTiersError(values.codexServiceTierRules)
    ? 'codex_service_tiers'
    : undefined;
  errors.codexStreamBootstrapTimeout = validCodexStreamTimeout(values.codexStreamBootstrapTimeout)
    ? undefined
    : 'codex_stream_bootstrap_timeout';
  errors.codexBaseUrl =
    normalizeCodexBaseUrl(values.codexBaseUrl) === null ? 'codex_base_url' : undefined;
  errors.codexFingerprintSessionIdentityPoolSize = getIntegerRangeError(
    values.codexFingerprintSessionIdentityPoolSize,
    MIN_CODEX_SESSION_IDENTITY_POOL_SIZE,
    MAX_CODEX_SESSION_IDENTITY_POOL_SIZE,
    'integer_range_1_64'
  );
  errors.cooldownSeconds =
    getIntegerError(values.cooldownSeconds) ||
    Number(values.cooldownSeconds) < -1 ||
    Number(values.cooldownSeconds) > 9223372036
      ? 'integer'
      : undefined;
  errors.noCooldownStatusCodes = getHttpStatusListError(values.noCooldownStatusCodes);
}

function validateProviderState(values: VisualConfigValues, errors: VisualConfigValidationErrors) {
  errors.codexTimeContext = validTimeContext(values.codexTimeContext)
    ? undefined
    : 'codex_time_context';
  errors.codexAutoCookie =
    values.codexAutoCookie && autoCookieConflict(values.codexStateOverride)
      ? 'codex_auto_cookie_conflict'
      : undefined;
  errors.codexStateOverride =
    codexStateError(values.codexStateOverride) ||
    (values.codexStateOverride.enabled &&
      values.codexTurnStatePolicy === 'strip' &&
      stateNeedsTurnState(values.codexStateOverride))
      ? 'codex_state_override'
      : undefined;
  errors.codexQuotaAutoDisable = codexQuotaAutoDisableError(values.codexQuotaAutoDisable)
    ? 'codex_quota_auto_disable'
    : undefined;
  errors.codexResponseGuard = responseGuardError(values.codexResponseGuard)
    ? 'codex_response_guard'
    : undefined;
}

function validateMaintenance(values: VisualConfigValues, errors: VisualConfigValidationErrors) {
  errors['disabledImageGenerationToolError.statusCode'] =
    values.disabledImageGenerationToolAction === 'error'
      ? getOptionalHttpStatusCodeError(values.disabledImageGenerationToolError.statusCode)
      : undefined;
  errors['authMaintenance.scanIntervalSeconds'] = getNonNegativeIntegerError(
    values.authMaintenance.scanIntervalSeconds
  );
  errors['authMaintenance.deleteIntervalSeconds'] = getNonNegativeIntegerError(
    values.authMaintenance.deleteIntervalSeconds
  );
  errors['authMaintenance.deleteStatusCodes'] = getIntegerListError(
    values.authMaintenance.deleteStatusCodes
  );
  errors['authMaintenance.quotaStrikeThreshold'] = getNonNegativeIntegerError(
    values.authMaintenance.quotaStrikeThreshold
  );
  errors['authMaintenance.disableQuotaStrikeThreshold'] = getNonNegativeIntegerError(
    values.authMaintenance.disableQuotaStrikeThreshold
  );
}

function validateStreaming(
  streaming: VisualConfigValues['streaming'],
  errors: VisualConfigValidationErrors
) {
  errors['streaming.keepaliveSeconds'] = streaming.keepaliveSeconds.trim()
    ? getIntegerRangeError(streaming.keepaliveSeconds, 0, 9223372036, 'integer_range_0_9223372036')
    : undefined;
  errors['streaming.bootstrapRetries'] = getNonNegativeIntegerError(streaming.bootstrapRetries);
  errors['streaming.streamFlushIntervalMs'] = getNonNegativeIntegerError(
    streaming.streamFlushIntervalMs
  );
  errors['streaming.streamFlushMinBytes'] = getNonNegativeIntegerError(
    streaming.streamFlushMinBytes
  );
  errors['streaming.nonstreamKeepaliveInterval'] = getNonNegativeIntegerError(
    streaming.nonstreamKeepaliveInterval
  );
}

export function getVisualConfigValidationErrors(
  values: VisualConfigValues,
  baseline: VisualConfigValues = values
): VisualConfigValidationErrors {
  // Preserve display order and the distinction between fixed fields (even
  // when valid) and dynamic row paths, which only exist for actual issues.
  const errors: VisualConfigValidationErrors = {
    port: getPortError(values.port),
    oauthSettings: values.oauthSettings.every(validOAuthWindow) ? undefined : 'oauth_settings',
    rmAccessPath: getManagementAccessPathError(values.rmAccessPath),
    ...captureValidationErrors(values),
  };
  validateObservability(values, errors);
  validateRequestPolicy(values, errors);
  validateChatGPTWeb(values, errors);
  validateImageCapacity(values, errors);
  validateRouting(values, baseline, errors);
  validateFixedCooldowns(values.fixedErrorCooldowns, errors);
  validateResponseRewrites(values.errorResponseRewrites, errors);

  Object.assign(errors, codexLiveMediaErrors(values.codexLiveMediaRelay));
  errors.videoBindingTTL = validVideoBindingTTL(values.videoBindingTTL)
    ? undefined
    : 'video_binding_ttl';
  errors.network = networkErrors(values.network).size ? 'network_settings_invalid' : undefined;
  Object.assign(errors, grokConfigErrors(values.grok));
  validateProviderState(values, errors);
  errors.responseModelRewrite = responseModelRewriteError(values.responseModelRewrite)
    ? 'integer_list'
    : undefined;
  validateNonRetryableErrors(values.nonRetryableErrors, errors);
  validateOAuthErrors(values.oauthRequestScopedErrors, errors);
  validateExclusions(values.authModelExclusions, errors);
  validateMaintenance(values, errors);
  validateImages(values.images, errors);
  validateStreaming(values.streaming, errors);
  return errors;
}
