import type { ModelAlias } from '@/types';
import {
  CODEX_CUSTOM_MODEL_GROUPS,
  type CodexCustomModelConfig,
  type CodexCustomModelGroup,
} from '@/types/config';
import { normalizeModelDisplayName } from '@/utils/modelDisplayName';
import { normalizeModelContextLength } from '@/utils/modelContextLength';
import { normalizeModelInputModalities } from '@/utils/modelInputModalities';
import { normalizeModelThinking } from '@/utils/modelThinking';
import { normalizeModelCompatibility } from '@/utils/modelCompatibility';
import * as scalars from './transformScalars';

const { isRecord, normalizeString, preferredField } = scalars;

const normalizeCodexCustomModelGroups = (value: unknown): CodexCustomModelGroup[] => {
  if (!Array.isArray(value)) return [];

  const requested = new Set(
    value
      .map((item) =>
        String(item ?? '')
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
  );

  return CODEX_CUSTOM_MODEL_GROUPS.filter((group) => requested.has(group));
};

export const normalizeCodexCustomModels = (
  value: unknown
): CodexCustomModelConfig[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const indexById = new Map<string, number>();
  const models: CodexCustomModelConfig[] = [];

  value.forEach((item) => {
    if (!isRecord(item)) return;

    const id = String(item.id ?? '').trim();
    if (!id) return;

    const groups = normalizeCodexCustomModelGroups(item.groups);
    if (groups.length === 0) return;

    const displayNameRaw = item['display-name'] ?? item.displayName;
    const displayName = normalizeString(displayNameRaw)?.trim() || undefined;
    const key = id.toLowerCase();
    const existingIndex = indexById.get(key);

    if (existingIndex !== undefined) {
      const existing = models[existingIndex];
      const merged = new Set<CodexCustomModelGroup>(existing.groups);
      groups.forEach((group) => merged.add(group));
      existing.groups = CODEX_CUSTOM_MODEL_GROUPS.filter((group) => merged.has(group));
      if (!existing.displayName && displayName) {
        existing.displayName = displayName;
      }
      return;
    }

    indexById.set(key, models.length);
    models.push({
      id,
      displayName,
      groups,
    });
  });

  return models;
};

// Preserve extension fields and replace only the aliases understood by this provider.
const modelAliasKeys = [
  'id',
  'model',
  'alias',
  'display_name',
  'display-name',
  'displayName',
  'max-context-length',
  'maxContextLength',
  'priority',
  'test-model',
  'testModel',
];

export const normalizeModelAliases = (
  models: unknown,
  options: {
    preserveMatchingAliases?: boolean;
    supportsCompatibility?: boolean;
    supportsInputModalities?: boolean;
  } = {}
): ModelAlias[] => {
  if (!Array.isArray(models)) return [];
  const aliases: ModelAlias[] = [];
  for (const item of models) {
    if (typeof item === 'string') {
      const name = item.trim();
      if (name) aliases.push({ name });
      continue;
    }
    if (!isRecord(item)) continue;

    const name = item.name || item.id || item.model;
    if (!name) continue;
    const alias = item.alias || item.display_name;
    const displayName = normalizeModelDisplayName(
      preferredField(item, 'display-name', 'displayName')
    );
    const priority = item.priority;
    const maxContextLength = normalizeModelContextLength(
      preferredField(item, 'max-context-length', 'maxContextLength')
    );
    const testModel = item['test-model'] ?? item.testModel;
    const entry: ModelAlias = { ...item, name: String(name) };
    for (const key of modelAliasKeys) {
      delete entry[key];
    }
    if (displayName !== undefined) entry.displayName = displayName;
    if (maxContextLength !== undefined) entry.maxContextLength = maxContextLength;
    if (options.supportsInputModalities) {
      const modalities = normalizeModelInputModalities(
        preferredField(item, 'input-modalities', 'inputModalities')
      );
      delete entry['input-modalities'];
      delete entry.inputModalities;
      if (modalities !== undefined) entry.inputModalities = modalities;
    }
    const thinking = normalizeModelThinking(item.thinking);
    delete entry.thinking;
    if (thinking !== undefined) entry.thinking = thinking;
    if (options.supportsCompatibility !== false) {
      const isCompat = normalizeModelCompatibility(preferredField(item, 'is-compat', 'isCompat'));
      delete entry['is-compat'];
      delete entry.isCompat;
      if (isCompat !== undefined) entry.isCompat = isCompat;
    }
    if (alias && (options.preserveMatchingAliases || alias !== name)) {
      entry.alias = String(alias);
    }
    if (priority !== undefined) {
      const parsed = Number(priority);
      if (Number.isFinite(parsed)) {
        entry.priority = parsed;
      }
    }
    if (testModel) {
      entry.testModel = String(testModel);
    }
    aliases.push(entry);
  }
  return aliases;
};

export const normalizeExcludedModels = (input: unknown): string[] => {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\n,]/)
      : [];
  const seen = new Set<string>();
  const normalized: string[] = [];

  rawList.forEach((item) => {
    const trimmed = String(item ?? '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    normalized.push(trimmed);
  });

  return normalized;
};

export function readOauthProviderMap(
  payload: unknown,
  field: 'oauth-excluded-models' | 'oauth-model-alias'
): Record<string, unknown> | undefined {
  if (!isRecord(payload)) return undefined;
  const alternate = field === 'oauth-excluded-models' ? 'oauthExcludedModels' : 'oauthModelAlias';
  // A present but empty wrapper means no configuration, not a provider name.
  for (const key of [field, alternate, 'items']) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) continue;
    const value = payload[key];
    return isRecord(value) ? value : undefined;
  }
  return payload;
}

export const normalizeOauthExcluded = (payload: unknown): Record<string, string[]> | undefined => {
  const source = readOauthProviderMap(payload, 'oauth-excluded-models');
  if (!source) return undefined;
  const map: Record<string, string[]> = {};
  Object.entries(source).forEach(([provider, models]) => {
    const key = provider.trim();
    if (!key || (!Array.isArray(models) && typeof models !== 'string')) return;
    const normalized = normalizeExcludedModels(models);
    map[key.toLowerCase()] = normalized;
  });
  return map;
};
