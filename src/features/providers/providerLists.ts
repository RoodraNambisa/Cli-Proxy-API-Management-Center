import {
  withDisableAllModelsRule,
  withoutDisableAllModelsRule,
} from '@/components/providers/utils';
import { legacyWrite } from './legacyWrite';
import { removeProviderAtIndex } from '@/services/api/providerSnapshot';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { providersApi } from '@/services/api';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useConfigStore } from '@/stores';
import type { Config } from '@/types';
import {
  families,
  isOpenAI,
  type NativeFamily,
  type Provider,
  type ProviderGroups,
} from './workspace';

import { sources, type KeyFamily, type ListFamily } from './providerSources';

const currentList = (family: ListFamily): Provider[] =>
  useConfigStore.getState().config?.[sources[family].field] ?? [];

const publish = (family: ListFamily, list: Provider[]) => {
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

export async function refreshXaiList({ connection, signal, current }: ListRequest) {
  const before = useConfigStore.getState().config?.xaiApiKeys;
  const list = await providersApi.getXaiConfigs(signal, connection);
  if (current() && useConfigStore.getState().config?.xaiApiKeys === before) publish('xai', list);
}

export async function refreshProviderLists({ connection, signal, current }: ListRequest) {
  // Join a layout refresh without starting a page-owned request in the global store.
  const store = useConfigStore.getState();
  const [lists, shared] = await Promise.all([
    Promise.allSettled(families.map((id) => providersApi[sources[id].read](signal, connection))),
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
  family: KeyFamily;
  index: number;
  source: ProviderGroups[NativeFamily];
  updated: ProviderGroups[NativeFamily];
};

export function providerGroups(data: Config | null, toggle: ProviderToggle | null) {
  const lists: ProviderGroups & { xai: ProviderGroups[NativeFamily] } = {
    xai: data?.xaiApiKeys ?? [],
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
  family: KeyFamily,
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
  // Older list-only servers can expose an ID without a conditional update API.
  // A managed row with a missing revision must be refreshed before mutation.
  if (
    entry.credentialId &&
    !entry.revision &&
    (family === 'xai' ||
      useConfigStore.getState().config?.raw?.['api-credential-management-supported'] === true)
  )
    return 'changed';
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
    const { rows, write } = await legacyWrite(
      family,
      index,
      entry,
      {
        connection,
        signal,
        current,
      },
      'toggle'
    );
    if (!current() || currentList(family) !== source) return 'changed';
    const merged = (rows as ProviderGroups[NativeFamily]).map((row, i) =>
      i === index ? { ...row, disabled: next.disabled, excludedModels: next.excludedModels } : row
    );
    if (family === 'xai') {
      await providersApi.setXaiExcludedModels(index, next.excludedModels ?? [], write);
    } else {
      await providersApi[api.save](merged, write);
    }
    if (!current()) return;
    if (currentList(family) !== source) return 'changed';
    publish(family, merged);
  }
  return 'saved';
}

// A versioned row may move while the prompt is open. A legacy row must retain its identity.
export function prepareDeletion(family: ListFamily, entry: Provider) {
  const id = entry.credentialId;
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
      if (before.filter((row) => legacyMatch(entry, row)).length !== 1) return 'ambiguous';
      const index = before.indexOf(entry);
      const { rows, write } = await legacyWrite(family, index, entry, {
        connection,
        signal,
        current,
      });
      if (!current() || currentList(family) !== before) return 'changed';
      if (rows.filter((row) => legacyMatch(entry, row)).length !== 1) return 'ambiguous';
      await removeProviderAtIndex(write);
      if (!current()) return;
      if (currentList(family) !== before) return 'changed';
      publish(
        family,
        rows.filter((_, i) => i !== index)
      );
      return 'deleted';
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
