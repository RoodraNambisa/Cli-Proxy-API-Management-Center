import { readTierFields } from '@/utils/serviceTierPolicy';
import { CODEX_IMAGE_FIELD, normalizeCodexImageMode } from '@/utils/codexImageGeneration';
import { normalizeCredentialWeight } from '@/utils/credentialWeight';
import { normalizeCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { normalizeRequestScopedErrors } from '@/utils/requestScopedErrors';
import type {
  ApiKeyEntry,
  CloakConfig,
  GeminiKeyConfig,
  OpenAIProviderConfig,
  ProviderKeyConfig,
} from '@/types';
import type { Config } from '@/types/config';
import { buildHeaderObject } from '@/utils/headers';
import { normalizeModelAliases, normalizeExcludedModels } from './transformModels';
import * as scalars from './transformScalars';

const { isRecord, normalizeBoolean, preferredField } = scalars;

const managementKeys = [
  'credential-id',
  'credential-runtime-id',
  'credential-index',
  'fill-order-scope',
  'channel-name',
  'models-mode',
  'models-endpoint',
  'connection-pool',
  'disabled',
];

function providerManagement(record: Record<string, unknown> | null) {
  if (!record) return {};
  const management: Record<string, unknown> = {};
  for (const key of managementKeys) {
    if (key in record) management[key] = record[key];
  }
  return {
    disabled: typeof record.disabled === 'boolean' ? record.disabled : undefined,
    ...('service-tier-policy' in record || 'service-tier-models' in record
      ? { serviceTiers: readTierFields(record) }
      : {}),
    credentialId: typeof record['credential-id'] === 'string' ? record['credential-id'] : undefined,
    revision: typeof record.revision === 'string' ? record.revision : undefined,
    channelName: typeof record['channel-name'] === 'string' ? record['channel-name'] : undefined,
    management,
  };
}

export const normalizeHeaders = (headers: unknown) => {
  if (!headers || typeof headers !== 'object') return undefined;
  const normalized = buildHeaderObject(
    Array.isArray(headers)
      ? (headers as Array<{ key: string; value: string }>)
      : (headers as Record<string, string | undefined | null>)
  );
  return Object.keys(normalized).length ? normalized : undefined;
};

const trimmedString = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : undefined;
};

const normalizeRequestRetryOverride = (record: Record<string, unknown> | null) =>
  normalizeCredentialRequestRetry(preferredField(record, 'request-retry', 'requestRetry'));

const normalizeErrorRulesOverride = (record: Record<string, unknown> | null) =>
  normalizeRequestScopedErrors(
    preferredField(record, 'request-scoped-errors', 'requestScopedErrors')
  );

function applyKeyOverrides(
  record: Record<string, unknown> | null,
  config: GeminiKeyConfig | ProviderKeyConfig
) {
  config.requestRetry = normalizeRequestRetryOverride(record);
  config.requestScopedErrors = normalizeErrorRulesOverride(record);
  const priority = record?.priority;
  if (priority !== undefined && priority !== null && String(priority).trim() !== '') {
    const parsed = Number(priority);
    if (Number.isFinite(parsed)) {
      config.priority = parsed;
    }
  }
  const prefix = trimmedString(record?.prefix);
  if (prefix) config.prefix = prefix;
}

function readAuthIndex(record: Record<string, unknown> | null) {
  return trimmedString(record?.['auth-index'] ?? record?.authIndex ?? record?.auth_index);
}

// Pass exactly one argument. Some normalizers have a second policy parameter,
// which must never receive the array index.
function normalizeEntries<T>(items: unknown[], normalize: (item: unknown) => T | null): T[] {
  const entries: T[] = [];
  items.forEach((item) => {
    const entry = normalize(item);
    if (entry !== null) entries.push(entry);
  });
  return entries;
}

export const normalizeApiKeyEntry = (entry: unknown): ApiKeyEntry | null => {
  if (entry === undefined || entry === null) return null;
  const record = isRecord(entry) ? entry : null;
  const apiKey =
    record?.['api-key'] ??
    record?.apiKey ??
    record?.key ??
    (typeof entry === 'string' ? entry : '');
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return null;

  const proxyUrl = record ? (record['proxy-url'] ?? record.proxyUrl) : undefined;
  const headers = record ? normalizeHeaders(record.headers) : undefined;
  const authIndex = readAuthIndex(record);

  const result: ApiKeyEntry = {
    ...providerManagement(record),
    apiKey: trimmed,
    weight: normalizeCredentialWeight(record?.weight),
    proxyUrl: proxyUrl ? String(proxyUrl) : undefined,
    headers,
  };
  if (record && result.management) {
    if ('priority' in record) result.management.priority = record.priority;
    if ('models' in record) result.management.models = record.models;
  }
  if (authIndex) result.authIndex = authIndex;
  return result;
};

export const normalizeProviderKeyConfig = (
  item: unknown,
  modelOptions: { preserveMatchingAliases?: boolean } = {}
): ProviderKeyConfig | null => {
  if (item === undefined || item === null) return null;
  const record = isRecord(item) ? item : null;
  const apiKey = record?.['api-key'] ?? record?.apiKey ?? (typeof item === 'string' ? item : '');
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return null;

  const config: ProviderKeyConfig = {
    ...providerManagement(record),
    apiKey: trimmed,
    weight: normalizeCredentialWeight(record?.weight),
  };
  const region = record?.['proxy-region'];
  config.proxyRegion = isRecord(region) ? region : undefined;
  applyKeyOverrides(record, config);
  const baseUrl = record ? (record['base-url'] ?? record.baseUrl) : undefined;
  const proxyUrl = record ? (record['proxy-url'] ?? record.proxyUrl) : undefined;
  if (baseUrl) config.baseUrl = String(baseUrl);
  const websockets = normalizeBoolean(record?.websockets);
  if (websockets !== undefined) config.websockets = websockets;
  if (proxyUrl) config.proxyUrl = String(proxyUrl);
  const headers = normalizeHeaders(record?.headers);
  if (headers) config.headers = headers;
  const models = normalizeModelAliases(record?.models, modelOptions);
  if (models.length) config.models = models;
  const excludedModels = normalizeExcludedModels(
    record?.['excluded-models'] ?? record?.excludedModels ?? record?.['excluded_models']
  );
  if (excludedModels.length) config.excludedModels = excludedModels;
  const authIndex = readAuthIndex(record);
  if (authIndex) config.authIndex = authIndex;

  const cloakRaw = record?.cloak;
  if (isRecord(cloakRaw)) {
    const cloak: CloakConfig = {};
    const mode = cloakRaw.mode;
    if (typeof mode === 'string' && mode.trim()) {
      cloak.mode = mode.trim();
    }
    const strictMode = normalizeBoolean(
      cloakRaw['strict-mode'] ?? cloakRaw.strictMode ?? cloakRaw.strict_mode
    );
    if (strictMode !== undefined) {
      cloak.strictMode = strictMode;
    }
    const sensitiveWords = normalizeExcludedModels(
      cloakRaw['sensitive-words'] ?? cloakRaw.sensitiveWords ?? cloakRaw.sensitive_words
    );
    if (sensitiveWords.length) {
      cloak.sensitiveWords = sensitiveWords;
    }
    if (Object.keys(cloak).length) {
      config.cloak = cloak;
    }
  }

  return config;
};

export const normalizeGeminiKeyConfig = (item: unknown): GeminiKeyConfig | null => {
  if (item === undefined || item === null) return null;
  const record = isRecord(item) ? item : null;
  const apiKey = record?.['api-key'] ?? record?.apiKey ?? (typeof item === 'string' ? item : '');
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return null;

  const config: GeminiKeyConfig = {
    ...providerManagement(record),
    apiKey: trimmed,
    weight: normalizeCredentialWeight(record?.weight),
  };
  applyKeyOverrides(record, config);
  const baseUrl = record ? (record['base-url'] ?? record.baseUrl ?? record['base_url']) : undefined;
  if (baseUrl) config.baseUrl = String(baseUrl);
  const proxyUrl = record
    ? (record['proxy-url'] ?? record.proxyUrl ?? record['proxy_url'])
    : undefined;
  if (proxyUrl) config.proxyUrl = String(proxyUrl);
  const models = normalizeModelAliases(record?.models);
  if (models.length) config.models = models;
  const headers = normalizeHeaders(record?.headers);
  if (headers) config.headers = headers;
  const excludedModels = normalizeExcludedModels(
    record?.['excluded-models'] ?? record?.excludedModels
  );
  if (excludedModels.length) config.excludedModels = excludedModels;
  const authIndex = readAuthIndex(record);
  if (authIndex) config.authIndex = authIndex;
  return config;
};

export const normalizeCodexAlphaSearch = (value: unknown): boolean | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw new Error('alpha-search must be a boolean');
  return value;
};

export const normalizeCodexKeyConfig = (item: unknown, codex = true): ProviderKeyConfig | null => {
  const config = normalizeProviderKeyConfig(item);
  if (!config) return null;
  if (!isRecord(item)) return config;
  const alphaSearch = normalizeCodexAlphaSearch(
    preferredField(item, 'alpha-search', 'alphaSearch')
  );
  if (alphaSearch !== undefined) config.alphaSearch = alphaSearch;
  if (codex) {
    const mode = normalizeCodexImageMode(item[CODEX_IMAGE_FIELD] ?? item.disableImageGeneration);
    if (mode !== null) config.disableImageGeneration = mode;
  }
  return config;
};

export const normalizeOpenAIProvider = (provider: unknown): OpenAIProviderConfig | null => {
  if (!isRecord(provider)) return null;
  const name = provider.name || provider.id;
  const baseUrl = provider['base-url'] ?? provider.baseUrl;
  if (!name || !baseUrl) return null;

  let apiKeyEntries: ApiKeyEntry[];
  if (Array.isArray(provider['api-key-entries'])) {
    apiKeyEntries = normalizeEntries(provider['api-key-entries'], normalizeApiKeyEntry);
  } else if (Array.isArray(provider['api-keys'])) {
    apiKeyEntries = normalizeEntries(provider['api-keys'], (key) =>
      normalizeApiKeyEntry({ 'api-key': key })
    );
  } else {
    apiKeyEntries = [];
  }

  const headers = normalizeHeaders(provider.headers);
  const models = normalizeModelAliases(provider.models, {
    supportsCompatibility: false,
    supportsInputModalities: true,
  });
  const priority = provider.priority;
  const testModel = provider['test-model'] ?? provider.testModel;

  const result: OpenAIProviderConfig = {
    ...providerManagement(provider),
    name: String(name),
    requestRetry: normalizeRequestRetryOverride(provider),
    requestScopedErrors: normalizeErrorRulesOverride(provider),
    baseUrl: String(baseUrl),
    apiKeyEntries,
  };

  const prefix = trimmedString(provider.prefix);
  if (prefix) result.prefix = prefix;
  if (headers) result.headers = headers;
  if (models.length) result.models = models;
  if (priority !== undefined) result.priority = Number(priority);
  if (testModel) result.testModel = String(testModel);
  const authIndex = readAuthIndex(provider);
  if (authIndex) result.authIndex = authIndex;
  return result;
};

type ProviderLists = Pick<
  Config,
  | 'geminiApiKeys'
  | 'interactionsApiKeys'
  | 'codexApiKeys'
  | 'xaiApiKeys'
  | 'claudeApiKeys'
  | 'vertexApiKeys'
  | 'openaiCompatibility'
>;

export function applyProviderKeys(raw: Record<string, unknown>, config: ProviderLists) {
  const gemini = raw['gemini-api-key'] ?? raw.geminiApiKey ?? raw.geminiApiKeys;
  if (Array.isArray(gemini))
    config.geminiApiKeys = normalizeEntries(gemini, normalizeGeminiKeyConfig);
  const interactions =
    raw['interactions-api-key'] ?? raw.interactionsApiKey ?? raw.interactionsApiKeys;
  if (Array.isArray(interactions))
    config.interactionsApiKeys = normalizeEntries(interactions, normalizeGeminiKeyConfig);

  const codex = raw['codex-api-key'] ?? raw.codexApiKey ?? raw.codexApiKeys;
  if (Array.isArray(codex)) config.codexApiKeys = normalizeEntries(codex, normalizeCodexKeyConfig);
  const xai = raw['xai-api-key'] ?? raw.xaiApiKey ?? raw.xaiApiKeys;
  if (Array.isArray(xai))
    config.xaiApiKeys = normalizeEntries(xai, (item) => normalizeCodexKeyConfig(item, false));

  const claude = raw['claude-api-key'] ?? raw.claudeApiKey ?? raw.claudeApiKeys;
  if (Array.isArray(claude))
    config.claudeApiKeys = normalizeEntries(claude, normalizeProviderKeyConfig);
  const vertex = raw['vertex-api-key'] ?? raw.vertexApiKey ?? raw.vertexApiKeys;
  if (Array.isArray(vertex))
    config.vertexApiKeys = normalizeEntries(vertex, (item) =>
      normalizeProviderKeyConfig(item, { preserveMatchingAliases: true })
    );

  const openai = raw['openai-compatibility'] ?? raw.openaiCompatibility ?? raw.openAICompatibility;
  if (Array.isArray(openai))
    config.openaiCompatibility = normalizeEntries(openai, normalizeOpenAIProvider);
}
