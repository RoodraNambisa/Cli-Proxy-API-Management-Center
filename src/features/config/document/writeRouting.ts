import { readTrafficVisibility } from '@/domain/traffic/visibility';
import { copyMergedYamlMap, preserveRoutingOverrideNodes, readCooldownMap } from '@/utils/routingYaml';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { isMap, isAlias, isScalar, isSeq } from 'yaml';
import { logPolicyNode } from '@/configuration/yaml/logPolicy';
import { defaultRoutingAdmission } from '@/domain/traffic/types';
import { COOLDOWN_STATUS_PATH, normalizeCooldownStatusCode } from '@/types/config';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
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
    const source = logPolicyNode(doc, key);
    if (key === 'routing' && isMap(source)) {
      doc.setIn([key], copyMergedYamlMap(doc, source));
    } else {
      const inherited = asRecord(readMergedYamlField(doc, [key]));
      if (inherited) doc.setIn([key], doc.createNode(inherited));
    }
  }
  ensureMapInDoc(doc, [key]);
}

// YAMLMap.setIn only recognizes literal keys. Resolve aliases along the edited
// path before writing so an existing key cannot be added a second time.
function resolveCooldownKeys(doc: WriteContext['doc']) {
  let map: unknown = doc.contents;
  for (const name of COOLDOWN_STATUS_PATH.split('.')) {
    if (!isMap(map)) return;
    if (!map.has(name)) {
      for (const pair of map.items) {
        if (!isAlias(pair.key)) continue;
        const key = pair.key.resolve(doc);
        if (isScalar(key) && key.value === name) {
          pair.key = doc.createNode(name);
          break;
        }
      }
    }
    map = map.get(name, true);
  }
}

function writeCooldownStatus({ doc, values }: WriteContext) {
  const input = values.routingCooldownStatusCode.trim();
  const code = normalizeCooldownStatusCode(input ? parseIntegerString(input) : 0);
  const path = COOLDOWN_STATUS_PATH.split('.');
  const parent = path.slice(0, -1);
  const source = readCooldownMap(doc);
  if (source && !isMap(doc.getIn(parent, true))) {
    doc.setIn(parent, copyMergedYamlMap(doc, source));
  } else {
    ensureMapInDoc(doc, parent);
  }

  const previous = doc.getIn(path, true);
  if (!code) {
    doc.deleteIn(path);
    // A merged override must be shadowed, or the old status returns on reload.
    if (logPolicyNode(doc, COOLDOWN_STATUS_PATH) === undefined) {
      deleteIfMapEmpty(doc, parent);
      return;
    }
  }
  const replacement = doc.createNode(code);
  if (isScalar(previous) || isAlias(previous)) {
    replacement.comment = previous.comment;
    replacement.commentBefore = previous.commentBefore;
    replacement.spaceBefore = previous.spaceBefore;
  }
  doc.setIn(path, replacement);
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
  if (dirtyFields.has('routingCooldownStatusCode') && context.currentYaml.includes('*')) {
    resolveCooldownKeys(doc);
  }
  if (dirtyFields.has('routingAdmission')) writeAdmission(context);
  if (
    ![...dirtyFields].some((field) => field.startsWith('routing') && field !== 'routingAdmission')
  )
    return;
  prepareSection(context, 'routing');

  if (dirtyFields.has('routingCooldownStatusCode')) writeCooldownStatus(context);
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
