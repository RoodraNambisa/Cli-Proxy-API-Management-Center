import { type ApiClientConnectionSnapshot, apiClient } from '../client';
import type {
  GrokCatalogRefreshInfo,
  ModelProbeRequest,
  ModelProbeResult,
  CodexStateOptions,
  CodexStatePreview,
  CodexStateProxyResult,
} from './types';
import type { AuthFileModelItem } from '@/types/authFile';

export const diagnostics = {
  // Fetch models supported by a credential
  refreshXAIModels(name: string, connection: ApiClientConnectionSnapshot, signal?: AbortSignal) {
    return apiClient.postAtConnection<GrokCatalogRefreshInfo & { models: AuthFileModelItem[] }>(
      connection,
      '/auth-files/xai/models/refresh',
      { name },
      { signal }
    );
  },
  getGrokOptions(connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
    return apiClient.getAtConnection<import('@/types/grokDiagnostics').GrokOptions>(
      connection,
      '/auth-files/xai/options',
      { signal }
    );
  },
  previewGrokHeaders(
    input: import('@/types/grokDiagnostics').GrokHeaderPreviewRequest,
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal
  ) {
    return apiClient.postAtConnection<import('@/types/grokDiagnostics').GrokTransmission>(
      connection,
      '/auth-files/xai/headers/preview',
      input,
      { signal }
    );
  },

  async getModelsForAuthFile(
    name: string,
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<AuthFileModelItem[]> {
    const path = `/auth-files/models?name=${encodeURIComponent(name)}`;
    const data = connection
      ? await apiClient.getAtConnection<Record<string, unknown>>(
          connection,
          path,
          signal ? { signal } : undefined
        )
      : await apiClient.get<Record<string, unknown>>(path, signal ? { signal } : undefined);
    const models = data.models ?? data['models'];
    return Array.isArray(models) ? (models as AuthFileModelItem[]) : [];
  },

  // Run one request against the selected credential with cancellable test overrides.
  probeModel(
    input: ModelProbeRequest,
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal
  ) {
    return apiClient.postAtConnection<ModelProbeResult>(
      { ...connection, timeout: 0 },
      '/auth-files/models/probe',
      input,
      { signal, timeout: 0 }
    );
  },

  acquireCodexState(
    name: string,
    model: string,
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal,
    strategy: 'state' | 'cookie-only' = 'state'
  ) {
    return apiClient.postAtConnection<{
      cookie?: import('@/types/authFile').CodexCookieSnapshot;
      diagnostic?: boolean;
      model: string;
      previous_acquired: number;
      models: import('@/types/authFile').CodexStateSnapshot[];
    }>(
      connection,
      '/auth-files/codex/state',
      {
        name,
        model,
        action: 'acquire',
        diagnostic: true,
        ...(strategy === 'cookie-only' ? { strategy } : {}),
      },
      { signal }
    );
  },

  getCodexState(
    name: string,
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal,
    model?: string
  ) {
    return apiClient.getAtConnection<{
      cookie?: import('@/types/authFile').CodexCookieSnapshot;
      models: import('@/types/authFile').CodexStateSnapshot[];
    }>(
      connection,
      `/auth-files/codex/state?name=${encodeURIComponent(name)}&diagnostic=true${model ? `&model=${encodeURIComponent(model)}` : ''}`,
      { signal }
    );
  },

  previewCodexResponseGuard(
    input: {
      name: string;
      model: string;
      returned_model: string;
      state_present: boolean;
      state_length: number;
      config: import('@/utils/codexResponseGuard').CodexResponseGuard;
    },
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal
  ) {
    return apiClient.postAtConnection<import('@/utils/codexResponseGuard').GuardPreview>(
      connection,
      '/auth-files/codex/response-guard/preview',
      input,
      { signal }
    );
  },
  getCodexResponseGuardOptions(connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
    return apiClient.getAtConnection<CodexStateOptions>(
      connection,
      '/auth-files/codex/response-guard/options',
      { signal }
    );
  },
  previewCodexState(
    name: string,
    model: string,
    config: Record<string, unknown>,
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal
  ) {
    return apiClient.postAtConnection<CodexStatePreview>(
      connection,
      '/auth-files/codex/state/preview',
      { name, model, config },
      { signal }
    );
  },
  getCodexStateOptions(connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
    return apiClient.getAtConnection<CodexStateOptions>(
      connection,
      '/auth-files/codex/state/options',
      { signal }
    );
  },

  checkCodexStateProxy(
    proxyUrl: string,
    connection: ApiClientConnectionSnapshot,
    signal: AbortSignal
  ) {
    return apiClient.postAtConnection<CodexStateProxyResult>(
      { ...connection, timeout: 0 },
      '/auth-files/codex/state/proxy/check',
      { 'proxy-url': proxyUrl },
      { signal, timeout: 0 }
    );
  },

  checkProxy(name: string, connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
    return apiClient.postAtConnection<{
      proxy_route: import('@/types/authFile').AuthFileProxyRoute;
    }>({ ...connection, timeout: 0 }, '/auth-files/proxy/check', { name }, { signal, timeout: 0 });
  },

  errorHistory(name: string, connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
    return apiClient.getAtConnection<import('@/types/authFile').AuthErrorHistorySummary>(
      connection,
      `/auth-files/errors?name=${encodeURIComponent(name)}`,
      { signal }
    );
  },

  responseModelRewrite(name: string, connection: ApiClientConnectionSnapshot, signal: AbortSignal) {
    return apiClient.getAtConnection<
      import('@/utils/responseModelRewrite').ResponseModelRewriteSummary
    >(connection, `/auth-files/response-model-rewrite?name=${encodeURIComponent(name)}`, {
      signal,
    });
  },

  // Fetch model definitions for a channel
  async getModelDefinitions(
    channel: string
  ): Promise<{ id: string; display_name?: string; type?: string; owned_by?: string }[]> {
    const normalizedChannel = String(channel ?? '')
      .trim()
      .toLowerCase();
    if (!normalizedChannel) return [];
    const data = await apiClient.get<Record<string, unknown>>(
      `/model-definitions/${encodeURIComponent(normalizedChannel)}`
    );
    const models = data.models ?? data['models'];
    return Array.isArray(models)
      ? (models as { id: string; display_name?: string; type?: string; owned_by?: string }[])
      : [];
  },
};
