import type { ApiKeyAccessSnapshot } from '@/services/api/apiKeys';
import type { ClientApiKeyGroup } from '@/types/config';

export type Access = Omit<ApiKeyAccessSnapshot, 'keys' | 'groups'> & {
  serverKeys: ReadonlySet<string>;
  priorityGroups: Record<string, ClientApiKeyGroup>;
};
export function indexAccess({ keys, groups, ...info }: ApiKeyAccessSnapshot): Access {
  return {
    ...info,
    serverKeys: new Set(keys),
    priorityGroups: Object.fromEntries(groups.map((group) => [group.apiKey, group])),
  };
}

export function apiKeyStateValue<T>(
  state: Record<string, T> | undefined,
  key: string
): T | undefined {
  return state && Object.prototype.hasOwnProperty.call(state, key) ? state[key] : undefined;
}
