import { useState, useEffect } from 'react';
import { authFilesApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { isCurrentManagementConnection } from '@/services/api/connection';
import { getStatusCode } from '@/services/api/authFiles/parse';
import { useAuthStore } from '@/stores';

async function loadProviders(signal: AbortSignal) {
  const owner = apiClient.captureConnection();
  // Only provider names are needed. Modern servers return counts across all pages.
  const summary = await authFilesApi
    .listPaged({ page: 1, pageSize: 1 }, owner, signal)
    .catch((error) => {
      if (![400, 404, 405, 501].includes(getStatusCode(error) ?? 0)) throw error;
      return undefined;
    });
  if (signal.aborted || !isCurrentManagementConnection(owner)) return [];
  const providers = summary?.facets?.providers;
  if (Array.isArray(providers)) return providers.map((entry) => entry.value);
  const list =
    summary && !summary.pagination?.enabled ? summary : await authFilesApi.list(owner, signal);
  return list.files
    .flatMap((file) => [file.type, file.provider])
    .filter((v): v is string => typeof v === 'string');
}

export function useAdditionalOAuthProviders() {
  const connected = useAuthStore(
    (state) => state.connectionStatus === 'connected' && !state.serverIdMismatch
  );
  const [extra, setExtra] = useState<string[]>([]);
  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([loadProviders(signal), authFilesApi.getOauthModelAlias()]).then(
      ([names, aliases]) => {
        if (signal.aborted) return;
        setExtra([
          ...(names.status === 'fulfilled' ? names.value : []),
          ...(aliases.status === 'fulfilled' ? Object.keys(aliases.value) : []),
        ]);
      }
    );
    return () => controller.abort();
  }, [connected]);
  return extra;
}
