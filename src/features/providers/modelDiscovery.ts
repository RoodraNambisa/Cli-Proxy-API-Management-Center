import { modelsApi } from '@/services/api';
import type { ModelDiscoveryOptions } from '@/services/api/models';
import { buildHeaderObject, hasHeader } from '@/utils/headers';

export type DiscoveryProvider = 'openai' | 'claude' | 'codex' | 'gemini';
export type DiscoveryInput = {
  apiKey?: string;
  baseUrl?: string;
  headers?: Parameters<typeof buildHeaderObject>[0];
};
const endpoints = {
  openai: (base: string) => modelsApi.buildModelsEndpoint(base),
  claude: (base: string) => modelsApi.buildClaudeModelsEndpoint(base),
  codex: (base: string) => modelsApi.buildV1ModelsEndpoint(base),
  gemini: (base: string) => modelsApi.buildGeminiModelsEndpoint(base),
};

export function discoverySource(provider: DiscoveryProvider, input: DiscoveryInput) {
  const baseUrl = input.baseUrl?.trim() ?? '';
  const headers = buildHeaderObject(input.headers);
  const apiKey = input.apiKey?.trim() || undefined;
  const endpoint = endpoints[provider](baseUrl);
  const auto = Boolean(
    endpoint &&
    (provider === 'openai' ||
      apiKey ||
      hasHeader(headers, 'authorization') ||
      (provider === 'claude' && hasHeader(headers, 'x-api-key')) ||
      (provider === 'gemini' && hasHeader(headers, 'x-goog-api-key')))
  );
  return { provider, baseUrl, apiKey, headers, endpoint, auto };
}
export type ModelSource = ReturnType<typeof discoverySource>;

// Compare the actual entries without serializing credentials into a global lookup key.
export function sameDiscoverySource(a: ModelSource | null, b: ModelSource | null) {
  if (!a || !b) return a === b;
  return (
    a.provider === b.provider &&
    a.endpoint === b.endpoint &&
    a.apiKey === b.apiKey &&
    Object.keys(a.headers).length === Object.keys(b.headers).length &&
    Object.entries(a.headers).every(([key, value]) => b.headers[key] === value)
  );
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : '';

export function discoveryError({ provider, headers, apiKey }: ModelSource, err: unknown) {
  let message = messageOf(err);
  // Upstream providers sometimes echo an invalid key in their error text.
  const authValues = Object.entries(headers)
    .filter(([key]) => /authorization|key|cookie|token|secret|credential/i.test(key))
    .map(([, value]) => value);
  for (const value of [apiKey, ...authValues]) {
    if (!value) continue;
    const secret = value.replace(/^Bearer\s+/i, '');
    if (secret) message = message.split(secret).join('[redacted]');
  }
  if (!message) return '—';
  if (provider !== 'claude' && provider !== 'gemini') return message;
  const claude = provider === 'claude';
  if (!message.includes('401') && !message.toLowerCase().includes(claude ? 'x-api-key' : 'api key'))
    return message;
  const field = claude ? 'customXApiKey' : 'customXGoogApiKey';
  const present = hasHeader(headers, claude ? 'x-api-key' : 'x-goog-api-key');
  return `${message} [diag: apiKeyField=${apiKey ? 'yes' : 'no'}, ${field}=${present ? 'yes' : 'no'}, customAuthorization=${hasHeader(headers, 'authorization') ? 'yes' : 'no'}]`;
}

export async function discoverModels(source: ModelSource, scope: ModelDiscoveryOptions) {
  const { provider, headers, apiKey, baseUrl } = source;
  const key = hasHeader(headers, 'authorization') ? undefined : apiKey;
  switch (provider) {
    case 'claude':
      return modelsApi.fetchClaudeModelsViaApiCall(baseUrl, apiKey, headers, scope);
    case 'gemini':
      return modelsApi.fetchGeminiModelsViaApiCall(baseUrl, apiKey, headers, scope);
    case 'codex':
      return modelsApi.fetchV1ModelsViaApiCall(baseUrl, key, headers, scope);
    case 'openai':
      try {
        return await modelsApi.fetchModelsViaApiCall(baseUrl, key, headers, scope);
      } catch (err) {
        // Do not repeat an identical anonymous request or reconnect on cancellation.
        if (scope.signal.aborted || (!key && !Object.keys(headers).length)) throw err;
        try {
          return await modelsApi.fetchModelsViaApiCall(baseUrl, undefined, {}, scope);
        } catch (fallback) {
          throw messageOf(fallback) ? fallback : err;
        }
      }
  }
}
