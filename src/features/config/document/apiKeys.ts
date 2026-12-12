import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { parseDocument } from 'yaml';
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

export function syncApiKeyGroupsInDoc(
  doc: YamlDocument,
  currentYaml: string,
  baselineKeys: string[],
  nextKeys: string[]
): void {
  const rawGroups = readMergedYamlField(parseDocument(currentYaml), ['api-key-groups']);
  if (!Array.isArray(rawGroups)) return;

  const baselineSet = new Set(baselineKeys);
  const nextSet = new Set(nextKeys);
  const renameByKey = new Map<string, string>();

  if (baselineKeys.length === nextKeys.length) {
    baselineKeys.forEach((previousKey, index) => {
      const nextKey = nextKeys[index];
      if (
        previousKey &&
        nextKey &&
        previousKey !== nextKey &&
        !nextSet.has(previousKey) &&
        !baselineSet.has(nextKey)
      ) {
        renameByKey.set(previousKey, nextKey);
      }
    });
  }

  const seen = new Set<string>();
  const groups = rawGroups.flatMap((rawGroup) => {
    const group = asRecord(rawGroup);
    const previousKey = extractApiKeyValue(rawGroup);
    if (!group || !previousKey) return [];

    const apiKey = renameByKey.get(previousKey) ?? previousKey;
    if (!nextSet.has(apiKey) || seen.has(apiKey)) return [];
    seen.add(apiKey);

    const normalized: Record<string, unknown> = { ...group, 'api-key': apiKey };
    delete normalized.apiKey;
    delete normalized.key;
    delete normalized.Key;
    return [normalized];
  });

  detachErrorRuleAliases(doc, doc.getIn(['api-key-groups'], true));
  if (groups.length > 0) {
    doc.setIn(['api-key-groups'], groups);
  } else {
    doc.deleteIn(['api-key-groups']);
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
