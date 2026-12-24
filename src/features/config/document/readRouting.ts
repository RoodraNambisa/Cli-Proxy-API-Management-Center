import { isScalar } from 'yaml';
import { readTierPolicy } from '@/utils/serviceTierPolicy';
import { emptyQueue, type QueueSettings } from '@/domain/traffic/types';
import { readCredentialUsageCost, readTrafficVisibility } from '@/domain/traffic/visibility';
import { readCooldownMap } from '@/utils/routingYaml';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { COOLDOWN_STATUS_PATH, normalizeCooldownStatusCode } from '@/types/config';
import { logPolicyNode, readLogInteger } from '@/configuration/yaml/logPolicy';
import { normalizeRoutingPriorityOverrideStrategy, parseRoutingPriorityOverrides } from './routing';
import { asRecord, type YamlDocument } from './yaml';

type RoutingSection = Record<string, unknown> | null;

export function readCooldownStatus(document: YamlDocument) {
  const status = readCooldownMap(document) && logPolicyNode(document, COOLDOWN_STATUS_PATH);
  const cooldownCode =
    status === undefined || (isScalar(status) && status.value === null)
      ? 0
      : normalizeCooldownStatusCode(readLogInteger(document, COOLDOWN_STATUS_PATH));
  return cooldownCode ? String(cooldownCode) : '';
}

function affinityFlag(routing: RoutingSection, key: string, alias: string, fallback = false) {
  const value =
    routing && Object.prototype.hasOwnProperty.call(routing, key) ? routing[key] : routing?.[alias];
  if (value != null && typeof value !== 'boolean')
    throw new Error(`routing.${key} must be a boolean`);
  return value ?? fallback;
}

export function readAffinityFlags(routing: RoutingSection) {
  return {
    acrossPriorities: affinityFlag(
      routing,
      'session-affinity-across-priorities',
      'sessionAffinityAcrossPriorities'
    ),
    capacitySpillover: affinityFlag(
      routing,
      'session-affinity-capacity-spillover',
      'sessionAffinityCapacitySpillover'
    ),
    subagents: affinityFlag(routing, 'session-affinity-subagents', 'sessionAffinitySubagents'),
    lcp: affinityFlag(routing, 'session-affinity-lcp', 'sessionAffinityLCP'),
    useHistory: affinityFlag(
      routing,
      'session-affinity-use-history',
      'sessionAffinityUseHistory',
      true
    ),
  };
}

export function readRebindPolicy(routing: RoutingSection) {
  const rebind = routing?.['session-affinity-rebind-on'];
  const models = routing?.['session-affinity-rebind-on-models'];
  return {
    routingRebind: rebind === 'never' || rebind === 'quota' ? rebind : 'any',
    routingNeverModels: Array.isArray(models) ? models.join('\n') : '',
  } as const;
}

export function readRouting(
  parsed: Record<string, unknown>,
  routing: RoutingSection,
  flags: ReturnType<typeof readAffinityFlags>
) {
  const legacySessionAffinity = routing?.['claude-code-session-affinity'] === true;
  const admission = asRecord(parsed.admission);
  const failover = routing?.['session-affinity-failover'] ?? routing?.sessionAffinityFailover;
  return {
    routingStrategy: normalizeRoutingPriorityOverrideStrategy(routing?.strategy) || 'round-robin',
    routingFillFirstRange: String(
      routing?.['fill-first-range'] ??
        routing?.fillFirstRange ??
        DEFAULT_VISUAL_VALUES.routingFillFirstRange
    ),
    routingFillFirstPerAuthRpm: String(
      routing?.['fill-first-per-auth-rpm'] ??
        routing?.fillFirstPerAuthRpm ??
        DEFAULT_VISUAL_VALUES.routingFillFirstPerAuthRpm
    ),
    routingAdmission: {
      concurrency: Number(routing?.['per-auth-concurrency'] ?? 0),
      queue: { ...emptyQueue(), ...asRecord(routing?.queue) } as QueueSettings,
      maxQueuedRequests: Number(admission?.['max-queued-requests'] ?? 1024),
      maxQueuedBytes: Number(admission?.['max-queued-bytes'] ?? 268435456),
    },
    trafficVisibility: readTrafficVisibility(parsed['management-ui']),
    credentialUsageCost: readCredentialUsageCost(parsed['management-ui']),
    routingPerAuthRequestLimit: String(
      routing?.['per-auth-request-limit'] ??
        routing?.perAuthRequestLimit ??
        DEFAULT_VISUAL_VALUES.routingPerAuthRequestLimit
    ),
    routingPerAuthRequestWindowMinutes: String(
      routing?.['per-auth-request-window-minutes'] ??
        routing?.perAuthRequestWindowMinutes ??
        DEFAULT_VISUAL_VALUES.routingPerAuthRequestWindowMinutes
    ),
    routingPriorityOverrides: parseRoutingPriorityOverrides(
      routing?.['priority-overrides'] ?? routing?.priorityOverrides
    ),
    ...(legacySessionAffinity && { legacySessionAffinity }),
    routingSessionAffinity:
      legacySessionAffinity || Boolean(routing?.['session-affinity'] ?? routing?.sessionAffinity),
    routingSessionAffinityAcrossPriorities: flags.acrossPriorities,
    routingServiceTierPolicy: readTierPolicy(routing?.['service-tier-policy']) ?? 'inherit',
    routingSessionAffinityCapacitySpillover: flags.capacitySpillover,
    routingSessionAffinitySubagents: flags.subagents,
    routingSessionAffinityLCP: flags.lcp,
    routingSessionAffinityUseHistory: flags.useHistory,
    routingSessionAffinityFailover:
      failover == null ? DEFAULT_VISUAL_VALUES.routingSessionAffinityFailover : Boolean(failover),
    routingSessionAffinityTTL:
      typeof routing?.['session-affinity-ttl'] === 'string'
        ? routing['session-affinity-ttl']
        : typeof routing?.sessionAffinityTTL === 'string'
          ? routing.sessionAffinityTTL
          : '',
  } as const;
}
