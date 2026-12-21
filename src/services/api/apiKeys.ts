import i18n from 'i18next';
/**
 * Client API key management.
 */

import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { runGroupWrite, waitForGroupWrites } from './groupWrites';
import { assertNotAborted } from './requestSignal';
import type { ConfigWriteVersion } from './configVersion';
import type { QueueSettings } from '@/domain/traffic/types';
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

type WriteScope = {
  connection: ApiClientConnectionSnapshot;
  signal: AbortSignal;
  version?: ConfigWriteVersion;
};

type Patch = (scope?: WriteScope) => Promise<unknown>;
export type RunKeyGroupUpdate = (patch: Patch) => Promise<unknown>;

const optionNames = {
  credentialTargetRespectStatePolicy: 'credential-target-respect-state-policy',
  credentialTargetRespectRequestLimit: 'credential-target-respect-request-limit',
  credentialTargetResponseGuard: 'credential-target-response-guard',
  credentialTargetResponseModelRewrite: 'credential-target-response-model-rewrite',
} as const;

async function requireResponseGuard(connection: ApiClientConnectionSnapshot) {
  let supported = false;
  try {
    const options = await apiClient.getAtConnection<{ features?: { response_guard?: boolean } }>(
      connection,
      '/auth-files/codex/response-guard/options'
    );
    supported = options.features?.response_guard === true;
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status !== 404 && status !== 405) throw error;
  }
  if (!supported)
    throw new Error(
      i18n.t('response_guard.upgrade') || 'Update the backend to use response validation.'
    );
}

// The configuration page supplies a scoped transaction. Standalone editors
// keep the same request bodies and the unversioned management API.
export function createGroupUpdates(run: RunKeyGroupUpdate = (patch) => patch()) {
  const save = (apiKey: string, fields: Record<string, unknown>, guard = false) => {
    const owner = apiClient.sessionSignal;
    return runGroupWrite(owner, () =>
      run(async (scope) => {
        assertNotAborted(owner);
        const body = { 'api-key': apiKey, ...fields };
        const path = '/api-key-groups';
        const connection = scope?.connection ?? (guard ? apiClient.captureConnection() : undefined);
        if (guard && connection) await requireResponseGuard(connection);
        if (scope?.version) return scope.version.write('PATCH', path, body);
        if (scope)
          return apiClient.patchAtConnection(scope.connection, path, body, {
            signal: scope.signal,
          });
        return connection
          ? apiClient.patchAtConnection(connection, path, body)
          : apiClient.patch(path, body);
      })
    );
  };

  return {
    updateAdmission: (
      apiKey: string,
      limits: { concurrencyLimit: number; rpmLimit: number; queue: QueueSettings }
    ) =>
      save(apiKey, {
        'concurrency-limit': limits.concurrencyLimit,
        'rpm-limit': limits.rpmLimit,
        queue: limits.queue,
      }),
    updateGroup: (apiKey: string, providers: string[]) =>
      save(apiKey, { providers: normalizeProviders(providers) }),
    updatePriorities: (
      apiKey: string,
      field: 'allowedPriorities' | 'excludedPriorities',
      values: number[]
    ) =>
      save(apiKey, {
        [field === 'allowedPriorities' ? 'allowed-priorities' : 'excluded-priorities']:
          normalizeApiKeyPriorities(values),
      }),
    updateCredentialTargeting: (apiKey: string, enabled: boolean) =>
      save(apiKey, { 'allow-credential-targeting': enabled }),
    updateCredentialTargetOption: (
      apiKey: string,
      field: keyof typeof optionNames,
      enabled: boolean
    ) => save(apiKey, { [optionNames[field]]: enabled }, field === 'credentialTargetResponseGuard'),
  };
}

export const apiKeysApi = {
  // Global YAML saves must read after immediate access edits have settled.
  // Failed writes still reject to their caller and leave the server value intact.
  waitForGroupUpdates(signal?: AbortSignal) {
    return waitForGroupWrites(apiClient.sessionSignal, signal);
  },

  async listDetails(
    signal?: AbortSignal
  ): Promise<Pick<ApiKeyAccessSnapshot, 'keys' | 'lastUsed' | 'keyIds' | 'admissionSupported'>> {
    const data = signal
      ? await apiClient.get<Record<string, unknown>>('/api-keys', { signal })
      : await apiClient.get<Record<string, unknown>>('/api-keys');
    const keys = data['api-keys'] ?? data.apiKeys;
    const result: Pick<
      ApiKeyAccessSnapshot,
      'keys' | 'lastUsed' | 'keyIds' | 'admissionSupported'
    > = {
      keys: Array.isArray(keys) ? keys.map((key) => String(key)) : [],
    };
    if ('admission-supported' in data)
      result.admissionSupported = data['admission-supported'] === true;
    if (result.admissionSupported) result.keyIds = data['key-ids'] as Record<string, string>;
    const usage = data['last-used'];
    if (usage && typeof usage === 'object' && !Array.isArray(usage)) {
      result.lastUsed = Object.fromEntries(
        Object.entries(usage).filter(
          ([, value]) => typeof value === 'string' && Number.isFinite(Date.parse(value))
        )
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

  async listGroupDetails(
    signal?: AbortSignal
  ): Promise<
    Pick<
      ApiKeyAccessSnapshot,
      | 'groups'
      | 'availablePriorities'
      | 'namesSupported'
      | 'credentialTargetingSupported'
      | 'credentialTargetOptionsSupported'
      | 'credentialResponseGuardSupported'
    >
  > {
    const data = signal
      ? await apiClient.get<Record<string, unknown>>('/api-key-groups', { signal })
      : await apiClient.get<Record<string, unknown>>('/api-key-groups');
    const result: Pick<
      ApiKeyAccessSnapshot,
      | 'groups'
      | 'availablePriorities'
      | 'namesSupported'
      | 'credentialTargetingSupported'
      | 'credentialTargetOptionsSupported'
      | 'credentialResponseGuardSupported'
    > = {
      groups: normalizeClientApiKeyGroups(data['api-key-groups'] ?? data.apiKeyGroups),
    };
    if ('available-priorities' in data) {
      result.availablePriorities = normalizeApiKeyPriorities(data['available-priorities']);
    }
    if ('credential-response-guard-supported' in data)
      result.credentialResponseGuardSupported =
        data['credential-response-guard-supported'] === true;
    if ('credential-target-options-supported' in data)
      result.credentialTargetOptionsSupported =
        data['credential-target-options-supported'] === true;
    if ('credential-targeting-supported' in data)
      result.credentialTargetingSupported = data['credential-targeting-supported'] === true;
    if ('names-supported' in data) result.namesSupported = data['names-supported'] === true;
    return result;
  },

  async getAccessSnapshot(signal?: AbortSignal): Promise<ApiKeyAccessSnapshot> {
    const [details, groups] = await Promise.all([
      apiKeysApi.listDetails(signal),
      apiKeysApi.listGroupDetails(signal),
    ]);
    return { ...details, ...groups };
  },

  ...createGroupUpdates(),

  deleteGroup: (apiKey: string) =>
    runGroupWrite(apiClient.sessionSignal, () =>
      apiClient.delete(`/api-key-groups?api-key=${encodeURIComponent(apiKey)}`)
    ),

  replace: (keys: string[]) => apiClient.put('/api-keys', keys),

  update: (index: number, value: string) => apiClient.patch('/api-keys', { index, value }),

  delete: (index: number) => apiClient.delete(`/api-keys?index=${index}`),
};
