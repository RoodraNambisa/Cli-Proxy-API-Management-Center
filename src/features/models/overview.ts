import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useAuthStore } from '@/stores/useAuthStore';
import { useStartupStatusStore } from '@/stores/useStartupStatusStore';
import { managementRestriction } from '@/services/api/managementAccess';
import { apiKeysApi } from '@/services/api/apiKeys';
import { useConfigStore } from '@/stores/useConfigStore';
import { captureManagementSession } from '@/stores/connectionLifecycle';
import { useModelsStore } from '@/stores/useModelsStore';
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
  scope?: ModelScope;
  restriction?: string;
  models: ModelInfo[] | null;
}

// The management model registry is only complete after startup. Reuse the
// existing status subscription instead of starting a second poller.
export function useAwaitingModels() {
  const key = useAuthStore(managementConnectionKey);
  return useStartupStatusStore(
    (state) => state.connectionKey === key && state.snapshot?.status === 'initializing'
  );
}

// A missing endpoint may have a legacy alternative. An access decision is final.
export function throwIfAccessDenied(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  if (status === 401 || status === 403) throw error;
}

export function overviewError(error: unknown): ModelOverview | null {
  const restriction = managementRestriction(error);
  return restriction ? { models: null, restriction } : null;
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
  const { apiBase, current } = captureManagementSession();
  const config = await configRead;
  if (signal.aborted || !current()) return null;
  const store = useModelsStore.getState();
  if (config.raw?.['available-models-supported'] === true) {
    const models = await store.fetchAvailableModels(force, signal).catch((error: unknown) => {
      throwIfAccessDenied(error);
      return null;
    });
    return { scope: 'global', models };
  }

  // Some legacy deployments expose a public model list without a key-list endpoint.
  const missingKeys = (error: unknown) => {
    throwIfAccessDenied(error);
    return [];
  };
  const key = dashboardKeys
    ? firstApiKey(await dashboardKeys.catch(missingKeys))
    : (firstApiKey(config.apiKeys ?? []) ??
      firstApiKey(await apiKeysApi.list(signal).catch(missingKeys)));
  if (signal.aborted || !current()) return null;
  const models = await store.fetchModels(apiBase, key, force, signal).catch(() => null);
  return { scope: key ? 'firstKey' : 'anonymous', models };
}
