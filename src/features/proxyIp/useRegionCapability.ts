import { useEffect, useMemo, useState } from 'react';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import { useAuthStore } from '@/stores';

type RegionCapability = 'credential_region' | 'proxy_region' | 'codex_time_context';

export function useRegionCapability(
  capability: RegionCapability,
  connection?: ApiClientConnectionSnapshot
) {
  const key = useAuthStore((s) =>
    connection
      ? null
      : JSON.stringify([
          s.apiBase,
          s.managementAccessPath,
          s.connectionGeneration,
          capability === 'codex_time_context' ? s.connectionStatus : null,
        ])
  );
  // Match the result to the current view without retaining a previous connection in state.
  const request = useMemo(
    () => ({ scope: { key, capability }, connection }),
    [key, capability, connection]
  );
  const [result, setResult] = useState<{ scope: typeof request.scope; supported: boolean }>();

  useEffect(() => {
    const { scope } = request;
    const abort = new AbortController();
    const snapshot = request.connection ?? apiClient.captureConnection();
    const load =
      scope.capability === 'codex_time_context' ? proxyIPApi.timeContext : proxyIPApi.get;
    void load(snapshot, abort.signal)
      .then((response) => {
        if (!abort.signal.aborted) {
          setResult({ scope, supported: response.capabilities?.[scope.capability] === true });
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setResult({ scope, supported: false });
      });
    return () => abort.abort();
  }, [request]);

  return result?.scope === request.scope ? result.supported : undefined;
}

export function useProxyRegionCapability() {
  return useRegionCapability('proxy_region') === true;
}
