import { useEffect, useMemo, useState } from 'react';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import {
  credentialHints,
  readableName,
  shortCredentialId,
} from '@/features/authFiles/components/credentialLabels';

export type Display = {
  name: string;
  email?: string;
  file?: string;
  provider: string;
  priority: number;
  position?: string;
  disabled?: boolean;
};
export type Displays = Record<string, Display>;
export type Directory = { names: Displays; indexes?: string[]; total?: number };
export const lookupUrl = '/routing/credential-options';

export function credentialText(index: string, names: ReadonlyMap<string, string>) {
  return names.get(index) || shortCredentialId(index);
}
export function labelOf(item: Display | undefined, id: string) {
  return readableName(item?.name, id) || item?.email || item?.file || '';
}
export function displayNames(names: Displays = {}) {
  const options = Object.entries(names).map(([id, item]) => ({
    id,
    label: labelOf(item, id),
    description: item.file || item.email || (item.position ? '#' + item.position : item.provider),
  }));
  const suffixes = credentialHints(options);
  const map = new Map<string, string>();
  options.forEach(({ id, label }, i) => {
    if (label) map.set(id, [label, suffixes[i]].filter(Boolean).join(' · '));
  });
  return map;
}
const empty: Displays = {};
const usable = (id: string) =>
  /^[\w.:-]{1,128}$/.test(id) && !/^(?:sk[-_]|rk[-_]|bearer|eyJ|AIza)/i.test(id);
export function useCredentialDirectory(
  indexes: readonly (string | undefined | null)[],
  connection?: ApiClientConnectionSnapshot
): Displays {
  const key = useMemo(() => {
    const ids = new Set<string>();
    for (const id of indexes) {
      if (id && usable(id)) ids.add(id);
      if (ids.size >= 200) break;
    }
    return Array.from(ids).sort().join(',');
  }, [indexes]);
  const snapshot = connection ?? (key ? apiClient.captureConnection() : undefined);
  const { apiBase, generation, serverId, managementKey, timeout } = snapshot ?? {};
  const request = useMemo(
    () =>
      key && apiBase !== undefined && managementKey !== undefined && timeout !== undefined
        ? {
            connection: { apiBase, generation, serverId, managementKey, timeout },
            indexes: key.split(','),
          }
        : null,
    [key, apiBase, generation, serverId, managementKey, timeout]
  );
  const [page, setPage] = useState<{
    request: typeof request;
    rows: Displays;
  }>();
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiClient
      .postAtConnection<Directory>(
        request.connection,
        lookupUrl,
        { indexes: request.indexes },
        { signal }
      )
      .then((data) => {
        if (!signal.aborted && data?.names) setPage({ request, rows: data.names });
      })
      .catch(() => {
        /* Older servers may not expose the management directory. */
      });
    return () => controller.abort();
  }, [request]);
  return page?.request === request ? page.rows : empty;
}

export function useCredentialNames(
  indexes: readonly (string | undefined | null)[],
  connection?: ApiClientConnectionSnapshot
): ReadonlyMap<string, string> {
  const rows = useCredentialDirectory(indexes, connection);
  return useMemo(() => displayNames(rows), [rows]);
}
