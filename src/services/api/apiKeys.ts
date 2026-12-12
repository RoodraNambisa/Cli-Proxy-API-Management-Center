import i18n from 'i18next';
/**
 * Client API key management.
 */

import { apiClient } from './client';
import type { ClientApiKeyGroup } from '@/types/config';
import { normalizeApiKeyPriorities, normalizeClientApiKeyGroups } from '@/utils/apiKeyGroups';

export type ApiKeyGroup = ClientApiKeyGroup;

export type ApiKeyAccessSnapshot = {
  keys: string[];
  keyIds?: Record<string, string>;
  admissionSupported?: boolean;
  groups: ApiKeyGroup[];
  lastUsed?: Record<string, string>;
  availablePriorities?: number[];
  namesSupported?: boolean;
  credentialTargetingSupported?: boolean;
  credentialTargetOptionsSupported?: boolean;
  credentialResponseGuardSupported?: boolean;
};

const normalizeProviders = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const providers: string[] = [];
  value.forEach((entry) => {
    const provider = String(entry ?? '')
      .trim()
      .toLowerCase();
    if (!provider || seen.has(provider)) return;
    seen.add(provider);
    providers.push(provider);
  });
  return providers;
};

const pendingGroupUpdates = new Set<Promise<unknown>>();

function trackGroupUpdate<T>(request: Promise<T>): Promise<T> {
  pendingGroupUpdates.add(request);
  void request.then(
    () => { pendingGroupUpdates.delete(request); },
    () => { pendingGroupUpdates.delete(request); }
  );
  return request;
}

export const apiKeysApi = {
  // Global YAML saves must read after immediate access edits have settled.
  // Failed writes still reject to their caller and leave the server value intact.
  async waitForGroupUpdates(): Promise<void> {
    while (pendingGroupUpdates.size > 0) {
      await Promise.allSettled(pendingGroupUpdates);
    }
  },

  async listDetails(signal?: AbortSignal): Promise<Pick<ApiKeyAccessSnapshot, 'keys' | 'lastUsed' | 'keyIds' | 'admissionSupported'>> {
    const data = signal
      ? await apiClient.get<Record<string, unknown>>('/api-keys', { signal })
      : await apiClient.get<Record<string, unknown>>('/api-keys');
    const keys = data['api-keys'] ?? data.apiKeys;
    const result: Pick<ApiKeyAccessSnapshot, 'keys' | 'lastUsed' | 'keyIds' | 'admissionSupported'> = {
      keys: Array.isArray(keys) ? keys.map((key) => String(key)) : [],
    };
    if ('admission-supported' in data) result.admissionSupported = data['admission-supported'] === true;
    if (result.admissionSupported) result.keyIds = data['key-ids'] as Record<string, string>;
    const usage = data['last-used'];
    if (usage && typeof usage === 'object' && !Array.isArray(usage)) {
      result.lastUsed = Object.fromEntries(
        Object.entries(usage).filter(([, value]) => typeof value === 'string' && Number.isFinite(Date.parse(value)))
      );
    }
    return result;
  },

  async list(signal?: AbortSignal): Promise<string[]> {
    return (await apiKeysApi.listDetails(signal)).keys;
  },

  async listGroups(): Promise<ApiKeyGroup[]> {
    return (await apiKeysApi.listGroupDetails()).groups;
  },

  async listGroupDetails(): Promise<Pick<ApiKeyAccessSnapshot, 'groups' | 'availablePriorities' | 'namesSupported' | 'credentialTargetingSupported' | 'credentialTargetOptionsSupported' | 'credentialResponseGuardSupported'>> {
    const data = await apiClient.get<Record<string, unknown>>('/api-key-groups');
    const result: Pick<ApiKeyAccessSnapshot, 'groups' | 'availablePriorities' | 'namesSupported' | 'credentialTargetingSupported' | 'credentialTargetOptionsSupported' | 'credentialResponseGuardSupported'> = {
      groups: normalizeClientApiKeyGroups(data['api-key-groups'] ?? data.apiKeyGroups),
    };
    if ('available-priorities' in data) {
      result.availablePriorities = normalizeApiKeyPriorities(data['available-priorities']);
    }
    if ('credential-response-guard-supported' in data) result.credentialResponseGuardSupported = data['credential-response-guard-supported'] === true;
    if ('credential-target-options-supported' in data) result.credentialTargetOptionsSupported = data['credential-target-options-supported'] === true;
    if ('credential-targeting-supported' in data) result.credentialTargetingSupported = data['credential-targeting-supported'] === true;
    if ('names-supported' in data) result.namesSupported = data['names-supported'] === true;
    return result;
  },

  async getAccessSnapshot(): Promise<ApiKeyAccessSnapshot> {
    const [details, groups] = await Promise.all([apiKeysApi.listDetails(), apiKeysApi.listGroupDetails()]);
    return { ...details, ...groups };
  },

  updateAdmission: (apiKey: string, limits: { concurrencyLimit: number; rpmLimit: number; queue: import('@/features/traffic/types').QueueSettings }) => trackGroupUpdate(apiClient.patch('/api-key-groups', { 'api-key': apiKey, 'concurrency-limit': limits.concurrencyLimit, 'rpm-limit': limits.rpmLimit, queue: limits.queue })),

  updateGroup: (apiKey: string, providers: string[]) =>
    trackGroupUpdate(apiClient.patch('/api-key-groups', {
      'api-key': apiKey,
      providers: normalizeProviders(providers),
    })),

  updatePriorities: (apiKey: string, field: 'allowedPriorities' | 'excludedPriorities', values: number[]) =>
    trackGroupUpdate(apiClient.patch('/api-key-groups', {
      'api-key': apiKey,
      [field === 'allowedPriorities' ? 'allowed-priorities' : 'excluded-priorities']: normalizeApiKeyPriorities(values),
    })),

  updateCredentialTargeting: (apiKey: string, enabled: boolean) =>
    trackGroupUpdate(apiClient.patch('/api-key-groups', {
      'api-key': apiKey,
      'allow-credential-targeting': enabled,
    })),

  updateCredentialTargetOption: async (apiKey: string, field: 'credentialTargetRespectStatePolicy' | 'credentialTargetRespectRequestLimit' | 'credentialTargetResponseModelRewrite' | 'credentialTargetResponseGuard', enabled: boolean) => {
    const body = {
      'api-key': apiKey,
      [field === 'credentialTargetRespectStatePolicy' ? 'credential-target-respect-state-policy' : field === 'credentialTargetRespectRequestLimit' ? 'credential-target-respect-request-limit' : field === 'credentialTargetResponseGuard' ? 'credential-target-response-guard' : 'credential-target-response-model-rewrite']: enabled,
    };
    if (field === 'credentialTargetResponseGuard') {
      return trackGroupUpdate((async () => {
        const connection = apiClient.captureConnection();
        let supported = false;
        try {
          const options = await apiClient.getAtConnection<{features?:{response_guard?:boolean}}>(connection, '/auth-files/codex/response-guard/options');
          supported = options.features?.response_guard === true;
        } catch (error) {
          const status = (error as {status?:number})?.status;
          if (status !== 404 && status !== 405) throw error;
        }
        if (!supported) throw new Error(i18n.t('response_guard.upgrade') || 'Update the backend to use response validation.');
        return apiClient.patchAtConnection(connection, '/api-key-groups', body);
      })());
    }
    return trackGroupUpdate(apiClient.patch('/api-key-groups', body));
  },

  deleteGroup: (apiKey: string) =>
    trackGroupUpdate(apiClient.delete(`/api-key-groups?api-key=${encodeURIComponent(apiKey)}`)),

  replace: (keys: string[]) => apiClient.put('/api-keys', keys),

  update: (index: number, value: string) => apiClient.patch('/api-keys', { index, value }),

  delete: (index: number) => apiClient.delete(`/api-keys?index=${index}`)
};
