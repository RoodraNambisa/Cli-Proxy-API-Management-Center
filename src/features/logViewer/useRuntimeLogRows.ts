import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { authFilesApi } from '@/services/api/authFiles';
import { normalizeAuthIndex } from '@/utils/usage';
import { MANAGEMENT_API_PREFIX } from '@/utils/constants';
import { isIssue, resolveStatusGroup } from '@/features/logViewer/runtime/logTypes';
import { useLogFilters, emptyLiveFilters, liveFields } from '@/features/logViewer/runtime/useLogFilters';
import type { BufferedLine } from '@/features/logViewer/runtime/useLogBuffer';
import { matchesLiveFilters, useLiveQuery } from './liveFilters';

const NAME_PAGE_SIZE = 100;

function rememberName(names: Map<string, string>, index: string, name: string) {
  // Ambiguous indexes must not attribute a request to an arbitrary file.
  names.set(index, names.has(index) && names.get(index) !== name ? '' : name);
}

async function readCredentialNames(signal: AbortSignal) {
  const { files, pagination } = await authFilesApi.listPaged(
    { page: 1, pageSize: NAME_PAGE_SIZE },
    undefined,
    signal
  );
  const names = new Map<string, string>();
  // Some old servers silently ignore pagination. Never walk or cache an unpaged list.
  const size = pagination?.page_size;
  if (
    signal.aborted ||
    pagination?.enabled !== true ||
    pagination.page !== 1 ||
    !size ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > NAME_PAGE_SIZE ||
    files.length > size
  )
    return names;
  for (const file of files) {
    const index = normalizeAuthIndex(file.authIndex ?? file.auth_index);
    if (index && typeof file.name === 'string' && file.name.trim())
      rememberName(names, index, file.name);
  }
  return names;
}

export function useRuntimeNames() {
  const [fileNames, setFileNames] = useState<Map<string, string>>();
  const nameLookup = useRef<AbortController | null>(null);
  const revokeNames = useCallback(() => {
    nameLookup.current?.abort();
    setFileNames(undefined);
  }, []);
  const loadNames = useCallback(() => {
    const controller = new AbortController();
    nameLookup.current = controller;
    const { signal } = controller;
    void readCredentialNames(signal)
      .catch(() => new Map<string, string>())
      .then((names) => {
        if (!signal.aborted) setFileNames(names);
      });
    return () => {
      controller.abort();
      nameLookup.current = null;
    };
  }, []);
  return { fileNames, setFileNames, revokeNames, loadNames };
}

export function useRuntimeLogQuery(requestId: string, authIndex: string) {
  const [hideManagement, setHideManagement] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const search = useDeferredValue(searchQuery).trim().toLowerCase();
  const [liveFilters, setLiveFilters] = useState({ ...emptyLiveFilters, requestId, authIndex });
  const { query, local, apply } = useLiveQuery(liveFilters, search, hideManagement);
  return {
    searchQuery,
    setSearchQuery,
    search,
    liveFilters,
    setLiveFilters,
    hideManagement,
    setHideManagement,
    query,
    local,
    apply,
  };
}

export function useRuntimeLogRows(
  buffer: BufferedLine[],
  { usingLive, paused, connected }: { usingLive: boolean; paused: boolean; connected: boolean },
  { local, query, search, hideManagement, liveFilters }: ReturnType<typeof useRuntimeLogQuery>,
  fileNames: Map<string, string> | undefined,
  expanded: boolean
) {
  // During debounce and retries the retained rows can belong to the previous query.
  // Scope both the view and the full download without discarding the paused buffer.
  const pendingQuery = usingLive && !paused && (local !== query || !connected);
  const cached = useMemo(
    () => (pendingQuery ? buffer.filter((line) => matchesLiveFilters(line, local)) : buffer),
    [buffer, pendingQuery, local]
  );
  const credentialNames = useMemo(() => {
    if (
      !usingLive ||
      !cached.some((line) => line.authIndex && !line.authName && !fileNames?.has(line.authIndex))
    )
      return fileNames;
    // Only structured live events can supply a name for another row. File text may
    // span different credential generations or contain an untrusted message.
    const recorded = new Map(fileNames);
    for (const line of cached) {
      if (line.authIndex && line.authName && !fileNames?.has(line.authIndex))
        rememberName(recorded, line.authIndex, line.authName);
    }
    return recorded;
  }, [usingLive, cached, fileNames]);
  const matched = useMemo(
    () =>
      cached.filter((line) => {
        if (local.requestId && line.requestId !== local.requestId) return false;
        if ((!usingLive || paused) && !matchesLiveFilters(line, local)) return false;
        if (hideManagement && (line.path || line.raw).includes(MANAGEMENT_API_PREFIX)) return false;
        if (!search || line.raw.toLowerCase().includes(search)) return true;
        return (
          !line.authName &&
          line.authIndex &&
          credentialNames?.get(line.authIndex)?.toLowerCase().includes(search)
        );
      }),
    [cached, usingLive, paused, local, hideManagement, search, credentialNames]
  );
  const filters = useLogFilters({ parsedLines: matched, expanded });
  const filterCount =
    filters.methodFilters.length +
    filters.pathFilters.length +
    filters.statusFilters.length +
    liveFields.filter((key) => liveFilters[key].trim()).length;

  const { methodFilterSet, statusFilterSet, pathFilterSet, hasStructuredFilters } = filters;
  const lines = useMemo(() => {
    if (!hasStructuredFilters) return matched;
    return matched.filter((line) => {
      if (methodFilterSet.size && (!line.method || !methodFilterSet.has(line.method))) return false;
      const group = resolveStatusGroup(line.statusCode);
      if (statusFilterSet.size && (!group || !statusFilterSet.has(group))) return false;
      return !pathFilterSet.size || (line.path && pathFilterSet.has(line.path));
    });
  }, [matched, methodFilterSet, statusFilterSet, pathFilterSet, hasStructuredFilters]);
  const issues = useMemo(() => lines.filter(isIssue), [lines]);
  return { cached, credentialNames, filters, filterCount, lines, issues };
}
