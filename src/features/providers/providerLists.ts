import {
  withDisableAllModelsRule,
  withoutDisableAllModelsRule,
} from '@/components/providers/utils';
import { providerCredentialsApi } from '@/features/providerCredentials/api';
import { providersApi } from '@/services/api';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useConfigStore } from '@/stores';
import type { Config } from '@/types';
import {
  families,
  isOpenAI,
  type Family,
  type NativeFamily,
  type Provider,
  type ProviderGroups,
} from './workspace';

const sources = {
  gemini: {
    field: 'geminiApiKeys',
    section: 'gemini-api-key',
    read: 'getGeminiKeys',
    save: 'saveGeminiKeys',
    remove: 'deleteGeminiKey',
    deleted: 'gemini_key_deleted',
  },
  interactions: {
    field: 'interactionsApiKeys',
    section: 'interactions-api-key',
    read: 'getInteractionsKeys',
    save: 'saveInteractionsKeys',
    remove: 'deleteInteractionsKey',
    deleted: 'interactions_key_deleted',
  },
  codex: {
    field: 'codexApiKeys',
    section: 'codex-api-key',
    read: 'getCodexConfigs',
    save: 'saveCodexConfigs',
    remove: 'deleteCodexConfig',
    deleted: 'codex_config_deleted',
  },
  claude: {
    field: 'claudeApiKeys',
    section: 'claude-api-key',
    read: 'getClaudeConfigs',
    save: 'saveClaudeConfigs',
    remove: 'deleteClaudeConfig',
    deleted: 'claude_config_deleted',
  },
  vertex: {
    field: 'vertexApiKeys',
    section: 'vertex-api-key',
    read: 'getVertexConfigs',
    save: 'saveVertexConfigs',
    remove: 'deleteVertexConfig',
    deleted: 'vertex_config_deleted',
  },
  openai: {
    field: 'openaiCompatibility',
    section: 'openai-compatibility',
    read: 'getOpenAIProviders',
    deleted: 'openai_provider_deleted',
  },
} as const;

const currentList = (family: Family): Provider[] =>
  useConfigStore.getState().config?.[sources[family].field] ?? [];

const publish = (family: Family, list: Provider[]) => {
  // updateConfigValue also invalidates the section and the full config cache.
  useConfigStore.getState().updateConfigValue(sources[family].section, list);
};

function legacyMatch(target: Provider, other: Provider) {
  if (isOpenAI(target)) return isOpenAI(other) && target.name === other.name;
  return (
    !isOpenAI(other) &&
    target.apiKey.trim() === other.apiKey.trim() &&
    (target.baseUrl ?? '').trim() === (other.baseUrl ?? '').trim()
  );
}

export type ListRequest = {
  connection: ApiClientConnectionSnapshot;
  signal: AbortSignal;
  current: () => boolean;
};

export async function refreshProviderLists({ connection, signal, current }: ListRequest) {
  // Join a layout refresh without starting a page-owned request in the global store.
  const store = useConfigStore.getState();
  const [lists, shared] = await Promise.all([
    Promise.allSettled(
      families.map((id) => providersApi[sources[id].read](signal, connection))
    ),
    store.loading ? store.fetchConfig(undefined, true).catch(() => null) : null,
  ]);
  if (!current()) return;
  // Only a scoped /config read can supply missing groups. An in-flight layout
  // request may have started before this connection was established.
  let fallback;
  if (lists.some((result) => result.status === 'rejected')) {
    const raw = await apiClient.getAtConnection(connection, '/config', { signal });
    if (!current()) return;
    fallback = normalizeConfigResponse(raw);
  }
  for (const [index, result] of lists.entries()) {
    if (!current()) return;
    const id = families[index];
    const field = sources[id].field;
    const latest = useConfigStore.getState().config?.[field];
    // Another editor or refresh may have published a newer list while this read was pending.
    if (latest !== store.config?.[field] && (!shared || latest !== shared[field])) continue;
    publish(id, result.status === 'fulfilled' ? result.value : (fallback?.[field] ?? []));
  }
}

export type ProviderToggle = {
  family: NativeFamily;
  index: number;
  source: ProviderGroups[NativeFamily];
  updated: ProviderGroups[NativeFamily];
};

export function providerGroups(data: Config | null, toggle: ProviderToggle | null) {
  const lists: ProviderGroups = {
    gemini: data?.geminiApiKeys ?? [],
    interactions: data?.interactionsApiKeys ?? [],
    codex: data?.codexApiKeys ?? [],
    claude: data?.claudeApiKeys ?? [],
    vertex: data?.vertexApiKeys ?? [],
    openai: data?.openaiCompatibility ?? [],
  };
  // Optimistic state belongs to this view. A failed or canceled write never rolls back the store.
  if (toggle && lists[toggle.family] === toggle.source) lists[toggle.family] = toggle.updated;
  return lists;
}

export function prepareToggle(
  family: NativeFamily,
  source: ProviderGroups[NativeFamily],
  index: number,
  enabled: boolean
): ProviderToggle | undefined {
  if (currentList(family) !== source) return;
  const entry = source[index];
  const next = {
    ...entry,
    disabled: entry.credentialId ? !enabled : entry.disabled,
    excludedModels: enabled
      ? withoutDisableAllModelsRule(entry.excludedModels)
      : withDisableAllModelsRule(entry.excludedModels),
  };
  return { family, index, source, updated: source.map((row, i) => (i === index ? next : row)) };
}

export async function saveToggle(
  { family, index, source, updated }: ProviderToggle,
  { connection, signal, current }: ListRequest
) {
  const entry = source[index];
  const next = updated[index];
  const api = sources[family];
  if (entry.credentialId && entry.revision) {
    await providerCredentialsApi.save(
      { id: entry.credentialId, kind: family, revision: entry.revision, values: {} },
      { disabled: next.disabled, 'excluded-models': next.excludedModels },
      connection,
      signal
    );
    if (!current()) return;
    // A successful patch invalidates the displayed revision, even when the reload fails.
    const fresh = await providersApi[api.read](signal, connection).catch(() => null);
    if (!current()) return;
    if (currentList(family) !== source) return 'changed';
    if (!fresh) {
      publish(
        family,
        updated.map((row) => (row === next ? { ...row, revision: undefined } : row))
      );
      return 'stale';
    }
    publish(family, fresh);
  } else {
    await providersApi[api.save](updated, { connection, signal });
    if (!current()) return;
    if (currentList(family) !== source) return 'changed';
    publish(family, updated);
  }
  return 'saved';
}

// A versioned row may move while the prompt is open. A legacy row must retain its identity.
export function prepareDeletion(family: Family, entry: Provider) {
  const id = entry.credentialId?.trim();
  let revision = entry.revision?.trim();
  const findTarget = (list: Provider[]) => {
    if (!id) return list.find((row) => row === entry);
    const matches = list.filter((row) => row.credentialId === id);
    if (matches.length !== 1) return;
    const target = matches[0];
    if (target.revision?.trim()) return target.revision.trim() === revision ? target : undefined;
    return target === entry ? target : undefined;
  };

  // Resolve a missing revision before opening the prompt, never after confirmation.
  const resolveRevision = async ({ connection, signal, current }: ListRequest) => {
    if (!id) return false;
    const detail = await providerCredentialsApi.get(id, connection, signal);
    if (
      !current() ||
      detail.id !== id ||
      detail.kind !== family ||
      detail.parent_id ||
      !detail.revision?.trim()
    ) {
      return false;
    }
    revision = detail.revision;
    return true;
  };

  const remove = async ({ connection, signal, current }: ListRequest) => {
    const before = currentList(family);
    if (!findTarget(before)) return 'changed';
    if (id) {
      if (!revision) return 'changed';
      await providerCredentialsApi.remove({ id, revision }, connection, signal);
    } else {
      // Legacy key/base URL deletion removes every match, even across prefixes.
      if (before.filter((row) => legacyMatch(entry, row)).length !== 1) return 'ambiguous';
      const request = { connection, signal };
      if (isOpenAI(entry)) {
        await providersApi.deleteOpenAIProvider(entry.name, request);
      } else {
        if (family === 'openai') return 'changed';
        await providersApi[sources[family].remove](entry.apiKey, entry.baseUrl, request);
      }
    }
    if (!current()) return;
    const latest = currentList(family);
    const target = findTarget(latest);
    if (!target) return 'changed';
    publish(
      family,
      latest.filter((row) => row !== target)
    );
    return 'deleted';
  };

  return {
    matches: () => Boolean(findTarget(currentList(family))),
    resolveRevision: id && !revision ? resolveRevision : undefined,
    remove,
    successKey: 'notification.' + sources[family].deleted,
  };
}
