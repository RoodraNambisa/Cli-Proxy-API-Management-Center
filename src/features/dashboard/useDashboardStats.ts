import { assertNotAborted } from '@/services/api/requestSignal';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { managementRestriction } from '@/services/api/managementAccess';
import {
  readModelOverview,
  readOverviewConfig,
  useAwaitingModels,
  overviewError,
  throwIfAccessDenied,
  type ModelScope,
} from '@/features/models/overview';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiKeysApi, authFilesApi, providersApi } from '@/services/api';
import { useAuthStore } from '@/stores';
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

const count = (result: PromiseSettledResult<unknown[]>) =>
  result.status === 'fulfilled' ? result.value.length : null;

interface DashboardStats {
  apiKeys: number | null;
  authFiles: number | null;
  attention: number;
  restriction?: string;
  models?: number | null;
  modelScope?: ModelScope;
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
  const starting = useAwaitingModels();
  const [stats, setStats] = useState<DashboardStats>();
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const load = useCallback(
    async (force = false, refreshingConfig?: Promise<Config>) => {
      if (!connected || !current || !apiBase || starting) {
        void refreshingConfig?.catch(() => undefined);
        return;
      }
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const { signal } = controller;
      setStats((previous) =>
        force && previous
          ? { ...previous, models: undefined, modelScope: undefined, restriction: undefined }
          : undefined
      );
      setRefreshing(true);

      // Older servers can omit individual lists.
      const configRead = refreshingConfig ?? readOverviewConfig();
      const config = configRead.catch((error: unknown) => {
        throwIfAccessDenied(error);
        return null;
      });
      const fromConfig = async (
        pick: (value: Config) => unknown[] | undefined,
        fallback: (signal?: AbortSignal) => Promise<unknown[]>,
        rawName: string
      ) => {
        const snapshot = await config;
        assertNotAborted(signal);
        if (snapshot) {
          const items = pick(snapshot);
          if (Array.isArray(items)) return items;
          if (snapshot.raw?.[rawName] === null) return [];
        }
        return fallback(signal);
      };
      const keys = fromConfig((data) => data.apiKeys, apiKeysApi.list, 'api-keys');
      const models = readModelOverview(configRead, force, signal, keys).catch(overviewError);
      const results = await Promise.allSettled([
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
      const [keysResult, filesResult, gemini, codex, claude, openai] = results;
      const restriction = results
        .map((r) => (r.status === 'rejected' ? managementRestriction(r.reason) : undefined))
        .find(Boolean);
      const files = filesResult.status === 'fulfilled' ? filesResult.value.files : null;
      const snapshot: DashboardStats = {
        restriction,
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
      const overview = await models;
      if (signal.aborted) return;
      setStats({
        ...snapshot,
        models: overview?.models?.length ?? null,
        modelScope: overview?.scope,
        restriction: overview?.restriction ?? restriction,
      });
      setRefreshing(false);
    },
    [apiBase, connected, current, starting]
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
  return {
    stats: connected && !starting ? stats : undefined,
    refreshing: connected && (starting || refreshing),
    refresh,
  };
}
