import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { isAlias, isMap, isScalar, isSeq, type Alias, type Scalar, type YAMLSeq } from 'yaml';
import { apiKeyNameChanges, writeApiKeyGroupYaml } from '@/utils/apiKeyNamesYaml';
import type { WriteContext } from '@/features/config/document/writeContext';
import {
  asRecord,
  type YamlDocument,
  docHas,
  deleteIfMapEmpty,
} from '@/features/config/document/yaml';

function extractApiKeyValue(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? trimmed : null;
  }

  const record = asRecord(raw);
  if (!record) return null;

  const candidates = [record['api-key'], record.apiKey, record.key, record.Key];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    }
  }

  return null;
}

function parseApiKeysText(raw: unknown): string {
  if (!Array.isArray(raw)) return '';

  const keys: string[] = [];
  for (const item of raw) {
    const key = extractApiKeyValue(item);
    if (key) keys.push(key);
  }
  return keys.join('\n');
}

export function resolveApiKeysText(parsed: Record<string, unknown>): string {
  if (Object.prototype.hasOwnProperty.call(parsed, 'api-keys')) {
    return parseApiKeysText(parsed['api-keys']);
  }

  const auth = asRecord(parsed.auth);
  const providers = asRecord(auth?.providers);
  const configApiKeyProvider = asRecord(providers?.['config-api-key']);
  if (!configApiKeyProvider) return '';

  if (Object.prototype.hasOwnProperty.call(configApiKeyProvider, 'api-key-entries')) {
    return parseApiKeysText(configApiKeyProvider['api-key-entries']);
  }

  return parseApiKeysText(configApiKeyProvider['api-keys']);
}

export function splitApiKeysText(value: string): string[] {
  return value
    .split('\n')
    .map((key) => key.trim())
    .filter(Boolean);
}

// The form emits one change per confirmed row edit. Keep only original row
// numbers between changes. Deleting and later adding at the same position is
// not a replacement, and reordering cannot transfer another key's settings.
export function apiKeyRowOrigins(
  before: string[],
  after: string[],
  origins?: readonly number[]
): number[] {
  const byKey = new Map(before.map((key, i) => [key, origins?.[i] ?? i]));
  const current = after.map((key) => byKey.get(key) ?? -1);
  if (before.length !== after.length) return current;
  const changed = before.findIndex((value, i) => after[i] !== value);
  if (changed < 0 || current[changed] !== -1 || after.includes(before[changed])) return current;
  if (after.every((key, i) => i === changed || before[i] === key))
    current[changed] = origins?.[changed] ?? changed;
  return current;
}
function saveSequence(doc: YamlDocument, field: string, seq: YAMLSeq, items: unknown[]) {
  if (!items.length) {
    doc.delete(field);
    // A deleted override must not reactivate an inherited list.
    if (!doc.has('<<') || !Array.isArray(readMergedYamlField(doc, [field]))) return;
  }
  seq.items = items;
  if (doc.get(field, true) !== seq) doc.set(field, seq);
}

function writeKeyList(doc: YamlDocument, keys: string[], sources: ReadonlyMap<string, string>) {
  const existing = doc.get('api-keys', true);
  const seq: YAMLSeq = isSeq(existing) ? existing : doc.createNode([]);
  if (seq.anchor) detachErrorRuleAliases(doc, seq);
  const byKey = new Map<string, Scalar | Alias>();
  const resolved = seq.items.some(isAlias) ? readMergedYamlField(doc, ['api-keys']) : undefined;
  for (const [index, item] of seq.items.entries()) {
    if (!isScalar(item) && !isAlias(item)) continue;
    const value = isScalar(item) ? item.value : Array.isArray(resolved) && resolved[index];
    if (typeof value === 'string' && !byKey.has(value.trim())) byKey.set(value.trim(), item);
  }
  const items = keys.map((key) => {
    const source = byKey.has(key) ? key : (sources.get(key) ?? key);
    const item = byKey.get(source);
    if (!item) return doc.createNode(key);
    byKey.delete(source);
    if (isScalar(item)) item.value = key;
    else if (source !== key) return doc.createNode(key);
    return item;
  });
  saveSequence(doc, 'api-keys', seq, items);
}

function syncApiKeyGroupsInDoc(
  { doc, currentYaml }: WriteContext,
  next: Set<string>,
  listChanged: boolean,
  names: Map<string, string>,
  replacements: ReadonlyMap<string, string>
) {
  const field = 'api-key-groups';
  const existing = doc.get(field, true);
  // Ordinary rows need only their key. Resolve aliases and merges once, before any edits.
  const simple =
    isSeq(existing) &&
    existing.items.every((item) => {
      if (!isMap(item) || item.has('<<')) return false;
      const key = item.get('api-key');
      return typeof key === 'string' && !!key.trim();
    });
  const raw = simple ? undefined : readMergedYamlField(doc, [field]);
  if (!isSeq(existing) && !Array.isArray(raw) && !names.size) return;
  const groups: unknown[] = Array.isArray(raw) ? raw : [];
  const seq: YAMLSeq = isSeq(existing) ? existing : doc.createNode(groups);
  const byKey = new Map<string, number>();
  for (const [index, item] of seq.items.entries()) {
    const key =
      simple && isMap(item)
        ? extractApiKeyValue(item.get('api-key'))
        : extractApiKeyValue(asRecord(groups[index]));
    if (key && !byKey.has(key)) byKey.set(key, index);
  }

  if (!listChanged && !Array.from(names).some(([key, name]) => name || byKey.has(key))) return;
  if (seq.anchor) detachErrorRuleAliases(doc, seq);
  const retained: unknown[] = [];
  for (const [original, index] of byKey) {
    const nextKey = replacements.get(original);
    const key = nextKey && !byKey.has(nextKey) ? nextKey : original;
    if (!next.has(key) || (!listChanged && !names.has(key))) continue;
    const record = asRecord(groups[index]);
    // The label reader recognizes api-key and apiKey, but not the older key/Key spellings.
    const writeKey = listChanged || (record && !(record['api-key'] ?? record.apiKey));
    seq.items[index] = writeApiKeyGroupYaml(
      doc,
      seq.items[index],
      record,
      writeKey ? key : undefined,
      names.get(key)
    );
    names.delete(key);
    if (listChanged) retained.push(seq.items[index]);
  }
  if (listChanged && retained.length < seq.items.length && currentYaml.includes('*')) {
    // A removed row can contain anchors referenced by surviving rows.
    const keep = new Set(retained);
    const removed: YAMLSeq = doc.createNode([]);
    removed.items = seq.items.filter((item) => !keep.has(item));
    detachErrorRuleAliases(doc, removed);
  }
  const items = listChanged ? retained : seq.items;
  for (const [key, name] of names) {
    if (name) items.push(doc.createNode({ 'api-key': key, providers: [], name }));
  }
  saveSequence(doc, field, seq, items);
}

export function writeApiKeysInDoc(context: WriteContext) {
  const { doc, values, baselineValues, dirtyFields } = context;
  const listChanged = dirtyFields.has('apiKeysText');
  const keys = splitApiKeysText(values.apiKeysText);
  const next = new Set(keys);
  const sources = new Map<string, string>();
  const replacements = new Map<string, string>();
  if (listChanged) {
    const before = splitApiKeysText(baselineValues.apiKeysText);
    const origins = context.apiKeyOrigins ?? apiKeyRowOrigins(before, keys);
    const originalKeys = new Set(before);
    keys.forEach((key, index) => {
      const previous = before[origins[index]];
      if (previous && !next.has(previous) && !originalKeys.has(key)) {
        sources.set(key, previous);
        replacements.set(previous, key);
      }
    });
  }
  const names = dirtyFields.has('apiKeyNames')
    ? apiKeyNameChanges(next, baselineValues.apiKeyNames, values.apiKeyNames, sources)
    : new Map<string, string>();

  if (listChanged || names.size)
    syncApiKeyGroupsInDoc(context, next, listChanged, names, replacements);
  if (listChanged) {
    writeKeyList(doc, keys, sources);
    deleteLegacyApiKeysProvider(doc);
  }
}

export function deleteLegacyApiKeysProvider(doc: YamlDocument): void {
  if (docHas(doc, ['auth', 'providers', 'config-api-key', 'api-key-entries'])) {
    doc.deleteIn(['auth', 'providers', 'config-api-key', 'api-key-entries']);
  }
  if (docHas(doc, ['auth', 'providers', 'config-api-key', 'api-keys'])) {
    doc.deleteIn(['auth', 'providers', 'config-api-key', 'api-keys']);
  }
  deleteIfMapEmpty(doc, ['auth', 'providers', 'config-api-key']);
  deleteIfMapEmpty(doc, ['auth', 'providers']);
  deleteIfMapEmpty(doc, ['auth']);
}
