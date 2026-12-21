import { useCallback, useEffect, useState } from 'react';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { apiKeysApi } from '@/services/api/apiKeys';
import type { ClientApiKeyGroup } from '@/types/config';
import { apiKeyStateValue, indexAccess, type Access } from './keyGroupState';

type Snapshot = {
  owner: ReturnType<typeof useManagementRequest>;
  loading: boolean;
  access?: Access;
  unsupported?: boolean;
  failure?: string;
};

// Both reads describe the same saved list. Discard the entire capability
// snapshot on failure, even if an older server omits the error message.
export function useKeyGroupSnapshot(savedValue: string, enabled: boolean) {
  const owner = useManagementRequest(savedValue);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const current = snapshot?.owner === owner ? snapshot : undefined;
  const access = current?.access;
  const loadProviderGroups = useCallback(async () => {
    const request = owner.begin('exclusive');
    if (!request) return;
    setSnapshot((previous) => ({
      owner,
      loading: true,
      access: previous?.owner === owner ? previous.access : undefined,
    }));
    try {
      const next = await apiKeysApi.getAccessSnapshot(request.signal);
      if (request.current()) setSnapshot({ owner, loading: false, access: indexAccess(next) });
    } catch (error: unknown) {
      if (!request.current()) return;
      const unsupported =
        !!error && typeof error === 'object' && 'status' in error && Number(error.status) === 404;
      setSnapshot({
        owner,
        loading: false,
        unsupported,
        failure: error instanceof Error ? error.message : '',
      });
    } finally {
      request.finish();
    }
  }, [owner]);
  useEffect(() => {
    if (enabled && !current) void loadProviderGroups();
  }, [current, enabled, loadProviderGroups]);

  const applyGroup = (apiKey: string, change: Partial<ClientApiKeyGroup>) => {
    setSnapshot((previous) => {
      if (previous?.owner !== owner || !previous.access?.serverKeys.has(apiKey)) return previous;
      const groups = previous.access.priorityGroups;
      const group = apiKeyStateValue(groups, apiKey) ?? { apiKey, providers: [] };
      return {
        ...previous,
        access: {
          ...previous.access,
          priorityGroups: { ...groups, [apiKey]: { ...group, ...change } },
        },
      };
    });
  };
  return {
    owner,
    applyGroup,
    loadProviderGroups,
    serverKeys: access?.serverKeys ?? new Set<string>(),
    keyIds: access?.keyIds ?? {},
    lastUsed: access?.lastUsed,
    namesSupported: access?.namesSupported === true,
    admissionSupported: access?.admissionSupported === true,
    targetingSupported: access?.credentialTargetingSupported === true,
    targetOptionsSupported: access?.credentialTargetOptionsSupported === true,
    guardOptionsSupported: access?.credentialResponseGuardSupported === true,
    availablePriorities: access?.availablePriorities,
    priorityGroups: access?.priorityGroups ?? {},
    providerGroupsLoading: current?.loading ?? enabled,
    providerGroupsLoaded: !!access,
    providerGroupsUnsupported: current?.unsupported === true,
    providerGroupsError: current?.failure,
  };
}
