import { apiKeysApi } from '@/services/api/apiKeys';
import { useConfigStore } from '@/stores/useConfigStore';
import { captureModelConnection, useModelsStore } from '@/stores/useModelsStore';
import type { Config } from '@/types';
import type { ModelInfo } from '@/utils/models';

export const modelVisibility = {
  global: { label: null, empty: 'console_overview.no_models' },
  firstKey: {
    label: 'console_overview.models_first_key',
    empty: 'console_overview.models_first_key_empty',
  },
  anonymous: {
    label: 'console_overview.models_anonymous',
    empty: 'console_overview.models_anonymous_empty',
  },
} as const;

export type ModelScope = keyof typeof modelVisibility;

export interface ModelOverview {
  scope: ModelScope;
  models: ModelInfo[] | null;
}

function firstApiKey(keys: unknown[]) {
  for (const item of keys) {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
    const value =
      typeof item === 'string'
        ? item
        : (record?.['api-key'] ?? record?.apiKey ?? record?.key ?? record?.Key);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
}

// Join the layout's in-flight refresh before deciding whether a client key is needed.
export function readOverviewConfig() {
  const { config, loading, fetchConfig } = useConfigStore.getState();
  return config && !loading ? Promise.resolve(config) : fetchConfig(undefined, loading);
}

export async function readModelOverview(
  configRead: Promise<Config>,
  force: boolean,
  signal: AbortSignal,
  dashboardKeys?: Promise<unknown[]>
): Promise<ModelOverview | null> {
  const { apiBase, current } = captureModelConnection();
  const config = await configRead;
  if (signal.aborted || !current()) return null;
  const store = useModelsStore.getState();
  if (config.raw?.['available-models-supported'] === true) {
    const models = await store.fetchAvailableModels(force, signal).catch(() => null);
    return { scope: 'global', models };
  }

  // Some legacy deployments expose a public model list without a key-list endpoint.
  const key = dashboardKeys
    ? firstApiKey(await dashboardKeys.catch(() => []))
    : (firstApiKey(config.apiKeys ?? []) ??
      firstApiKey(await apiKeysApi.list(signal).catch(() => [])));
  if (signal.aborted || !current()) return null;
  const models = await store.fetchModels(apiBase, key, force, signal).catch(() => null);
  return { scope: key ? 'firstKey' : 'anonymous', models };
}
