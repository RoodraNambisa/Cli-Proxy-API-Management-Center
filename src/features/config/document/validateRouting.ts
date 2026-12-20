import { defaultRoutingAdmission, type QueueSettings } from '@/features/traffic/types';
import { normalizeRoutingCredentials, validRoutingCredential } from '@/utils/routingCredentials';
import type {
  RoutingPriorityOverrideVisualEntry,
  RoutingSubscriptionOverrideVisualEntry,
  VisualConfigValidationErrors,
  VisualConfigValues,
} from '@/types/visualConfig';
import { normalizeRoutingPlanTypes, routingProviderScopesOverlap } from './routing';
import {
  parsePositiveIntegerString,
  parseIntegerString,
  parseNonNegativeIntegerString,
} from './yaml';
import {
  getCapacityIntegerError,
  getIntegerError,
  getIntegerRangeError,
} from './validationNumbers';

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

function validateLimits(
  rule: RoutingPriorityOverrideVisualEntry | RoutingSubscriptionOverrideVisualEntry,
  path: string,
  errors: VisualConfigValidationErrors,
  queue?: QueueSettings
) {
  const concurrency = optionalRoutingLimit(rule.perAuthConcurrency);
  if (concurrency) errors[`${path}.perAuthConcurrency`] = concurrency;
  if (queue) validateQueue(errors, `${path}.queue`, queue);
  const limit = optionalRoutingLimit(rule.perAuthRequestLimit);
  if (limit) errors[`${path}.perAuthRequestLimit`] = limit;
  const windowError = optionalRoutingLimit(rule.perAuthRequestWindowMinutes, 1);
  if (windowError) errors[`${path}.perAuthRequestWindowMinutes`] = windowError;
}

type SubscriptionScope = {
  credentials: string[];
  providers: string[];
  planTypes: string[];
};

function scopesOverlap(previous: SubscriptionScope, current: SubscriptionScope) {
  // Credential-specific rules and general rules are distinct scopes.
  if (Boolean(previous.credentials.length) !== Boolean(current.credentials.length)) return false;
  if (
    current.credentials.length &&
    !current.credentials.some((value) => previous.credentials.includes(value))
  )
    return false;
  if (!routingProviderScopesOverlap(previous.providers, current.providers)) return false;
  return (
    !current.planTypes.length ||
    !previous.planTypes.length ||
    current.planTypes.some((plan) => previous.planTypes.includes(plan))
  );
}

function validateSubscriptions(
  rules: RoutingSubscriptionOverrideVisualEntry[],
  parent: string,
  errors: VisualConfigValidationErrors
) {
  if (!rules.length) return;
  const previous: SubscriptionScope[] = [];
  rules.forEach((rule) => {
    const path = `${parent}.subscriptionOverrides.${rule.clientId}`;
    const planTypes = normalizeRoutingPlanTypes(rule.planTypes);
    const credentials = normalizeRoutingCredentials(rule.credentials ?? []);
    if (credentials.length > 1024 || credentials.some((value) => !validRoutingCredential(value))) {
      errors[`${path}.credentials`] = 'routing_credentials_invalid';
    }
    if (
      !planTypes.length &&
      rule.providers.every((provider) => !provider.trim()) &&
      !credentials.length
    ) {
      errors[`${path}.planTypes`] = 'routing_subscription_plan_required';
    }
    validateLimits(rule, path, errors);
    if (
      !rule.perAuthRequestLimit.trim() &&
      !rule.perAuthRequestWindowMinutes.trim() &&
      !rule.perAuthConcurrency?.trim()
    ) {
      errors[`${path}.perAuthRequestLimit`] = 'routing_subscription_limit_required';
      errors[`${path}.perAuthRequestWindowMinutes`] = 'routing_subscription_limit_required';
    }
    // Normalize each row once. Only the later row receives an overlap issue.
    const scope = { planTypes, credentials, providers: rule.providers };
    if (previous.some((prior) => scopesOverlap(prior, scope))) {
      errors[`${path}.planTypes`] = 'routing_subscription_overlap';
    }
    previous.push(scope);
  });
}

type RoutingValues = Pick<
  VisualConfigValues,
  | 'routingStrategy'
  | 'routingFillFirstRange'
  | 'routingFillFirstPerAuthRpm'
  | 'routingPriorityOverrides'
  | 'routingAdmission'
  | 'routingPerAuthRequestLimit'
  | 'routingPerAuthRequestWindowMinutes'
>;

function validateFillFirst(
  values: RoutingValues,
  baseline: RoutingValues,
  errors: VisualConfigValidationErrors
) {
  const range = parsePositiveIntegerString(values.routingFillFirstRange) ?? 1;
  const rpm = parseNonNegativeIntegerString(values.routingFillFirstPerAuthRpm) ?? 0;
  const active = values.routingStrategy === 'fill-first';
  // Preserve inactive legacy controls until edited, including when switching strategy.
  const rangeError =
    active || values.routingFillFirstRange !== baseline.routingFillFirstRange
      ? getCapacityIntegerError(values.routingFillFirstRange, 1)
      : undefined;
  const rpmError =
    active || values.routingFillFirstPerAuthRpm !== baseline.routingFillFirstPerAuthRpm
      ? optionalRoutingLimit(values.routingFillFirstPerAuthRpm)
      : undefined;
  const conflict = active && !rangeError && !rpmError && range > 1 && rpm > 0;
  errors.routingFillFirstRange = conflict ? 'fill_first_controls_conflict' : rangeError;
  errors.routingFillFirstPerAuthRpm = conflict ? 'fill_first_controls_conflict' : rpmError;
  return { active, range, rpm };
}

function validateOverrides(
  rules: RoutingPriorityOverrideVisualEntry[],
  baseline: RoutingPriorityOverrideVisualEntry[],
  fill: ReturnType<typeof validateFillFirst>,
  errors: VisualConfigValidationErrors
) {
  if (!rules.length) return;
  const priorityCounts = new Map<number, number>();
  rules.forEach((rule) => {
    const priority = parseIntegerString(rule.priority);
    if (priority !== null) priorityCounts.set(priority, (priorityCounts.get(priority) ?? 0) + 1);
  });
  const savedRules = new Map<string, RoutingPriorityOverrideVisualEntry>();
  baseline.forEach((rule) => savedRules.set(rule.clientId, rule));
  rules.forEach((rule) => {
    const path = `routingPriorityOverrides.${rule.clientId}`;
    if (rule.codex?.['session-identity-pool-size'] !== undefined) {
      const error = getIntegerRangeError(
        String(rule.codex['session-identity-pool-size']),
        1,
        64,
        'integer_range_1_64'
      );
      if (error) errors[`${path}.codex`] = error;
    }
    if (rule.codex?.['user-agent'] && /[\r\n\0]/.test(rule.codex['user-agent']))
      errors[`${path}.codex`] = 'codex_identity_user_agent';
    const priorityError = getIntegerError(rule.priority);
    const priority = parseIntegerString(rule.priority);
    if (priorityError) {
      errors[`${path}.priority`] = priorityError;
    } else if (priority !== null && (priorityCounts.get(priority) ?? 0) > 1) {
      errors[`${path}.priority`] = 'priority_duplicate';
    }
    const maxRetryCredentialsError = optionalRoutingLimit(rule.maxRetryCredentials);
    if (maxRetryCredentialsError) {
      errors[`${path}.maxRetryCredentials`] = maxRetryCredentialsError;
    }
    const active = rule.strategy ? rule.strategy === 'fill-first' : fill.active;
    const saved = savedRules.get(rule.clientId);
    const rangeError =
      active || rule.fillFirstRange !== saved?.fillFirstRange
        ? optionalRoutingLimit(rule.fillFirstRange, 1)
        : undefined;
    if (rangeError) errors[`${path}.fillFirstRange`] = rangeError;
    const rpmError =
      active || rule.fillFirstPerAuthRpm !== saved?.fillFirstPerAuthRpm
        ? optionalRoutingLimit(rule.fillFirstPerAuthRpm)
        : undefined;
    if (rpmError) errors[`${path}.fillFirstPerAuthRpm`] = rpmError;
    validateLimits(rule, path, errors, rule.queue);
    if (active && !rangeError && !rpmError) {
      const hasRange = !!rule.fillFirstRange.trim();
      const hasRpm = !!rule.fillFirstPerAuthRpm.trim();
      const range = hasRange ? (parsePositiveIntegerString(rule.fillFirstRange) ?? 1) : fill.range;
      const rpm = hasRpm
        ? (parseNonNegativeIntegerString(rule.fillFirstPerAuthRpm) ?? 0)
        : fill.rpm;
      if ((hasRange || hasRpm || !fill.active) && range > 1 && rpm > 0) {
        errors[`${path}.fillFirstRange`] = 'fill_first_controls_conflict';
        errors[`${path}.fillFirstPerAuthRpm`] = 'fill_first_controls_conflict';
      }
    }
    validateSubscriptions(rule.subscriptionOverrides, path, errors);
  });
}

export function validateRouting(
  values: RoutingValues,
  baseline: RoutingValues,
  errors: VisualConfigValidationErrors
) {
  const fill = validateFillFirst(values, baseline, errors);
  const admission = values.routingAdmission ?? defaultRoutingAdmission();
  errors.routingAdmission = getCapacityIntegerError(String(admission.concurrency), 0);
  errors['routingAdmission.maxQueuedRequests'] = getCapacityIntegerError(
    String(admission.maxQueuedRequests),
    0
  );
  errors['routingAdmission.maxQueuedBytes'] = getCapacityIntegerError(
    String(admission.maxQueuedBytes),
    0
  );
  validateQueue(errors, 'routingAdmission.queue', admission.queue);
  errors.routingPerAuthRequestLimit = optionalRoutingLimit(values.routingPerAuthRequestLimit);
  errors.routingPerAuthRequestWindowMinutes = getCapacityIntegerError(
    values.routingPerAuthRequestWindowMinutes,
    1
  );
  validateOverrides(
    values.routingPriorityOverrides,
    baseline.routingPriorityOverrides,
    fill,
    errors
  );
}
