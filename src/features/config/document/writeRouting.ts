import { readTrafficVisibility } from '@/features/traffic/visibility';
import { preserveRoutingOverrideNodes } from '@/utils/routingYaml';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { isMap, isAlias, isSeq } from 'yaml';
import { defaultRoutingAdmission } from '@/features/traffic/types';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  asRecord,
  ensureMapInDoc,
  deleteIfMapEmpty,
  parseIntegerString,
} from '@/features/config/document/yaml';
import {
  parseRoutingSubscriptionOverrides,
  serializeRoutingPriorityOverridesForYaml,
} from '@/features/config/document/routing';
import { type WriteContext } from '@/features/config/document/writeContext';

// Resolve only a section being changed. Dropping a merged field must not
// silently bring the inherited value back on the next read.
function prepareSection({ doc, currentYaml }: WriteContext, key: string) {
  const node = doc.getIn([key], true);
  if (currentYaml.includes('&')) detachErrorRuleAliases(doc, node);
  if (isAlias(node) || (isMap(node) && node.has('<<')) || (!node && doc.hasIn(['<<']))) {
    const inherited = asRecord(readMergedYamlField(doc, [key]));
    if (inherited) doc.setIn([key], doc.createNode(inherited));
  }
  ensureMapInDoc(doc, [key]);
}

function writeAdmission(context: WriteContext) {
  const { doc, values, baselineValues } = context;
  const value = values.routingAdmission;
  if (!value) return;
  const before = baselineValues.routingAdmission ?? defaultRoutingAdmission();
  if (
    value.maxQueuedRequests !== before.maxQueuedRequests ||
    value.maxQueuedBytes !== before.maxQueuedBytes
  ) {
    prepareSection(context, 'admission');
    if (value.maxQueuedRequests !== before.maxQueuedRequests)
      doc.setIn(['admission', 'max-queued-requests'], value.maxQueuedRequests);
    if (value.maxQueuedBytes !== before.maxQueuedBytes)
      doc.setIn(['admission', 'max-queued-bytes'], value.maxQueuedBytes);
  }
  const queueKeys = (['enabled', 'max-waiting', 'wait-timeout-seconds'] as const).filter(
    (key) => value.queue[key] !== before.queue[key]
  );
  if (!queueKeys.length && value.concurrency === before.concurrency) return;
  prepareSection(context, 'routing');
  if (value.concurrency !== before.concurrency)
    doc.setIn(['routing', 'per-auth-concurrency'], value.concurrency);
  if (queueKeys.length) {
    const queue = doc.getIn(['routing', 'queue'], true);
    if (isAlias(queue)) {
      const routing = asRecord(readMergedYamlField(doc, ['routing']));
      doc.setIn(['routing', 'queue'], doc.createNode(routing?.queue ?? {}));
    }
    ensureMapInDoc(doc, ['routing', 'queue']);
    for (const key of queueKeys) doc.setIn(['routing', 'queue', key], value.queue[key]);
  }
}

function writePriorityRules({ doc, values, baselineValues, currentYaml }: WriteContext) {
  if (values.routingPriorityOverrides.length > 0) {
    const overrides = preserveRoutingOverrideNodes(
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
      },
      !currentYaml.includes('*') && !currentYaml.includes('<<')
    );
    const original = doc.getIn(['routing', 'priority-overrides'], true);
    if (isSeq(original)) original.items = overrides;
    else doc.setIn(['routing', 'priority-overrides'], doc.createNode(overrides));
  } else doc.deleteIn(['routing', 'priority-overrides']);
  doc.deleteIn(['routing', 'priorityOverrides']);
}

const affinityFields = [
  ['routingSessionAffinity', 'session-affinity', 'sessionAffinity'],
  ['routingSessionAffinityUseHistory', 'session-affinity-use-history', 'sessionAffinityUseHistory'],
  [
    'routingSessionAffinityAcrossPriorities',
    'session-affinity-across-priorities',
    'sessionAffinityAcrossPriorities',
  ],
  [
    'routingSessionAffinityCapacitySpillover',
    'session-affinity-capacity-spillover',
    'sessionAffinityCapacitySpillover',
  ],
  ['routingSessionAffinitySubagents', 'session-affinity-subagents', 'sessionAffinitySubagents'],
  ['routingSessionAffinityLCP', 'session-affinity-lcp', 'sessionAffinityLCP'],
  ['routingSessionAffinityFailover', 'session-affinity-failover', 'sessionAffinityFailover'],
  ['routingSessionAffinityTTL', 'session-affinity-ttl', 'sessionAffinityTTL'],
] as const;

export function writeRouting(context: WriteContext) {
  const { doc, values, baselineValues, dirtyFields } = context;
  if (dirtyFields.has('trafficVisibility') || dirtyFields.has('credentialUsageCost')) {
    prepareSection(context, 'management-ui');
  }
  if (dirtyFields.has('credentialUsageCost')) {
    doc.setIn(['management-ui', 'credential-usage-cost'], values.credentialUsageCost);
  }
  if (dirtyFields.has('trafficVisibility') && values.trafficVisibility) {
    const previous = baselineValues.trafficVisibility ?? readTrafficVisibility(undefined);
    if (values.trafficVisibility.apiKeyTraffic !== previous.apiKeyTraffic)
      doc.setIn(['management-ui', 'api-key-traffic'], values.trafficVisibility.apiKeyTraffic);
    if (values.trafficVisibility.credentialTraffic !== previous.credentialTraffic)
      doc.setIn(
        ['management-ui', 'credential-traffic'],
        values.trafficVisibility.credentialTraffic
      );
  }
  if (dirtyFields.has('routingAdmission')) writeAdmission(context);
  if (
    ![...dirtyFields].some((field) => field.startsWith('routing') && field !== 'routingAdmission')
  )
    return;
  prepareSection(context, 'routing');

  if (dirtyFields.has('routingStrategy'))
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
  const writeNumber = (
    field:
      | 'routingFillFirstRange'
      | 'routingFillFirstPerAuthRpm'
      | 'routingPerAuthRequestLimit'
      | 'routingPerAuthRequestWindowMinutes',
    name: string,
    alias: string
  ) => {
    if (!dirtyFields.has(field)) return;
    const raw = values[field].trim() || DEFAULT_VISUAL_VALUES[field];
    doc.setIn(['routing', name], parseIntegerString(raw) ?? raw);
    doc.deleteIn(['routing', alias]);
  };
  // A fill-first priority can inherit these even when the global strategy changes.
  writeNumber('routingFillFirstRange', 'fill-first-range', 'fillFirstRange');
  writeNumber('routingFillFirstPerAuthRpm', 'fill-first-per-auth-rpm', 'fillFirstPerAuthRpm');
  writeNumber('routingPerAuthRequestLimit', 'per-auth-request-limit', 'perAuthRequestLimit');
  writeNumber(
    'routingPerAuthRequestWindowMinutes',
    'per-auth-request-window-minutes',
    'perAuthRequestWindowMinutes'
  );
  if (dirtyFields.has('routingServiceTierPolicy')) {
    if (values.routingServiceTierPolicy === 'inherit')
      doc.deleteIn(['routing', 'service-tier-policy']);
    else doc.setIn(['routing', 'service-tier-policy'], values.routingServiceTierPolicy);
  }
  if (dirtyFields.has('routingPriorityOverrides')) writePriorityRules(context);
  for (const [field, key, alias] of affinityFields) {
    if (!dirtyFields.has(field)) continue;
    doc.setIn(['routing', key], values[field]);
    doc.deleteIn(['routing', alias]);
  }
  const legacyAffinity = ['routing', 'claude-code-session-affinity'];
  if (
    dirtyFields.has('routingSessionAffinity') &&
    !values.routingSessionAffinity &&
    doc.hasIn(legacyAffinity)
  )
    doc.setIn(legacyAffinity, false);
  deleteIfMapEmpty(doc, ['routing']);
}
