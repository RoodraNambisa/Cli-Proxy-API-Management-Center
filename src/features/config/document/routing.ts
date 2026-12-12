import { readTierPolicy } from '@/utils/serviceTierPolicy';
import { readCodexIdentityOverride } from '@/types/codexIdentity';
import { emptyQueue, type QueueSettings } from '@/features/traffic/types';
import { normalizeRoutingCredentials } from '@/utils/routingCredentials';
import type {
  RoutingPriorityOverrideStrategy,
  RoutingPriorityOverrideVisualEntry,
  RoutingSubscriptionOverrideVisualEntry,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import {
  asRecord,
  parseStringList,
  normalizeStringListItems,
  parsePositiveIntegerString,
  areStringArraysEqual,
  parseIntegerString,
  parseNonNegativeIntegerString,
} from '@/features/config/document/yaml';

export function normalizeRoutingPriorityOverrideStrategy(
  value: unknown
): RoutingPriorityOverrideStrategy {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  switch (normalized) {
    case 'weighted-round-robin':
    case 'weightedroundrobin':
    case 'wrr':
      return 'weighted-round-robin';
    case 'round-robin':
    case 'roundrobin':
    case 'rr':
      return 'round-robin';
    case 'fill-first':
    case 'fillfirst':
    case 'ff':
      return 'fill-first';
    case 'random':
    case 'rand':
    case 'r':
      return 'random';
    default:
      return '';
  }
}

function normalizeRoutingPlanType(value: string): string {
  const normalized = value.trim().toLowerCase();
  const compact = normalized.replace(/[-_\s]/g, '');
  switch (compact) {
    case 'chatgptfreeplan':
      return 'free';
    case 'chatgptplusplan':
      return 'plus';
    case 'chatgptproplan':
      return 'pro';
    case 'chatgptteamplan':
    case 'chatgptbusinessplan':
    case 'selfservebusiness':
    case 'selfservebusinessusagebased':
      return 'team';
    case 'chatgptenterpriseplan':
      return 'enterprise';
    default:
      return normalized;
  }
}

function normalizeRoutingProviders(values: string[]): string[] {
  return normalizeStringListItems(values.map((value) => value.toLowerCase()));
}

export function normalizeRoutingPlanTypes(values: string[]): string[] {
  return normalizeStringListItems(values.map(normalizeRoutingPlanType));
}

export function routingProviderScopesOverlap(left: string[], right: string[]): boolean {
  const normalizedLeft = normalizeRoutingProviders(left);
  const normalizedRight = normalizeRoutingProviders(right);
  if (normalizedLeft.length === 0 || normalizedRight.length === 0) return true;
  const rightProviders = new Set(normalizedRight);
  return normalizedLeft.some((provider) => rightProviders.has(provider));
}

export function parseRoutingSubscriptionOverrides(
  raw: unknown
): RoutingSubscriptionOverrideVisualEntry[] {
  if (!Array.isArray(raw)) return [];

  return raw.reduce<RoutingSubscriptionOverrideVisualEntry[]>((result, item) => {
    const record = asRecord(item);
    if (!record) return result;
    result.push({
      clientId: makeClientId(),
      providers: normalizeRoutingProviders(parseStringList(record.providers)),
      ...(record.credentials !== undefined
        ? { credentials: normalizeRoutingCredentials(parseStringList(record.credentials)) }
        : {}),
      planTypes: normalizeRoutingPlanTypes(
        parseStringList(record['plan-types'] ?? record.planTypes)
      ),
      perAuthConcurrency: String(record['per-auth-concurrency'] ?? record.perAuthConcurrency ?? ''),
      perAuthRequestLimit:
        record['per-auth-request-limit'] === undefined && record.perAuthRequestLimit === undefined
          ? ''
          : String(record['per-auth-request-limit'] ?? record.perAuthRequestLimit ?? ''),
      perAuthRequestWindowMinutes:
        record['per-auth-request-window-minutes'] === undefined &&
        record.perAuthRequestWindowMinutes === undefined
          ? ''
          : String(
              record['per-auth-request-window-minutes'] ?? record.perAuthRequestWindowMinutes ?? ''
            ),
    });
    return result;
  }, []);
}

export function parseRoutingPriorityOverrides(raw: unknown): RoutingPriorityOverrideVisualEntry[] {
  if (!Array.isArray(raw)) return [];

  return raw.reduce<RoutingPriorityOverrideVisualEntry[]>((result, item) => {
    const record = asRecord(item);
    if (!record) return result;

    const maxRetryCredentialsRaw = Object.prototype.hasOwnProperty.call(
      record,
      'max-retry-credentials'
    )
      ? record['max-retry-credentials']
      : record.maxRetryCredentials;

    if (
      record['session-affinity-capacity-spillover'] !== undefined &&
      typeof record['session-affinity-capacity-spillover'] !== 'boolean'
    )
      throw new Error('session-affinity-capacity-spillover must be a boolean');
    result.push({
      clientId: makeClientId(),
      priority:
        record.priority === undefined || record.priority === null ? '' : String(record.priority),
      strategy: normalizeRoutingPriorityOverrideStrategy(record.strategy),
      codex: readCodexIdentityOverride(record.codex),
      maxRetryCredentials:
        maxRetryCredentialsRaw === undefined || maxRetryCredentialsRaw === null
          ? ''
          : String(maxRetryCredentialsRaw),
      fillFirstRange:
        record['fill-first-range'] === undefined && record.fillFirstRange === undefined
          ? ''
          : String(record['fill-first-range'] ?? record.fillFirstRange ?? ''),
      fillFirstPerAuthRpm:
        record['fill-first-per-auth-rpm'] === undefined && record.fillFirstPerAuthRpm === undefined
          ? ''
          : String(record['fill-first-per-auth-rpm'] ?? record.fillFirstPerAuthRpm ?? ''),
      serviceTierPolicy: readTierPolicy(record['service-tier-policy']),
      sessionAffinityCapacitySpillover: record['session-affinity-capacity-spillover'] as
        | boolean
        | undefined,
      perAuthConcurrency: String(record['per-auth-concurrency'] ?? record.perAuthConcurrency ?? ''),
      perAuthRequestLimit:
        record['per-auth-request-limit'] === undefined && record.perAuthRequestLimit === undefined
          ? ''
          : String(record['per-auth-request-limit'] ?? record.perAuthRequestLimit ?? ''),
      perAuthRequestWindowMinutes:
        record['per-auth-request-window-minutes'] === undefined &&
        record.perAuthRequestWindowMinutes === undefined
          ? ''
          : String(
              record['per-auth-request-window-minutes'] ?? record.perAuthRequestWindowMinutes ?? ''
            ),
      ...(asRecord(record.queue)
        ? { queue: { ...emptyQueue(), ...asRecord(record.queue) } as QueueSettings }
        : {}),
      subscriptionOverrides: parseRoutingSubscriptionOverrides(
        record['subscription-overrides'] ?? record.subscriptionOverrides
      ),
    });
    return result;
  }, []);
}

export function areRoutingPriorityOverridesEqual(
  left: RoutingPriorityOverrideVisualEntry[],
  right: RoutingPriorityOverrideVisualEntry[]
): boolean {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return (
      Boolean(other) &&
      entry.priority === other.priority &&
      entry.strategy === other.strategy &&
      entry.serviceTierPolicy === other.serviceTierPolicy &&
      entry.sessionAffinityCapacitySpillover === other.sessionAffinityCapacitySpillover &&
      JSON.stringify(entry.codex) === JSON.stringify(other.codex) &&
      entry.maxRetryCredentials === other.maxRetryCredentials &&
      entry.fillFirstRange === other.fillFirstRange &&
      entry.fillFirstPerAuthRpm === other.fillFirstPerAuthRpm &&
      (entry.perAuthConcurrency ?? '') === (other.perAuthConcurrency ?? '') &&
      JSON.stringify(entry.queue) === JSON.stringify(other.queue) &&
      entry.perAuthRequestLimit === other.perAuthRequestLimit &&
      entry.perAuthRequestWindowMinutes === other.perAuthRequestWindowMinutes &&
      entry.subscriptionOverrides.length === other.subscriptionOverrides.length &&
      entry.subscriptionOverrides.every((subscription, subscriptionIndex) => {
        const otherSubscription = other.subscriptionOverrides[subscriptionIndex];
        return (
          Boolean(otherSubscription) &&
          areStringArraysEqual(subscription.providers, otherSubscription.providers) &&
          areStringArraysEqual(
            subscription.credentials ?? [],
            otherSubscription.credentials ?? []
          ) &&
          areStringArraysEqual(subscription.planTypes, otherSubscription.planTypes) &&
          (subscription.perAuthConcurrency ?? '') ===
            (otherSubscription.perAuthConcurrency ?? '') &&
          subscription.perAuthRequestLimit === otherSubscription.perAuthRequestLimit &&
          subscription.perAuthRequestWindowMinutes === otherSubscription.perAuthRequestWindowMinutes
        );
      })
    );
  });
}

export function serializeRoutingPriorityOverridesForYaml(
  rules: RoutingPriorityOverrideVisualEntry[]
): Array<Record<string, unknown>> {
  return rules.reduce<Array<Record<string, unknown>>>((result, rule) => {
    const priority = parseIntegerString(rule.priority);
    if (priority === null) return result;

    const entry: Record<string, unknown> = { priority };
    if (rule.codex && Object.keys(rule.codex).length) entry.codex = rule.codex;
    if (rule.strategy) {
      entry.strategy = rule.strategy;
    }
    if (rule.maxRetryCredentials.trim()) {
      const maxRetryCredentials = parseNonNegativeIntegerString(rule.maxRetryCredentials);
      if (maxRetryCredentials === null) return result;
      entry['max-retry-credentials'] = maxRetryCredentials;
    }
    if (rule.fillFirstRange.trim()) {
      const fillFirstRange = parsePositiveIntegerString(rule.fillFirstRange);
      if (fillFirstRange === null) return result;
      entry['fill-first-range'] = fillFirstRange;
    }
    if (rule.fillFirstPerAuthRpm.trim()) {
      const fillFirstPerAuthRpm = parseNonNegativeIntegerString(rule.fillFirstPerAuthRpm);
      if (fillFirstPerAuthRpm === null) return result;
      entry['fill-first-per-auth-rpm'] = fillFirstPerAuthRpm;
    }
    if (rule.perAuthConcurrency?.trim())
      entry['per-auth-concurrency'] = Number(rule.perAuthConcurrency);
    if (rule.queue !== undefined) entry.queue = rule.queue;
    if (rule.serviceTierPolicy && rule.serviceTierPolicy !== 'inherit')
      entry['service-tier-policy'] = rule.serviceTierPolicy;
    if (rule.sessionAffinityCapacitySpillover !== undefined)
      entry['session-affinity-capacity-spillover'] = rule.sessionAffinityCapacitySpillover;
    if (rule.perAuthRequestLimit.trim()) {
      const perAuthRequestLimit = parseNonNegativeIntegerString(rule.perAuthRequestLimit);
      if (perAuthRequestLimit === null) return result;
      entry['per-auth-request-limit'] = perAuthRequestLimit;
    }
    if (rule.perAuthRequestWindowMinutes.trim()) {
      const perAuthRequestWindowMinutes = parsePositiveIntegerString(
        rule.perAuthRequestWindowMinutes
      );
      if (perAuthRequestWindowMinutes === null) return result;
      entry['per-auth-request-window-minutes'] = perAuthRequestWindowMinutes;
    }
    if (rule.subscriptionOverrides.length > 0) {
      entry['subscription-overrides'] = rule.subscriptionOverrides.reduce<
        Array<Record<string, unknown>>
      >((subscriptionResult, subscriptionRule) => {
        const planTypes = normalizeRoutingPlanTypes(subscriptionRule.planTypes);
        const subscriptionEntry: Record<string, unknown> = {
          'plan-types': planTypes,
        };
        const credentials = normalizeRoutingCredentials(subscriptionRule.credentials ?? []);
        if (credentials.length > 0) subscriptionEntry.credentials = credentials;
        const providers = normalizeRoutingProviders(subscriptionRule.providers);
        if (providers.length > 0) {
          subscriptionEntry.providers = providers;
        }
        if (subscriptionRule.perAuthConcurrency?.trim())
          subscriptionEntry['per-auth-concurrency'] = Number(subscriptionRule.perAuthConcurrency);
        if (subscriptionRule.perAuthRequestLimit.trim()) {
          const limit = parseNonNegativeIntegerString(subscriptionRule.perAuthRequestLimit);
          subscriptionEntry['per-auth-request-limit'] =
            limit ?? subscriptionRule.perAuthRequestLimit.trim();
        }
        if (subscriptionRule.perAuthRequestWindowMinutes.trim()) {
          const windowMinutes = parsePositiveIntegerString(
            subscriptionRule.perAuthRequestWindowMinutes
          );
          subscriptionEntry['per-auth-request-window-minutes'] =
            windowMinutes ?? subscriptionRule.perAuthRequestWindowMinutes.trim();
        }
        subscriptionResult.push(subscriptionEntry);
        return subscriptionResult;
      }, []);
    }

    result.push(entry);
    return result;
  }, []);
}
