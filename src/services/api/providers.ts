import { CODEX_IMAGE_FIELD, normalizeCodexImageMode } from '@/utils/codexImageGeneration';
import { serializeCredentialWeight } from '@/utils/credentialWeight';
import { normalizeModelDisplayName } from '@/utils/modelDisplayName';
import { serializeModelContextLength } from '@/utils/modelContextLength';
import { normalizeModelInputModalities } from '@/utils/modelInputModalities';
import { serializeModelThinking } from '@/utils/modelThinking';
import { normalizeModelCompatibility } from '@/utils/modelCompatibility';
import { serializeCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { serializeRequestScopedErrors } from '@/utils/requestScopedErrors';
import type { RequestScopedErrorRule } from '@/types/requestScopedErrors';
/**
 * AI provider management APIs.
 */

import { apiClient, type ApiClientConnectionSnapshot } from './client';
import {
  normalizeCodexAlphaSearch,
  normalizeCodexKeyConfig,
  normalizeGeminiKeyConfig,
  normalizeOpenAIProvider,
  normalizeProviderKeyConfig,
} from './transformers';
import type {
  GeminiKeyConfig,
  OpenAIProviderConfig,
  ProviderKeyConfig,
  ApiKeyEntry,
  ModelAlias,
  ProviderManagement,
} from '@/types';

const serializeHeaders = (headers?: Record<string, string>) =>
  headers && Object.keys(headers).length ? headers : undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const extractArrayPayload = (data: unknown, key: string): unknown[] => {
  if (Array.isArray(data)) return data;
  if (!isRecord(data)) return [];
  const candidate = data[key] ?? data.items ?? data.data ?? data;
  return Array.isArray(candidate) ? candidate : [];
};

const buildProviderDeleteQuery = (apiKey: string, baseUrl?: string) => {
  const params = new URLSearchParams();
  params.set('api-key', apiKey.trim());
  params.set('base-url', (baseUrl ?? '').trim());
  return `?${params.toString()}`;
};

const serializeModelAliases = (
  models?: ModelAlias[],
  options: { supportsCompatibility?: boolean; supportsInputModalities?: boolean } = {}
) =>
  Array.isArray(models)
    ? models
        .map((model) => {
          if (!model?.name) return null;
          const payload: Record<string, unknown> = { ...model, name: model.name };
          for (const key of [
            'alias',
            'displayName',
            'display-name',
            'maxContextLength',
            'max-context-length',
            'testModel',
            'test-model',
          ]) {
            delete payload[key];
          }
          const displayName = normalizeModelDisplayName(model.displayName);
          if (displayName !== undefined) payload['display-name'] = displayName;
          const maxContextLength = serializeModelContextLength(model.maxContextLength);
          if (maxContextLength !== undefined) payload['max-context-length'] = maxContextLength;
          if (options.supportsInputModalities) {
            const modalities = normalizeModelInputModalities(
              Object.prototype.hasOwnProperty.call(model, 'inputModalities')
                ? model.inputModalities
                : model['input-modalities']
            );
            delete payload.inputModalities;
            delete payload['input-modalities'];
            if (modalities !== undefined) payload['input-modalities'] = modalities;
          }
          const thinking = serializeModelThinking(model.thinking);
          delete payload.thinking;
          if (thinking !== undefined) payload.thinking = thinking;
          if (options.supportsCompatibility !== false) {
            const isCompat = normalizeModelCompatibility(
              Object.prototype.hasOwnProperty.call(model, 'isCompat')
                ? model.isCompat
                : model['is-compat']
            );
            delete payload.isCompat;
            delete payload['is-compat'];
            if (isCompat !== undefined) payload['is-compat'] = isCompat;
          }
          if (model.alias && model.alias !== model.name) {
            payload.alias = model.alias;
          }
          if (model.priority !== undefined) {
            payload.priority = model.priority;
          }
          if (model.testModel) {
            payload['test-model'] = model.testModel;
          }
          return payload;
        })
        .filter(Boolean)
    : undefined;

const managementFields = (value: ProviderManagement) => ({
  ...value.management,
  ...value.serviceTiers,
  ...(value.disabled !== undefined ? { disabled: value.disabled } : {}),
});

const serializeApiKeyEntry = (entry: ApiKeyEntry) => {
  const payload: Record<string, unknown> = {
    ...managementFields(entry),
    'api-key': entry.apiKey,
    weight: serializeCredentialWeight(entry.weight),
  };
  if (entry.proxyUrl) payload['proxy-url'] = entry.proxyUrl;
  const headers = serializeHeaders(entry.headers);
  if (headers) payload.headers = headers;
  return payload;
};

const serializeRequestRetryOverride = (config: { requestRetry?: number }, patch: boolean) => {
  const value = serializeCredentialRequestRetry(config.requestRetry);
  return patch && Object.prototype.hasOwnProperty.call(config, 'requestRetry')
    ? (value ?? null)
    : value;
};

const serializeErrorRulesOverride = (
  config: { requestScopedErrors?: RequestScopedErrorRule[] },
  patch: boolean
) => {
  const value = serializeRequestScopedErrors(config.requestScopedErrors);
  return patch && Object.prototype.hasOwnProperty.call(config, 'requestScopedErrors')
    ? (value ?? null)
    : value;
};

const serializeProviderKey = (config: ProviderKeyConfig, patch = false) => {
  const payload: Record<string, unknown> = {
    ...managementFields(config),
    'api-key': config.apiKey,
    'request-retry': serializeRequestRetryOverride(config, patch),
    'request-scoped-errors': serializeErrorRulesOverride(config, patch),
    weight:
      patch && Object.prototype.hasOwnProperty.call(config, 'weight')
        ? (serializeCredentialWeight(config.weight) ?? null)
        : serializeCredentialWeight(config.weight),
  };
  if (config.priority !== undefined) payload.priority = config.priority;
  if (config.prefix?.trim()) payload.prefix = config.prefix.trim();
  if (config.baseUrl) payload['base-url'] = config.baseUrl;
  if (config.websockets !== undefined) payload.websockets = config.websockets;
  if (config.proxyUrl) payload['proxy-url'] = config.proxyUrl;
  const headers = serializeHeaders(config.headers);
  if (headers) payload.headers = headers;
  const models = serializeModelAliases(config.models);
  if (models && models.length) payload.models = models;
  if (config.excludedModels && config.excludedModels.length) {
    payload['excluded-models'] = config.excludedModels;
  }
  if (config.cloak) {
    const cloakPayload: Record<string, unknown> = {};
    const mode = config.cloak.mode?.trim();
    if (mode) cloakPayload.mode = mode;
    if (config.cloak.strictMode !== undefined)
      cloakPayload['strict-mode'] = config.cloak.strictMode;
    if (config.cloak.sensitiveWords && config.cloak.sensitiveWords.length) {
      cloakPayload['sensitive-words'] = config.cloak.sensitiveWords;
    }
    if (Object.keys(cloakPayload).length) {
      payload.cloak = cloakPayload;
    }
  }
  return payload;
};

const serializeCodexKey = (config: ProviderKeyConfig, patch = false) => {
  const payload = serializeProviderKey(config, patch);
  if (config.proxyRegion !== undefined) payload['proxy-region'] = config.proxyRegion;
  const alphaSearch = normalizeCodexAlphaSearch(config.alphaSearch);
  if (alphaSearch !== undefined) payload['alpha-search'] = alphaSearch;
  if (config.disableImageGeneration !== undefined) {
    const mode = normalizeCodexImageMode(config.disableImageGeneration);
    if (patch || mode !== null) payload[CODEX_IMAGE_FIELD] = mode;
  }
  return payload;
};

const serializeVertexModelAliases = (models?: ModelAlias[]) =>
  Array.isArray(models)
    ? models
        .map((model) => {
          const name = typeof model?.name === 'string' ? model.name.trim() : '';
          const alias = typeof model?.alias === 'string' ? model.alias.trim() : '';
          if (!name || !alias) return null;
          const payload = serializeModelAliases([{ ...model, name, alias }])?.[0];
          return { ...payload, name, alias };
        })
        .filter(Boolean)
    : undefined;

const serializeVertexKey = (config: ProviderKeyConfig, patch = false) => {
  const payload: Record<string, unknown> = {
    ...managementFields(config),
    'api-key': config.apiKey,
    'request-retry': serializeRequestRetryOverride(config, patch),
    'request-scoped-errors': serializeErrorRulesOverride(config, patch),
    weight:
      patch && Object.prototype.hasOwnProperty.call(config, 'weight')
        ? (serializeCredentialWeight(config.weight) ?? null)
        : serializeCredentialWeight(config.weight),
  };
  if (config.priority !== undefined) payload.priority = config.priority;
  if (config.prefix?.trim()) payload.prefix = config.prefix.trim();
  if (config.baseUrl) payload['base-url'] = config.baseUrl;
  if (config.proxyUrl) payload['proxy-url'] = config.proxyUrl;
  const headers = serializeHeaders(config.headers);
  if (headers) payload.headers = headers;
  const models = serializeVertexModelAliases(config.models);
  if (models && models.length) payload.models = models;
  if (config.excludedModels && config.excludedModels.length) {
    payload['excluded-models'] = config.excludedModels;
  }
  return payload;
};

const serializeGeminiKey = (config: GeminiKeyConfig, patch = false) => {
  const payload: Record<string, unknown> = {
    ...managementFields(config),
    'api-key': config.apiKey,
    'request-retry': serializeRequestRetryOverride(config, patch),
    'request-scoped-errors': serializeErrorRulesOverride(config, patch),
    weight:
      patch && Object.prototype.hasOwnProperty.call(config, 'weight')
        ? (serializeCredentialWeight(config.weight) ?? null)
        : serializeCredentialWeight(config.weight),
  };
  if (config.priority !== undefined) payload.priority = config.priority;
  if (config.prefix?.trim()) payload.prefix = config.prefix.trim();
  if (config.baseUrl) payload['base-url'] = config.baseUrl;
  if (config.proxyUrl) payload['proxy-url'] = config.proxyUrl;
  const headers = serializeHeaders(config.headers);
  if (headers) payload.headers = headers;
  const models = serializeModelAliases(config.models);
  if (models && models.length) payload.models = models;
  if (config.excludedModels && config.excludedModels.length) {
    payload['excluded-models'] = config.excludedModels;
  }
  return payload;
};

const serializeOpenAIProvider = (provider: OpenAIProviderConfig, patch = false) => {
  const payload: Record<string, unknown> = {
    ...managementFields(provider),
    name: provider.name,
    'request-retry': serializeRequestRetryOverride(provider, patch),
    'request-scoped-errors': serializeErrorRulesOverride(provider, patch),
    'base-url': provider.baseUrl,
    'api-key-entries': Array.isArray(provider.apiKeyEntries)
      ? provider.apiKeyEntries.map((entry) => serializeApiKeyEntry(entry))
      : [],
  };
  if (provider.prefix?.trim()) payload.prefix = provider.prefix.trim();
  const headers = serializeHeaders(provider.headers);
  if (headers) payload.headers = headers;
  const models = serializeModelAliases(provider.models, {
    supportsCompatibility: false,
    supportsInputModalities: true,
  });
  if (models && models.length) payload.models = models;
  if (provider.priority !== undefined) payload.priority = provider.priority;
  if (provider.testModel) payload['test-model'] = provider.testModel;
  return payload;
};

const updateManagedProvider = (
  config: ProviderKeyConfig | GeminiKeyConfig,
  payload: Record<string, unknown>,
  fallback: () => Promise<unknown>
) => {
  if (!config.credentialId || !config.revision) return fallback();
  const values = { ...payload };
  for (const key of [
    'credential-id',
    'credential-runtime-id',
    'credential-index',
    'fill-order-scope',
  ])
    delete values[key];
  if (config.models) {
    values.models = serializeModelAliases(config.models) ?? [];
    if (!config.models.length) values['models-mode'] = 'default';
  }
  if (Object.prototype.hasOwnProperty.call(config, 'headers'))
    values.headers = config.headers ?? {};
  if ('cloak' in config) values.cloak = config.cloak ?? null;
  if (config.excludedModels) values['excluded-models'] = config.excludedModels;
  if (Object.prototype.hasOwnProperty.call(config, 'prefix')) values.prefix = config.prefix ?? '';
  if (Object.prototype.hasOwnProperty.call(config, 'proxyUrl'))
    values['proxy-url'] = config.proxyUrl ?? '';
  if (Object.prototype.hasOwnProperty.call(config, 'priority'))
    values.priority = config.priority ?? 0;
  return apiClient.patch(`/provider-credentials/${encodeURIComponent(config.credentialId)}`, {
    revision: config.revision,
    values,
  });
};

const readList = (path: string, signal?: AbortSignal, connection?: ApiClientConnectionSnapshot) => {
  if (connection) return apiClient.getAtConnection(connection, path, { signal });
  return signal ? apiClient.get(path, { signal }) : apiClient.get(path);
};

type ProviderWrite = { connection: ApiClientConnectionSnapshot; signal: AbortSignal };

const replaceList = (path: string, payload: unknown[], request?: ProviderWrite) =>
  request
    ? apiClient.putAtConnection(request.connection, path, payload, { signal: request.signal })
    : apiClient.put(path, payload);

const removeEntry = (path: string, request?: ProviderWrite) =>
  request
    ? apiClient.deleteAtConnection(request.connection, path, { signal: request.signal })
    : apiClient.delete(path);

export const providersApi = {
  async getGeminiKeys(
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<GeminiKeyConfig[]> {
    const data = await readList('/gemini-api-key', signal, connection);
    const list = extractArrayPayload(data, 'gemini-api-key');
    return list.map((item) => normalizeGeminiKeyConfig(item)).filter(Boolean) as GeminiKeyConfig[];
  },

  saveGeminiKeys: (configs: GeminiKeyConfig[], request?: ProviderWrite) =>
    replaceList(
      '/gemini-api-key',
      configs.map((item) => serializeGeminiKey(item)),
      request
    ),

  updateGeminiKey: (index: number, value: GeminiKeyConfig) =>
    updateManagedProvider(value, serializeGeminiKey(value, true), () =>
      apiClient.patch('/gemini-api-key', { index, value: serializeGeminiKey(value, true) })
    ),

  deleteGeminiKey: (apiKey: string, baseUrl?: string, request?: ProviderWrite) =>
    removeEntry(`/gemini-api-key${buildProviderDeleteQuery(apiKey, baseUrl)}`, request),

  async getInteractionsKeys(
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<GeminiKeyConfig[]> {
    const data = await readList('/interactions-api-key', signal, connection);
    const list = extractArrayPayload(data, 'interactions-api-key');
    return list.map((item) => normalizeGeminiKeyConfig(item)).filter(Boolean) as GeminiKeyConfig[];
  },

  saveInteractionsKeys: (configs: GeminiKeyConfig[], request?: ProviderWrite) =>
    replaceList(
      '/interactions-api-key',
      configs.map((item) => serializeGeminiKey(item)),
      request
    ),

  updateInteractionsKey: (index: number, value: GeminiKeyConfig) =>
    updateManagedProvider(value, serializeGeminiKey(value, true), () =>
      apiClient.patch('/interactions-api-key', { index, value: serializeGeminiKey(value, true) })
    ),

  deleteInteractionsKey: (apiKey: string, baseUrl?: string, request?: ProviderWrite) =>
    removeEntry(`/interactions-api-key${buildProviderDeleteQuery(apiKey, baseUrl)}`, request),

  async getCodexConfigs(
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<ProviderKeyConfig[]> {
    const data = await readList('/codex-api-key', signal, connection);
    const list = extractArrayPayload(data, 'codex-api-key');
    return list.map((item) => normalizeCodexKeyConfig(item)).filter(Boolean) as ProviderKeyConfig[];
  },

  saveCodexConfigs: (configs: ProviderKeyConfig[], request?: ProviderWrite) =>
    replaceList(
      '/codex-api-key',
      configs.map((item) => serializeCodexKey(item)),
      request
    ),

  updateCodexConfig: (index: number, value: ProviderKeyConfig) =>
    updateManagedProvider(value, serializeCodexKey(value, true), () =>
      apiClient.patch('/codex-api-key', { index, value: serializeCodexKey(value, true) })
    ),

  deleteCodexConfig: (apiKey: string, baseUrl?: string, request?: ProviderWrite) =>
    removeEntry(`/codex-api-key${buildProviderDeleteQuery(apiKey, baseUrl)}`, request),

  async getXaiConfigs(
    signal?: AbortSignal,
    connection = apiClient.captureConnection()
  ): Promise<ProviderKeyConfig[]> {
    const data = await readList('/xai-api-key', signal, connection);
    const list = extractArrayPayload(data, 'xai-api-key');
    return list.map((item) => normalizeCodexKeyConfig(item, false)).filter(Boolean) as ProviderKeyConfig[];
  },

  saveXaiConfigs: (configs: ProviderKeyConfig[], request?: ProviderWrite) =>
    apiClient.putAtConnection(
      request?.connection ?? apiClient.captureConnection(),
      '/xai-api-key',
      configs.map((item) => serializeCodexKey({ ...item, alphaSearch: false, disableImageGeneration: undefined })),
      { signal: request?.signal }
    ),

  updateXaiConfig: (index: number, value: ProviderKeyConfig) =>
    updateManagedProvider(value, serializeCodexKey({ ...value, alphaSearch: false, disableImageGeneration: undefined }, true), () =>
      apiClient.patchAtConnection(apiClient.captureConnection(), '/xai-api-key', {
        index,
        value: serializeCodexKey({ ...value, alphaSearch: false, disableImageGeneration: undefined }, true),
      })
    ),

  deleteXaiConfig: (apiKey: string, baseUrl?: string) =>
    apiClient.deleteAtConnection(
      apiClient.captureConnection(),
      `/xai-api-key${buildProviderDeleteQuery(apiKey, baseUrl)}`
    ),

  async getClaudeConfigs(
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<ProviderKeyConfig[]> {
    const data = await readList('/claude-api-key', signal, connection);
    const list = extractArrayPayload(data, 'claude-api-key');
    return list
      .map((item) => normalizeProviderKeyConfig(item))
      .filter(Boolean) as ProviderKeyConfig[];
  },

  saveClaudeConfigs: (configs: ProviderKeyConfig[], request?: ProviderWrite) =>
    replaceList(
      '/claude-api-key',
      configs.map((item) => serializeProviderKey(item)),
      request
    ),

  updateClaudeConfig: (index: number, value: ProviderKeyConfig) =>
    updateManagedProvider(value, serializeProviderKey(value, true), () =>
      apiClient.patch('/claude-api-key', { index, value: serializeProviderKey(value, true) })
    ),

  deleteClaudeConfig: (apiKey: string, baseUrl?: string, request?: ProviderWrite) =>
    removeEntry(`/claude-api-key${buildProviderDeleteQuery(apiKey, baseUrl)}`, request),

  async getVertexConfigs(
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<ProviderKeyConfig[]> {
    const data = await readList('/vertex-api-key', signal, connection);
    const list = extractArrayPayload(data, 'vertex-api-key');
    return list
      .map((item) => normalizeProviderKeyConfig(item, { preserveMatchingAliases: true }))
      .filter(Boolean) as ProviderKeyConfig[];
  },

  saveVertexConfigs: (configs: ProviderKeyConfig[], request?: ProviderWrite) =>
    replaceList(
      '/vertex-api-key',
      configs.map((item) => serializeVertexKey(item)),
      request
    ),

  updateVertexConfig: (index: number, value: ProviderKeyConfig) =>
    updateManagedProvider(value, serializeVertexKey(value, true), () =>
      apiClient.patch('/vertex-api-key', { index, value: serializeVertexKey(value, true) })
    ),

  deleteVertexConfig: (apiKey: string, baseUrl?: string, request?: ProviderWrite) =>
    removeEntry(`/vertex-api-key${buildProviderDeleteQuery(apiKey, baseUrl)}`, request),

  async getOpenAIProviders(
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<OpenAIProviderConfig[]> {
    const data = await readList('/openai-compatibility', signal, connection);
    const list = extractArrayPayload(data, 'openai-compatibility');
    return list
      .map((item) => normalizeOpenAIProvider(item))
      .filter(Boolean) as OpenAIProviderConfig[];
  },

  saveOpenAIProviders: (providers: OpenAIProviderConfig[]) =>
    apiClient.put(
      '/openai-compatibility',
      providers.map((item) => serializeOpenAIProvider(item))
    ),

  updateOpenAIProvider: (index: number, value: OpenAIProviderConfig) => {
    const payload = serializeOpenAIProvider(value, true);
    if (!value.credentialId || !value.revision)
      return apiClient.patch('/openai-compatibility', { index, value: payload });
    for (const key of [
      'credential-id',
      'credential-runtime-id',
      'credential-index',
      'fill-order-scope',
    ])
      delete payload[key];
    payload.models =
      serializeModelAliases(value.models, {
        supportsCompatibility: false,
        supportsInputModalities: true,
      }) ?? [];
    payload.headers = value.headers ?? {};
    payload.prefix = value.prefix ?? '';
    return apiClient.patch(`/provider-credentials/${encodeURIComponent(value.credentialId)}`, {
      revision: value.revision,
      values: payload,
    });
  },

  deleteOpenAIProvider: (name: string, request?: ProviderWrite) =>
    removeEntry(`/openai-compatibility?name=${encodeURIComponent(name)}`, request),
};
