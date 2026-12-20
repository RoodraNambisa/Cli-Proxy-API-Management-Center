import type { VisualConfigValidationErrors, VisualConfigValues } from '@/types/visualConfig';
import {
  authImagePriorityError,
  normalizeAuthModelExclusionProviders,
} from '@/utils/authModelExclusions';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import { parseJsonObject } from './errors';
import { normalizeStringListItems } from './yaml';
import {
  getOptionalHttpStatusCodeError,
  getOptionalResponseStatusCodeError,
  getSafeIntegerStringListError,
} from './validationNumbers';

function getOptionalNonRetryableStatusCodeError(value: string): 'http_status_code' | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '0') return undefined;
  return getOptionalHttpStatusCodeError(value);
}

function getIntegerStringListError(values: string[]): 'integer_list' | undefined {
  return values.every((value) => {
    const trimmed = value.trim();
    return !trimmed || /^-?\d+$/.test(trimmed);
  })
    ? undefined
    : 'integer_list';
}

function getPositiveIntegerError(value: string): 'positive_integer' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'positive_integer';
  if (!/^\d+$/.test(trimmed)) return 'positive_integer';
  return Number(trimmed) > 0 ? undefined : 'positive_integer';
}

export function validateFixedCooldowns(
  rules: VisualConfigValues['fixedErrorCooldowns'],
  errors: VisualConfigValidationErrors
) {
  rules.forEach((rule) => {
    const path = `fixedErrorCooldowns.${rule.clientId}`;
    const statusCodeError = getOptionalHttpStatusCodeError(rule.statusCode);
    if (statusCodeError) {
      errors[`${path}.statusCode`] = statusCodeError;
    }
    if (!rule.statusCode.trim() && !rule.messageContains.trim()) {
      errors[`${path}.statusCode`] = 'fixed_error_cooldown_match_required';
      errors[`${path}.messageContains`] = 'fixed_error_cooldown_match_required';
    }
    const cooldownSecondsError = getPositiveIntegerError(rule.cooldownSeconds);
    if (cooldownSecondsError) {
      errors[`${path}.cooldownSeconds`] = cooldownSecondsError;
    }
  });
}

export function validateResponseRewrites(
  rules: VisualConfigValues['errorResponseRewrites'],
  errors: VisualConfigValidationErrors
) {
  rules.forEach((rule) => {
    const path = `errorResponseRewrites.${rule.clientId}`;
    const authPrioritiesError = getSafeIntegerStringListError(rule.authPriorities ?? []);
    if (authPrioritiesError) {
      errors[`${path}.authPriorities`] = authPrioritiesError;
    }
    const statusCodeError = getOptionalNonRetryableStatusCodeError(rule.statusCode);
    if (statusCodeError) {
      errors[`${path}.statusCode`] = statusCodeError;
    }
    const hasStatusMatcher = Boolean(rule.statusCode.trim() && rule.statusCode.trim() !== '0');
    if (!hasStatusMatcher && !rule.messageContains.trim()) {
      errors[`${path}.statusCode`] = 'error_response_rewrite_match_required';
      errors[`${path}.messageContains`] = 'error_response_rewrite_match_required';
    }

    const responseStatusCodeError = getOptionalResponseStatusCodeError(rule.responseStatusCode);
    if (responseStatusCodeError) {
      errors[`${path}.responseStatusCode`] = responseStatusCodeError;
    }
    const hasResponseStatus = Boolean(
      rule.responseStatusCode.trim() && rule.responseStatusCode.trim() !== '0'
    );
    if (!hasResponseStatus && !rule.responseBodyEnabled) {
      errors[`${path}.responseStatusCode`] = 'error_response_rewrite_result_required';
      errors[`${path}.responseBody`] = 'error_response_rewrite_result_required';
    } else if (rule.responseBodyEnabled && parseJsonObject(rule.responseBody) === null) {
      errors[`${path}.responseBody`] = 'json_object';
    }
  });
}

export function validateNonRetryableErrors(
  rules: VisualConfigValues['nonRetryableErrors'],
  errors: VisualConfigValidationErrors
) {
  rules.forEach((rule) => {
    const path = `nonRetryableErrors.${rule.clientId}`;
    const statusCodeError = getOptionalNonRetryableStatusCodeError(rule.statusCode);
    if (statusCodeError) {
      errors[`${path}.statusCode`] = statusCodeError;
    }
    const hasStatusMatcher = Boolean(rule.statusCode.trim() && rule.statusCode.trim() !== '0');
    if (
      !hasStatusMatcher &&
      !rule.type.trim() &&
      !rule.code.trim() &&
      !rule.messageContains.trim()
    ) {
      errors[`${path}.match`] = 'non_retryable_error_match_required';
    }
  });
}

export function validateOAuthErrors(
  byProvider: VisualConfigValues['oauthRequestScopedErrors'],
  errors: VisualConfigValidationErrors
) {
  Object.entries(byProvider).forEach(([provider, rules]) => {
    rules.forEach((rule, index) => {
      const issue = validateRequestScopedErrorRule(rule);
      if (issue) {
        errors[`oauthRequestScopedErrors.${provider}.${index}.${issue}`] =
          issue === 'status'
            ? 'http_status_range'
            : issue === 'action'
              ? 'request_scoped_error_action'
              : 'request_scoped_error_match_required';
      }
    });
  });
}

export function validateExclusions(
  rules: VisualConfigValues['authModelExclusions'],
  errors: VisualConfigValidationErrors
) {
  rules.forEach((rule) => {
    const path = `authModelExclusions.${rule.clientId}`;
    if (normalizeStringListItems(rule.models).length === 0 && !rule.disableImageGeneration) {
      errors[`${path}.models`] = 'auth_model_exclusion_models_required';
    }
    const prioritiesError = getIntegerStringListError(rule.priorities);
    const imagePrioritiesError = authImagePriorityError(rule);
    if (imagePrioritiesError) {
      errors[`${path}.disableImageGenerationPriorities`] = imagePrioritiesError;
    }
    if (prioritiesError) {
      errors[`${path}.priorities`] = prioritiesError;
    }
    if (
      normalizeAuthModelExclusionProviders(rule.providers).length === 0 &&
      normalizeStringListItems(rule.priorities).length === 0 &&
      normalizeStringListItems(rule.keywordContains).length === 0
    ) {
      errors[`${path}.match`] = 'auth_model_exclusion_match_required';
    }
  });
}
