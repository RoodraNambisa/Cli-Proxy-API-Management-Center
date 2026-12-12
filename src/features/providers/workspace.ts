import type { ApiKeyEntry, ModelAlias, OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import type { KeyStats } from '@/utils/usage';
import { tierPolicies, type TierFields } from '@/utils/serviceTierPolicy';
import {
  getOpenAIProviderStats,
  getStatsForIdentity,
  hasDisableAllModelsRule,
} from '@/components/providers/utils';

export const families = ['codex', 'openai', 'claude', 'gemini', 'interactions', 'vertex'] as const;
export type Family = (typeof families)[number];
export type Provider = ProviderKeyConfig | OpenAIProviderConfig;
export type NativeFamily = Exclude<Family, 'openai'>;
export type ProviderGroups = Record<NativeFamily, ProviderKeyConfig[]> & {
  openai: OpenAIProviderConfig[];
};
export type Filters = {
  search: string;
  status: 'all' | 'enabled' | 'disabled' | 'failures';
  models: ReadonlySet<string>;
  sort: 'name' | 'priority' | 'recent-success';
  descending: boolean;
};

export const initialFilters: Filters = {
  search: '',
  status: 'all',
  models: new Set(),
  sort: 'priority',
  descending: false,
};

export function isOpenAI(item: Provider): item is OpenAIProviderConfig {
  return 'apiKeyEntries' in item;
}

export function isDisabled(item: Provider) {
  if (item.disabled) return true;
  if (!isOpenAI(item)) return hasDisableAllModelsRule(item.excludedModels);
  return item.apiKeyEntries.length > 0 && item.apiKeyEntries.every((entry) => entry.disabled);
}

export function providerStats(item: Provider, stats: KeyStats) {
  return isOpenAI(item) ? getOpenAIProviderStats(item, stats) : getStatsForIdentity(item, stats);
}

// Never index URL credentials, query parameters or fragments in the provider search.
export function displayEndpoint(value?: string) {
  return (
    value
      ?.trim()
      .split(/[?#]/, 1)[0]
      .replace(/^((?:[\w+.-]+:)?\/\/)?[^/]*@/, '$1') ?? ''
  );
}

export function tierSummary(fields?: TierFields) {
  const policy = fields?.['service-tier-policy'];
  const exceptions = Object.entries(fields?.['service-tier-models'] ?? {}).filter(
    ([name, value]) => name.trim() && value !== 'inherit' && tierPolicies.includes(value)
  );
  return {
    policy: policy && policy !== 'inherit' && tierPolicies.includes(policy) ? policy : undefined,
    exceptions,
  };
}

// Child models are kept in their original wire format for round-trip editing.
// Only the public model labels belong in the search index and the detail view.
export function keyModels(entry: ApiKeyEntry): ModelAlias[] {
  const raw = entry.management?.models;
  if (!Array.isArray(raw)) return [];
  const result: ModelAlias[] = [];
  for (const model of raw) {
    if (typeof model === 'string') {
      if (model.trim()) result.push({ name: model.trim() });
      continue;
    }
    if (!model || typeof model !== 'object') continue;
    const name = model.name ?? model.id ?? model.model;
    if (typeof name !== 'string' || !name.trim()) continue;
    const alias = model.alias ?? model.display_name;
    const displayName = model['display-name'] ?? model.displayName;
    result.push({
      name: name.trim(),
      alias: typeof alias === 'string' ? alias.trim() : undefined,
      displayName: typeof displayName === 'string' ? displayName.trim() : undefined,
    });
  }
  return result;
}

export function providerModels(item: Provider): ModelAlias[] {
  const parent = item.models ?? [];
  if (!isOpenAI(item)) return parent;
  return parent.concat(item.apiKeyEntries.flatMap(keyModels));
}

const selectedModel = (model: ModelAlias, selected: ReadonlySet<string>) =>
  selected.has(model.name) || (!!model.alias && selected.has(model.alias));

const modelText = (model: ModelAlias) =>
  [model.name, model.alias, model.displayName].filter(Boolean).join(' ').toLowerCase();

const terms = (search: string) => search.trim().toLowerCase().split(/\s+/).filter(Boolean);

export function previewModels(models: ModelAlias[], filters: Filters) {
  const words = terms(filters.search);
  if (!words.length && !filters.models.size) return models;
  const hits: ModelAlias[] = [];
  const rest: ModelAlias[] = [];
  for (const model of models) {
    const text = modelText(model);
    const match = selectedModel(model, filters.models) || words.some((word) => text.includes(word));
    (match ? hits : rest).push(model);
  }
  return [...hits, ...rest];
}

// Keep original indices throughout. All mutations and editor routes address the unfiltered array.
export function visibleIndices(
  configs: Provider[],
  family: string,
  filters: Filters,
  stats: KeyStats
): number[] {
  const words = terms(filters.search);
  const bySuccess = filters.sort === 'recent-success';
  const rows = configs.flatMap((config, index) => {
    if (filters.status === 'disabled' && !isDisabled(config)) return [];
    if (filters.status === 'enabled' && isDisabled(config)) return [];
    const usage = bySuccess || filters.status === 'failures' ? providerStats(config, stats) : null;
    if (filters.status === 'failures' && !usage?.failure) return [];
    const models = filters.models.size || words.length ? providerModels(config) : [];
    if (filters.models.size && !models.some((model) => selectedModel(model, filters.models)))
      return [];
    const endpoint = displayEndpoint(config.baseUrl);
    const name = (isOpenAI(config) ? config.name : config.channelName) || config.prefix || endpoint;
    if (words.length) {
      const text = [
        family,
        name,
        config.channelName,
        config.prefix,
        endpoint,
        ...models.map(modelText),
        ...(isOpenAI(config) ? config.apiKeyEntries.map((entry) => entry.channelName) : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!words.every((word) => text.includes(word))) return [];
    }
    return [{ index, name, priority: config.priority, success: usage?.success ?? 0 }];
  });
  const direction = filters.descending ? -1 : 1;
  rows.sort((a, b) => {
    if (filters.sort === 'priority') {
      if ((a.priority == null) !== (b.priority == null)) return a.priority == null ? 1 : -1;
      const diff = (a.priority ?? 0) - (b.priority ?? 0);
      if (diff) return direction * diff;
    }
    if (bySuccess && a.success !== b.success) return direction * (a.success - b.success);
    if (filters.sort === 'name' || isOpenAI(configs[a.index])) {
      return direction * a.name.localeCompare(b.name) || a.index - b.index;
    }
    return a.index - b.index;
  });
  return rows.map(({ index }) => index);
}
