import { useCallback, useEffect, useRef, useState } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiKeysApi, authFilesApi, providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useModelsStore } from '@/stores';
import type { AuthFileItem, Config } from '@/types';
import { isDisabledAuthFile } from '@/utils/quota';

const healthyMessages = new Set(['ok', 'healthy', 'ready', 'success', 'available']);

function needsAttention(file: AuthFileItem) {
  if (isDisabledAuthFile(file)) return false;
  const message = String(file['status_message'] ?? file.statusMessage ?? '')
    .trim()
    .toLowerCase();
  return (
    file.unavailable ||
    file.status === 'error' ||
    file.quota_state === 'exhausted' ||
    (message !== '' && !healthyMessages.has(message))
  );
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

const count = (result: PromiseSettledResult<unknown[]>) =>
  result.status === 'fulfilled' ? result.value.length : null;

interface DashboardStats {
  apiKeys: number | null;
  authFiles: number | null;
  attention: number;
  models?: number | null;
  providers: Record<string, number | null>;
  updatedAt: Date;
}

export function useDashboardStats() {
  const current = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const apiBase = useAuthStore((state) => state.apiBase);
  const accessPath = useAuthStore((state) => state.managementAccessPath);
  const managementKey = useAuthStore((state) => state.managementKey);
  const generation = useAuthStore((state) => state.connectionGeneration);
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const fetchModels = useModelsStore((state) => state.fetchModels);
  const [stats, setStats] = useState<DashboardStats>();
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const load = useCallback(
    async (force = false, refreshingConfig?: Promise<Config>) => {
      if (!connected || !current || !apiBase) return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const { signal } = controller;
      if (!force) setStats(undefined);
      setRefreshing(true);

      // Join the layout's in-flight config refresh. Older servers can omit individual lists.
      const store = useConfigStore.getState();
      const configRead =
        refreshingConfig ??
        (store.loading ? store.fetchConfig(undefined, true) : Promise.resolve(store.config));
      const config = configRead.catch(() => null);
      const fromConfig = async (
        pick: (value: Config) => unknown[] | undefined,
        fallback: (signal?: AbortSignal) => Promise<unknown[]>,
        rawName: string
      ) => {
        const snapshot = await config;
        signal.throwIfAborted();
        if (snapshot) {
          const items = pick(snapshot);
          if (Array.isArray(items)) return items;
          if (snapshot.raw?.[rawName] === null) return [];
        }
        return fallback(signal);
      };
      const keys = fromConfig((data) => data.apiKeys, apiKeysApi.list, 'api-keys');
      const models = keys
        // Some legacy deployments expose a public model list without a key-list endpoint.
        .catch(() => [])
        .then(async (list) => {
          signal.throwIfAborted();
          return (await fetchModels(apiBase, firstApiKey(list), force, signal)).length;
        })
        .catch(() => null);
      const [keysResult, filesResult, gemini, codex, claude, openai] = await Promise.allSettled([
        keys,
        authFilesApi.list(undefined, signal),
        fromConfig((data) => data.geminiApiKeys, providersApi.getGeminiKeys, 'gemini-api-key'),
        fromConfig((data) => data.codexApiKeys, providersApi.getCodexConfigs, 'codex-api-key'),
        fromConfig((data) => data.claudeApiKeys, providersApi.getClaudeConfigs, 'claude-api-key'),
        fromConfig(
          (data) => data.openaiCompatibility,
          providersApi.getOpenAIProviders,
          'openai-compatibility'
        ),
      ]);
      if (signal.aborted) return;
      const files = filesResult.status === 'fulfilled' ? filesResult.value.files : null;
      const snapshot: DashboardStats = {
        apiKeys: count(keysResult),
        authFiles: files?.length ?? null,
        attention: files?.filter(needsAttention).length ?? 0,
        providers: {
          Gemini: count(gemini),
          Codex: count(codex),
          Claude: count(claude),
          OpenAI: count(openai),
        },
        updatedAt: new Date(),
      };
      setStats(snapshot);
      const modelCount = await models;
      if (signal.aborted) return;
      setStats({ ...snapshot, models: modelCount });
      setRefreshing(false);
    },
    [apiBase, connected, current, fetchModels]
  );

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      pending.current?.abort();
    };
  }, [load, accessPath, managementKey, generation]);

  const refresh = useCallback((configRead?: Promise<Config>) => load(true, configRead), [load]);
  useHeaderRefresh(refresh, current);
  return { stats: connected ? stats : undefined, refreshing: connected && refreshing, refresh };
}
