import { isAlias, isMap, isScalar, type Document } from 'yaml';
import { normalizeApiKeyName } from './apiKeyGroups';
import { detachErrorRuleAliases } from './requestScopedErrorsYaml';

const nameAt = (names: Record<string, string>, key: string): string =>
  Object.prototype.hasOwnProperty.call(names, key) ? names[key] : '';

// Compare against the form baseline, never against a newer server-side label.
export function apiKeyNameChanges(
  keys: Set<string>,
  baseline: Record<string, string>,
  names: Record<string, string>,
  sources: ReadonlyMap<string, string>
): Map<string, string> {
  const changes = new Map<string, string>();
  for (const key of keys) {
    const previous = sources.get(key) ?? key;
    const before = nameAt(baseline, previous);
    const value = nameAt(names, key);
    if (before === value) continue;
    const name = normalizeApiKeyName(value);
    if (name !== normalizeApiKeyName(before)) changes.set(key, name);
  }
  return changes;
}

const legacyKeyFields = ['apiKey', 'key', 'Key'];

export function writeApiKeyGroupYaml(
  doc: Document,
  item: unknown,
  effective: Record<string, unknown> | null,
  key: string | undefined,
  name: string | undefined
) {
  const legacy =
    key !== undefined &&
    legacyKeyFields.some((field) =>
      effective ? field in effective : isMap(item) && item.has(field)
    );
  const current = effective ? effective['api-key'] : isMap(item) && item.get('api-key');
  const normalize = key !== undefined && (current !== key || legacy);
  if (!normalize && name === undefined) return item;

  const group = isMap(item) ? item : doc.createNode(effective ?? {});
  if (isAlias(item)) {
    group.comment = item.comment;
    group.commentBefore = item.commentBefore;
  }
  if (group.anchor) detachErrorRuleAliases(doc, group);
  // Deleting a local override must not reveal the merged field again.
  if (effective && (name === '' || legacy) && group.delete('<<')) {
    for (const [field, value] of Object.entries(effective)) {
      if (!group.has(field)) group.set(field, doc.createNode(value));
    }
  }
  if (normalize) {
    for (const field of legacyKeyFields) {
      if (!group.has('api-key')) {
        const pair = group.items.find(({ key }) => isScalar(key) && key.value === field);
        if (pair && isScalar(pair.key)) pair.key.value = 'api-key';
      }
      group.delete(field);
    }
    group.set('api-key', key);
  }
  if (name === '') group.delete('name');
  else if (name !== undefined) group.set('name', name);
  return group;
}
