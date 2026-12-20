import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '@/stores/useAuthStore';
import { authFilesApi } from '@/services/api/authFiles';
import { OAUTH_PROVIDER_OPTIONS, RUNTIME_PROVIDER_OPTIONS } from '@/utils/providers';

const channels = [
  { value: 'copilot', label: 'GitHub Copilot', oauthModelConfig: true },
  { value: 'devin', label: 'Devin', oauthModelConfig: true },
  { value: 'meta', label: 'Meta Muse', oauthModelConfig: true },
] as const;

type Channel = (typeof channels)[number];
const empty: readonly Channel[] = [];
const pending = new Map<string, Promise<readonly Channel[]>>();

// Only read model definitions. Calling a login URL would start an OAuth session.
function discover(scope: string) {
  const current = pending.get(scope);
  if (current) return current;
  const request = Promise.all(
    channels.map(async (channel) => {
      try {
        const models = await authFilesApi.getModelDefinitions(channel.value);
        return models.some((model) => typeof model?.id === 'string' && model.id.trim() !== '');
      } catch {
        return false;
      }
    })
  )
    .then((available) => channels.filter((_, index) => available[index]))
    .finally(() => pending.delete(scope));
  pending.set(scope, request);
  return request;
}

export function useChannelProviders(credentialProvider?: string) {
  const discoverModels =
    credentialProvider === undefined || channels.some(({ value }) => value === credentialProvider);
  const scope = useAuthStore((state) =>
    discoverModels && state.connectionStatus === 'connected'
      ? managementConnectionKey(state)
      : ''
  );
  const [snapshot, setSnapshot] = useState<{ scope: string; channels: readonly Channel[] }>();
  useEffect(() => {
    if (!scope) return;
    let current = true;
    void discover(scope).then((channels) => {
      if (current) setSnapshot({ scope, channels });
    });
    return () => {
      current = false;
    };
  }, [scope]);
  const enabled = snapshot?.scope === scope ? snapshot.channels : empty;
  return useMemo(
    () => ({
      enabled,
      supports: (id: string) =>
        !channels.some((channel) => channel.value === id) ||
        enabled.some((channel) => channel.value === id),
      oauth: [...OAUTH_PROVIDER_OPTIONS, ...enabled],
      runtime: [...RUNTIME_PROVIDER_OPTIONS, ...enabled],
    }),
    [enabled]
  );
}
