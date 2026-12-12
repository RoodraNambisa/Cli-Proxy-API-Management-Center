import { readTrafficVisibility } from '@/features/traffic/visibility';
import { preserveRoutingOverrideNodes } from '@/utils/routingYaml';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { isMap } from 'yaml';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  asRecord,
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  parsePositiveIntegerString,
  parseNonNegativeIntegerString,
} from '@/features/config/document/yaml';
import {
  parseRoutingSubscriptionOverrides,
  serializeRoutingPriorityOverridesForYaml,
} from '@/features/config/document/routing';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeRouting({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  if (
    values.routingAdmission &&
    JSON.stringify(values.routingAdmission) !== JSON.stringify(baselineValues.routingAdmission)
  ) {
    ensureMapInDoc(doc, ['routing']);
    ensureMapInDoc(doc, ['admission']);
    doc.setIn(['routing', 'per-auth-concurrency'], values.routingAdmission.concurrency);
    ensureMapInDoc(doc, ['routing', 'queue']);
    for (const [key, value] of Object.entries(values.routingAdmission.queue))
      doc.setIn(['routing', 'queue', key], value);
    doc.setIn(['admission', 'max-queued-requests'], values.routingAdmission.maxQueuedRequests);
    doc.setIn(['admission', 'max-queued-bytes'], values.routingAdmission.maxQueuedBytes);
  }
  if (
    values.trafficVisibility &&
    JSON.stringify(values.trafficVisibility) !== JSON.stringify(baselineValues.trafficVisibility)
  ) {
    const previous = baselineValues.trafficVisibility ?? readTrafficVisibility(undefined);
    ensureMapInDoc(doc, ['management-ui']);
    if (values.trafficVisibility.apiKeyTraffic !== previous.apiKeyTraffic) {
      doc.setIn(['management-ui', 'api-key-traffic'], values.trafficVisibility.apiKeyTraffic);
    }
    if (values.trafficVisibility.credentialTraffic !== previous.credentialTraffic) {
      doc.setIn(
        ['management-ui', 'credential-traffic'],
        values.trafficVisibility.credentialTraffic
      );
    }
  }
  const inheritedRouting = asRecord(readMergedYamlField(doc, ['routing']));
  if (
    docHas(doc, ['routing']) ||
    inheritedRouting ||
    dirtyFields.has('routingRebind') ||
    dirtyFields.has('routingNeverModels') ||
    values.routingServiceTierPolicy !== 'inherit' ||
    values.routingStrategy !== 'round-robin' ||
    values.routingPerAuthRequestLimit !== DEFAULT_VISUAL_VALUES.routingPerAuthRequestLimit ||
    values.routingPerAuthRequestWindowMinutes !==
      DEFAULT_VISUAL_VALUES.routingPerAuthRequestWindowMinutes ||
    values.routingPriorityOverrides.length > 0 ||
    values.routingSessionAffinity ||
    values.routingSessionAffinityUseHistory !==
      DEFAULT_VISUAL_VALUES.routingSessionAffinityUseHistory ||
    values.routingSessionAffinityCapacitySpillover ||
    values.routingSessionAffinityAcrossPriorities ||
    values.routingSessionAffinitySubagents ||
    values.routingSessionAffinityLCP ||
    values.routingSessionAffinityFailover !==
      DEFAULT_VISUAL_VALUES.routingSessionAffinityFailover ||
    values.routingSessionAffinityTTL.trim()
  ) {
    const routingNode = doc.getIn(['routing'], true);
    detachErrorRuleAliases(doc, routingNode);
    if (inheritedRouting && (!isMap(routingNode) || routingNode.has('<<'))) {
      doc.setIn(['routing'], doc.createNode(inheritedRouting));
    }
    ensureMapInDoc(doc, ['routing']);
    doc.setIn(['routing', 'strategy'], values.routingStrategy);
    if (dirtyFields.has('routingRebind'))
      doc.setIn(['routing', 'session-affinity-rebind-on'], values.routingRebind);
    if (dirtyFields.has('routingNeverModels')) {
      const models = Array.from(
        new Set(
          values.routingNeverModels
            .split(/[,，\n]+/)
            .map((model) => model.trim())
            .filter(Boolean)
        )
      );
      doc.setIn(['routing', 'session-affinity-rebind-on-models'], models);
    }
    if (values.routingStrategy === 'fill-first') {
      const fillFirstRange =
        parsePositiveIntegerString(values.routingFillFirstRange) ??
        Number(DEFAULT_VISUAL_VALUES.routingFillFirstRange);
      const fillFirstPerAuthRpm =
        parseNonNegativeIntegerString(values.routingFillFirstPerAuthRpm) ??
        Number(DEFAULT_VISUAL_VALUES.routingFillFirstPerAuthRpm);
      doc.setIn(['routing', 'fill-first-range'], fillFirstRange);
      doc.setIn(['routing', 'fill-first-per-auth-rpm'], fillFirstPerAuthRpm);
    }
    doc.setIn(
      ['routing', 'per-auth-request-limit'],
      parseNonNegativeIntegerString(values.routingPerAuthRequestLimit) ??
        Number(DEFAULT_VISUAL_VALUES.routingPerAuthRequestLimit)
    );
    doc.setIn(
      ['routing', 'per-auth-request-window-minutes'],
      parsePositiveIntegerString(values.routingPerAuthRequestWindowMinutes) ??
        Number(DEFAULT_VISUAL_VALUES.routingPerAuthRequestWindowMinutes)
    );
    if (values.routingServiceTierPolicy !== baselineValues.routingServiceTierPolicy) {
      if (values.routingServiceTierPolicy === 'inherit')
        doc.deleteIn(['routing', 'service-tier-policy']);
      else doc.setIn(['routing', 'service-tier-policy'], values.routingServiceTierPolicy);
    }
    if (values.routingPriorityOverrides.length > 0) {
      doc.setIn(
        ['routing', 'priority-overrides'],
        preserveRoutingOverrideNodes(
          doc,
          values.routingPriorityOverrides,
          baselineValues.routingPriorityOverrides,
          serializeRoutingPriorityOverridesForYaml(values.routingPriorityOverrides),
          serializeRoutingPriorityOverridesForYaml(baselineValues.routingPriorityOverrides),
          (raw) => {
            const [entry] = parseRoutingSubscriptionOverrides([raw]);
            return entry
              ? JSON.stringify([
                  entry.providers.slice().sort(),
                  entry.planTypes.slice().sort(),
                  (entry.credentials ?? []).slice().sort(),
                ])
              : '';
          }
        )
      );
    } else if (docHas(doc, ['routing', 'priority-overrides'])) {
      doc.deleteIn(['routing', 'priority-overrides']);
    }
    setBooleanInDoc(doc, ['routing', 'session-affinity'], values.routingSessionAffinity);
    if (
      values.routingSessionAffinityUseHistory !==
        DEFAULT_VISUAL_VALUES.routingSessionAffinityUseHistory ||
      docHas(doc, ['routing', 'session-affinity-use-history']) ||
      docHas(doc, ['routing', 'sessionAffinityUseHistory'])
    ) {
      doc.setIn(
        ['routing', 'session-affinity-use-history'],
        values.routingSessionAffinityUseHistory
      );
      doc.deleteIn(['routing', 'sessionAffinityUseHistory']);
    }
    if (
      values.routingSessionAffinityAcrossPriorities ||
      docHas(doc, ['routing', 'session-affinity-across-priorities']) ||
      docHas(doc, ['routing', 'sessionAffinityAcrossPriorities'])
    ) {
      doc.setIn(
        ['routing', 'session-affinity-across-priorities'],
        values.routingSessionAffinityAcrossPriorities
      );
      doc.deleteIn(['routing', 'sessionAffinityAcrossPriorities']);
    }
    if (
      values.routingSessionAffinityCapacitySpillover ||
      docHas(doc, ['routing', 'session-affinity-capacity-spillover']) ||
      docHas(doc, ['routing', 'sessionAffinityCapacitySpillover'])
    ) {
      doc.setIn(
        ['routing', 'session-affinity-capacity-spillover'],
        values.routingSessionAffinityCapacitySpillover
      );
      doc.deleteIn(['routing', 'sessionAffinityCapacitySpillover']);
    }
    if (
      values.routingSessionAffinitySubagents ||
      docHas(doc, ['routing', 'session-affinity-subagents']) ||
      docHas(doc, ['routing', 'sessionAffinitySubagents'])
    ) {
      doc.setIn(['routing', 'session-affinity-subagents'], values.routingSessionAffinitySubagents);
      doc.deleteIn(['routing', 'sessionAffinitySubagents']);
    }
    if (
      values.routingSessionAffinityLCP ||
      docHas(doc, ['routing', 'session-affinity-lcp']) ||
      docHas(doc, ['routing', 'sessionAffinityLCP'])
    ) {
      doc.setIn(['routing', 'session-affinity-lcp'], values.routingSessionAffinityLCP);
      doc.deleteIn(['routing', 'sessionAffinityLCP']);
    }
    if (
      docHas(doc, ['routing', 'session-affinity-failover']) ||
      values.routingSessionAffinityFailover !== DEFAULT_VISUAL_VALUES.routingSessionAffinityFailover
    ) {
      doc.setIn(['routing', 'session-affinity-failover'], values.routingSessionAffinityFailover);
    }
    setStringInDoc(doc, ['routing', 'session-affinity-ttl'], values.routingSessionAffinityTTL);
    deleteIfMapEmpty(doc, ['routing']);
  }
}
