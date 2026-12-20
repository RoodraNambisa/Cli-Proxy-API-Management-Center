import {
  normalizeCooldownStatusCode,
  type Config,
  type RoutingPriorityOverrideConfig,
  type RoutingSubscriptionOverrideConfig,
} from '@/types/config';
import { readTierPolicy } from '@/utils/serviceTierPolicy';
import * as scalars from './transformScalars';

const {
  isRecord,
  normalizeBoolean,
  normalizeNumber,
  normalizeString,
  normalizeStringArray,
  preferredField,
} = scalars;

function routingLimit(value: unknown, min: 0 | 1) {
  const limit = normalizeNumber(value);
  return limit !== undefined && Number.isSafeInteger(limit) && limit >= min ? limit : undefined;
}

// Overrides distinguish three cases: omitted, explicitly reset, or a valid limit.
function overrideLimit(value: unknown, min: 0 | 1) {
  return value === null ? null : routingLimit(value, min);
}

function applyRequestLimits(
  item: Record<string, unknown>,
  entry: RoutingPriorityOverrideConfig | RoutingSubscriptionOverrideConfig
) {
  const limit = overrideLimit(
    Object.prototype.hasOwnProperty.call(item, 'per-auth-request-limit')
      ? item['per-auth-request-limit']
      : item.perAuthRequestLimit,
    0
  );
  if (limit !== undefined) entry.perAuthRequestLimit = limit;
  const minutes = overrideLimit(
    Object.prototype.hasOwnProperty.call(item, 'per-auth-request-window-minutes')
      ? item['per-auth-request-window-minutes']
      : item.perAuthRequestWindowMinutes,
    1
  );
  if (minutes !== undefined) entry.perAuthRequestWindowMinutes = minutes;
}

function normalizeSubscriptions(raw: unknown) {
  if (!Array.isArray(raw)) return;
  const entries: RoutingSubscriptionOverrideConfig[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const planTypes = normalizeStringArray(item['plan-types'] ?? item.planTypes);
    const credentials = normalizeStringArray(item.credentials);
    const providers = normalizeStringArray(item.providers);
    if (!planTypes?.length && !providers?.length && !credentials?.length) continue;
    const entry: RoutingSubscriptionOverrideConfig = { planTypes: planTypes ?? [] };
    if (credentials?.length) entry.credentials = credentials;
    if (providers?.length) entry.providers = providers;
    applyRequestLimits(item, entry);
    entries.push(entry);
  }
  return entries.length ? entries : undefined;
}

function normalizeRoutingPriorityOverrides(raw: unknown) {
  if (!Array.isArray(raw)) return;
  const entries: RoutingPriorityOverrideConfig[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const priority = normalizeNumber(item.priority);
    if (priority === undefined || !Number.isSafeInteger(priority)) continue;
    const entry: RoutingPriorityOverrideConfig = { priority };
    const strategy = normalizeString(item.strategy);
    const tier = readTierPolicy(item['service-tier-policy'] ?? item.serviceTierPolicy);
    if (tier) entry.serviceTierPolicy = tier;
    if (strategy) entry.strategy = strategy;

    const retry = overrideLimit(
      Object.prototype.hasOwnProperty.call(item, 'max-retry-credentials')
        ? item['max-retry-credentials']
        : item.maxRetryCredentials,
      0
    );
    if (retry !== undefined) entry.maxRetryCredentials = retry;
    const range = overrideLimit(
      Object.prototype.hasOwnProperty.call(item, 'fill-first-range')
        ? item['fill-first-range']
        : item.fillFirstRange,
      1
    );
    if (range !== undefined) entry.fillFirstRange = range;
    const rpm = overrideLimit(
      Object.prototype.hasOwnProperty.call(item, 'fill-first-per-auth-rpm')
        ? item['fill-first-per-auth-rpm']
        : item.fillFirstPerAuthRpm,
      0
    );
    if (rpm !== undefined) entry.fillFirstPerAuthRpm = rpm;
    applyRequestLimits(item, entry);
    const subscriptions = normalizeSubscriptions(
      item['subscription-overrides'] ?? item.subscriptionOverrides
    );
    if (subscriptions) entry.subscriptionOverrides = subscriptions;
    entries.push(entry);
  }
  return entries;
}

type RoutingFields = Pick<Config, Extract<keyof Config, `routing${string}`>>;

export function applyRouting(raw: Record<string, unknown>, config: RoutingFields) {
  const routing = raw.routing;
  if (!isRecord(routing)) {
    const legacy = normalizeString(raw['routing-strategy'] ?? raw.routingStrategy);
    if (legacy !== undefined) config.routingStrategy = legacy;
    return;
  }
  if (routing.strategy != null) config.routingStrategy = String(routing.strategy);
  const cooldown = routing.cooldown;
  if (isRecord(cooldown) && cooldown['status-code'] != null) {
    config.routingCooldownStatusCode = normalizeCooldownStatusCode(cooldown['status-code']);
  }
  const range = routingLimit(routing['fill-first-range'] ?? routing.fillFirstRange, 1);
  if (range !== undefined) config.routingFillFirstRange = range;
  const rpm = routingLimit(routing['fill-first-per-auth-rpm'] ?? routing.fillFirstPerAuthRpm, 0);
  if (rpm !== undefined) config.routingFillFirstPerAuthRpm = rpm;
  const limit = routingLimit(routing['per-auth-request-limit'] ?? routing.perAuthRequestLimit, 0);
  if (limit !== undefined) config.routingPerAuthRequestLimit = limit;
  const minutes = routingLimit(
    routing['per-auth-request-window-minutes'] ?? routing.perAuthRequestWindowMinutes,
    1
  );
  if (minutes !== undefined) config.routingPerAuthRequestWindowMinutes = minutes;
  config.routingPriorityOverrides = normalizeRoutingPriorityOverrides(
    routing['priority-overrides'] ?? routing.priorityOverrides
  );
  config.routingSessionAffinity = normalizeBoolean(
    routing['session-affinity'] ?? routing.sessionAffinity
  );
  const useHistoryRaw = preferredField(
    routing,
    'session-affinity-use-history',
    'sessionAffinityUseHistory'
  );
  config.routingSessionAffinityUseHistory = normalizeBoolean(useHistoryRaw) ?? true;
  config.routingSessionAffinityAcrossPriorities = normalizeBoolean(
    preferredField(routing, 'session-affinity-across-priorities', 'sessionAffinityAcrossPriorities')
  );
  config.routingSessionAffinitySubagents = normalizeBoolean(
    preferredField(routing, 'session-affinity-subagents', 'sessionAffinitySubagents')
  );
  config.routingSessionAffinityLCP = normalizeBoolean(
    preferredField(routing, 'session-affinity-lcp', 'sessionAffinityLCP')
  );
  config.routingSessionAffinityFailover =
    normalizeBoolean(routing['session-affinity-failover'] ?? routing.sessionAffinityFailover) ??
    true;
  config.routingSessionAffinityTTL = normalizeString(
    routing['session-affinity-ttl'] ?? routing.sessionAffinityTTL
  );
}
