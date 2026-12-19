import { effectiveYamlNode } from '@/utils/yamlScalar';
import { codexIdentityFields } from '@/types/codexIdentity';
import { isAlias, isMap, isNode, isScalar, isSeq, type Document, type YAMLMap } from 'yaml';
import type { RoutingPriorityOverrideVisualEntry } from '@/types/visualConfig';

const priorityFields = [
  'priority',
  'queue',
  'strategy',
  'max-retry-credentials',
  'maxRetryCredentials',
  'fill-first-range',
  'fillFirstRange',
  'fill-first-per-auth-rpm',
  'fillFirstPerAuthRpm',
  'service-tier-policy',
  'session-affinity-capacity-spillover',
  'per-auth-concurrency',
  'perAuthConcurrency',
  'per-auth-request-limit',
  'perAuthRequestLimit',
  'per-auth-request-window-minutes',
  'perAuthRequestWindowMinutes',
  'subscription-overrides',
  'subscriptionOverrides',
];
const subscriptionFields = [
  'credentials',
  'providers',
  'plan-types',
  'planTypes',
  'per-auth-concurrency',
  'perAuthConcurrency',
  'per-auth-request-limit',
  'perAuthRequestLimit',
  'per-auth-request-window-minutes',
  'perAuthRequestWindowMinutes',
];

// An edited alias becomes an independent node without redefining source anchors.
function cloneResolved(
  doc: Document,
  value: unknown,
  ancestors = new Set<unknown>(),
  keepAnchors = false
): unknown {
  if (!isNode(value)) return value;
  if (ancestors.has(value) || ancestors.size > 100) throw new Error('Recursive routing YAML alias');
  const path = new Set(ancestors).add(value);
  if (isAlias(value)) return cloneResolved(doc, value.resolve(doc), path);
  const copy = value.clone();
  if (!keepAnchors && 'anchor' in copy) delete copy.anchor;
  if (isSeq(value) && isSeq(copy))
    copy.items = value.items.map((item) => cloneResolved(doc, item, path, keepAnchors));
  if (isMap(value) && isMap(copy)) {
    for (const [index, pair] of copy.items.entries()) {
      pair.key = cloneResolved(doc, value.items[index].key, path, keepAnchors);
      pair.value = cloneResolved(doc, value.items[index].value, path, keepAnchors);
    }
  }
  return copy;
}

// Materialize merge sources before clearing known keys, so inheritance cannot
// silently restore an explicitly cleared strategy or limit.
function expandRuleMerges(map: YAMLMap): YAMLMap {
  const merge = map.items.find(
    ({ key }) =>
      isScalar(key) &&
      key.value === '<<' &&
      (key.tag ? key.tag === 'tag:yaml.org,2002:merge' : !key.type || key.type === 'PLAIN')
  );
  if (!merge) return map;
  const merged = merge.value;
  const sources = isSeq(merged) ? merged.items : [merged];
  for (const source of sources) {
    if (!isMap(source)) continue;
    for (const pair of expandRuleMerges(source).items) {
      if (!map.has(pair.key)) map.add(pair);
    }
  }
  map.delete('<<');
  return map;
}

export function readCooldownMap(doc: Document) {
  const source = effectiveYamlNode(doc, 'routing.cooldown');
  if (source === undefined || (isScalar(source) && source.value === null)) return undefined;
  if (!isMap(source)) throw new Error('routing.cooldown · YAML { … }');
  return source;
}

// Keep scalar spellings, comments and extension fields when a map is inherited.
export function copyMergedYamlMap(doc: Document, source: YAMLMap): YAMLMap {
  const copy = cloneResolved(doc, source) as YAMLMap;
  return expandRuleMerges(copy);
}

function sourceMaps(doc: Document, value: unknown, plain: boolean): YAMLMap[] {
  if (isAlias(value)) value = cloneResolved(doc, value);
  if (!isSeq(value)) return [];
  // The common case has no aliases. Only edited rows will be cloned.
  if (plain) return value.items.filter(isMap);
  return value.items
    .map((item) => cloneResolved(doc, item, new Set(), !isAlias(item)))
    .filter(isMap)
    .map(expandRuleMerges);
}

function sameValue(a: unknown, b: unknown) {
  return (
    a === b ||
    (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b))
  );
}

function mergeFields(
  doc: Document,
  original: YAMLMap | undefined,
  fields: string[],
  values: Record<string, unknown>,
  previous?: Record<string, unknown>
): YAMLMap {
  if (original && previous && sameValue(previous, values)) return original;
  const candidate = original ? original.clone() : doc.createNode({});
  if (!isMap(candidate)) throw new Error('Routing rule must be a mapping');
  const map: YAMLMap = candidate;
  for (const field of fields) {
    const key = field.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    if (previous && sameValue(previous[key], values[key])) continue;
    if ((!previous || key in previous || key in values) && !(field === key && key in values))
      map.delete(field);
  }
  for (const [key, value] of Object.entries(values)) {
    const old = original?.get(key, true);
    // Canonicalize provider and plan names only on an edited subscription.
    if (
      previous &&
      sameValue(previous[key], value) &&
      !(
        fields === subscriptionFields &&
        isSeq(old) &&
        (key === 'providers' || key === 'plan-types') &&
        !sameValue(old.toJS(doc), value)
      )
    )
      continue;
    if (key === 'queue' && isMap(old) && value && typeof value === 'object') {
      const queue = expandRuleMerges(old.clone() as YAMLMap);
      const before = previous?.queue as Record<string, unknown> | undefined;
      for (const [name, setting] of Object.entries(value)) {
        if (!before || !sameValue(before[name], setting)) queue.set(name, setting);
      }
      map.set(key, queue);
      continue;
    }
    const node = doc.createNode(value);
    if (isNode(old) && isNode(node)) {
      node.comment = old.comment;
      node.commentBefore = old.commentBefore;
      node.spaceBefore = old.spaceBefore;
    }
    map.set(key, node);
  }
  return map;
}

// Stable form IDs distinguish an edited/reordered rule from an unrelated new one.
export function preserveRoutingOverrideNodes(
  doc: Document,
  rules: RoutingPriorityOverrideVisualEntry[],
  baseline: RoutingPriorityOverrideVisualEntry[],
  serialized: Array<Record<string, unknown>>,
  serializedBaseline: Array<Record<string, unknown>>,
  subscriptionKey: (value: unknown) => string,
  plain = false
) {
  const source =
    doc.getIn(['routing', 'priority-overrides'], true) ??
    doc.getIn(['routing', 'priorityOverrides'], true);
  const originals = new Map(
    sourceMaps(doc, source, plain).map((entry) => [String(entry.get('priority')), entry])
  );
  const previousRules = new Map(
    baseline.map((rule, index) => [rule.clientId, { rule, values: serializedBaseline[index] }])
  );
  return serialized.map((values, index) => {
    const rule = rules[index];
    const saved = previousRules.get(rule.clientId);
    const previous = saved?.rule;
    const original = previous && originals.get(previous.priority);
    const previousValues = saved?.values;
    if (original && previousValues && sameValue(previousValues, values)) return original;
    const map = mergeFields(
      doc,
      original,
      priorityFields,
      values,
      original ? previousValues : undefined
    );
    const oldCodex = original?.get('codex', true);
    if (
      (!previousValues || !sameValue(values.codex, previousValues.codex)) &&
      (isMap(oldCodex) || values.codex)
    ) {
      const node = (
        isMap(oldCodex) ? expandRuleMerges(oldCodex.clone() as YAMLMap) : doc.createNode({})
      ) as YAMLMap;
      if (isMap(node)) {
        const draft = (values.codex ?? {}) as Record<string, unknown>;
        for (const key of codexIdentityFields) {
          if (key in draft) node.set(key, draft[key]);
          else node.delete(key);
        }
        if (node.items.length) map.set('codex', node);
        else map.delete('codex');
      }
    }
    if (
      rule.subscriptionOverrides.length > 0 &&
      (!previousValues ||
        !sameValue(values['subscription-overrides'], previousValues['subscription-overrides']))
    ) {
      const oldSubscriptions = sourceMaps(
        doc,
        original?.get('subscription-overrides', true) ??
          original?.get('subscriptionOverrides', true),
        plain
      );
      const byScope = new Map(
        oldSubscriptions.map((item) => [subscriptionKey(item.toJS(doc)), item])
      );
      const byId = new Map(
        previous?.subscriptionOverrides.map((entry, i) => [entry.clientId, { entry, i }])
      );
      const subscriptions = values['subscription-overrides'] as Array<Record<string, unknown>>;
      map.set(
        'subscription-overrides',
        doc.createNode(
          rule.subscriptionOverrides.map((subscription, subscriptionIndex) => {
            const old = byId.get(subscription.clientId);
            const oldNode = old && byScope.get(subscriptionKey(old.entry));
            const oldIndex = old?.i ?? -1;
            const oldValues = (
              previousValues?.['subscription-overrides'] as
                | Array<Record<string, unknown>>
                | undefined
            )?.[oldIndex];
            return mergeFields(
              doc,
              oldNode,
              subscriptionFields,
              subscriptions?.[subscriptionIndex] ?? {},
              oldNode ? oldValues : undefined
            );
          })
        )
      );
    }
    return map;
  });
}
