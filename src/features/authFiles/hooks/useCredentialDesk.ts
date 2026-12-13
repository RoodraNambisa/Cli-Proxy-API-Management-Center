import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { AuthFilesListParams } from '@/services/api';
import { DEFAULT_AUTH_FILES_PAGE_SIZE } from '@/utils/constants';
import { clampCardPageSize, normalizeProviderKey, parsePriorityValue } from '../constants';
import { normalizeAuthFilePriorityFilter } from '../linkedFilters';
import {
  isAuthFilesSortMode,
  readAuthFilesUiState,
  readAuthFilesVisit,
  readPersistedAuthFilesCompactMode,
  writeAuthFilesUiState,
  writeAuthFilesVisit,
  writePersistedAuthFilesCompactMode,
  type AuthFilesSortMode,
  type AuthFilesUiState,
  type CredentialView,
} from '../uiState';

export const RECOVERY_STATES = [
  'idle',
  'auto_retrying',
  'manual_checking',
  'manual_recovery_required',
  'relogin_pending',
  'reauth_required',
  'interaction_required',
];

export type CredentialSource = NonNullable<AuthFilesListParams['source']>;

const defaults = {
  filter: 'all',
  planFilter: 'all',
  priorityFilter: 'all',
  recoveryFilter: 'all',
  problemOnly: false,
  enabledOnly: false,
  disabledOnly: false,
  search: '',
  source: 'all' as CredentialSource,
};

export type CredentialFilters = typeof defaults;

function linkedFilters(params: URLSearchParams): CredentialFilters | null {
  const provider = normalizeProviderKey(params.get('provider') ?? '');
  const priority = parsePriorityValue(params.get('priority'));
  const rawSource = params.get('source');
  const source =
    rawSource === 'api' || rawSource === 'file' || rawSource === 'all' ? rawSource : null;
  const handle = params.get('auth_index') ?? '';
  const search = /^[a-f0-9]{16,64}$/i.test(handle) ? handle : '';
  if (!provider && priority === undefined && !source && !search) return null;
  return {
    ...defaults,
    search,
    filter: provider || 'all',
    priorityFilter: priority === undefined ? 'all' : String(priority),
    source: source ?? 'all',
  };
}

function restoreDesk(params: URLSearchParams, visitKey: string) {
  const visit = readAuthFilesVisit(visitKey);
  const saved: AuthFilesUiState = visit ?? readAuthFilesUiState() ?? {};
  const linked = visit ? null : linkedFilters(params);
  const size = (value: number | undefined, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clampCardPageSize(value) : fallback;
  const text = (value?: string) => (typeof value === 'string' && value.trim() ? value : 'all');
  const legacyCompact = readPersistedAuthFilesCompactMode() ?? saved.compactMode;
  const filters: CredentialFilters = linked ?? {
    ...defaults,
    source: visit?.source === 'api' || visit?.source === 'file' ? visit.source : 'all',
    filter: text(saved.filter),
    planFilter: text(saved.planFilter),
    priorityFilter: normalizeAuthFilePriorityFilter(text(saved.priorityFilter)),
    recoveryFilter:
      saved.recoveryFilter && RECOVERY_STATES.includes(saved.recoveryFilter)
        ? saved.recoveryFilter
        : 'all',
    problemOnly: saved.problemOnly === true,
    enabledOnly: saved.enabledOnly === true,
    disabledOnly: saved.disabledOnly === true && saved.enabledOnly !== true,
    search: typeof saved.search === 'string' ? saved.search : '',
  };
  const view: CredentialView =
    saved.view === 'regular' || saved.view === 'compact' || saved.view === 'list'
      ? saved.view
      : legacyCompact
        ? 'compact'
        : 'list';
  return {
    filters,
    view,
    page:
      !linked && typeof saved.page === 'number' && Number.isFinite(saved.page)
        ? Math.max(1, Math.round(saved.page))
        : 1,
    sizes: {
      list: size(saved.listPageSize, size(saved.pageSize, DEFAULT_AUTH_FILES_PAGE_SIZE)),
      regular: size(saved.regularPageSize, size(saved.pageSize, 9)),
      compact: size(saved.compactPageSize, size(saved.pageSize, 12)),
    },
    sort: isAuthFilesSortMode(saved.sortMode) ? saved.sortMode : ('default' as const),
  };
}

export function useCredentialDesk(
  apiSupported: boolean,
  fillOrderSupported: boolean,
  connectionKey: string
) {
  const { key } = useLocation();
  const [params] = useSearchParams();
  const visitKey = JSON.stringify([
    key,
    params.get('provider'),
    params.get('priority'),
    params.get('source'),
  ]);
  const [initial] = useState(() => restoreDesk(params, visitKey));
  const [filters, setFilters] = useState(initial.filters);
  const [search, setSearch] = useState(() => filters.search.trim());
  const [view, setView] = useState<CredentialView>(initial.view);
  const [sizes, setSizes] = useState(initial.sizes);
  const [page, setPage] = useState(initial.page);
  const [sort, setSort] = useState<AuthFilesSortMode>(initial.sort);
  const pageSize = sizes[view];
  const sortMode = sort === 'fill-order' && !fillOrderSupported ? 'default' : sort;
  const source = filters.source;

  const update = useCallback((patch: Partial<CredentialFilters>) => {
    setFilters((previous) => ({ ...previous, ...patch }));
    setPage(1);
    if (patch.search === '') setSearch('');
  }, []);

  const [previousRoute, setPreviousRoute] = useState({ connectionKey, visitKey });
  if (previousRoute.visitKey !== visitKey) {
    const restored = restoreDesk(params, visitKey);
    setPreviousRoute({ connectionKey, visitKey });
    setFilters(restored.filters);
    setSearch(restored.filters.search.trim());
    setPage(restored.page);
    setView(restored.view);
    setSizes(restored.sizes);
    setSort(restored.sort);
  } else if (previousRoute.connectionKey !== connectionKey) {
    setPreviousRoute({ connectionKey, visitKey });
    const link = linkedFilters(params);
    if (link) update(link);
    else if (filters.source !== 'all') update({ source: 'all' });
  }

  useEffect(() => {
    if (search === filters.search.trim()) return;
    const timer = window.setTimeout(() => setSearch(filters.search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [filters.search, search]);

  useEffect(() => {
    const compactMode = view === 'compact';
    const preferences = {
      pageSize,
      view,
      compactMode,
      listPageSize: sizes.list,
      regularPageSize: sizes.regular,
      compactPageSize: sizes.compact,
      sortMode: sort,
    };
    const state = { ...filters, page, ...preferences };
    writeAuthFilesVisit(visitKey, state);
    writeAuthFilesUiState(
      linkedFilters(params) ? { ...readAuthFilesUiState(), ...preferences } : state
    );
    writePersistedAuthFilesCompactMode(compactMode);
  }, [filters, page, pageSize, sizes, sort, view, visitKey, params]);

  const listParams = useMemo<AuthFilesListParams>(
    () => ({
      page,
      pageSize,
      includeConfig: apiSupported,
      source,
      provider: filters.filter,
      plan: filters.planFilter,
      priority: filters.priorityFilter,
      recoveryState: filters.recoveryFilter,
      problemOnly: filters.problemOnly,
      enabledOnly: filters.enabledOnly,
      disabledOnly: filters.disabledOnly,
      search,
      sort: sortMode,
    }),
    [apiSupported, filters, page, pageSize, search, sortMode, source]
  );

  const changeView = (next: CredentialView) => {
    if (view === next) return;
    setPage(Math.floor(((page - 1) * pageSize) / sizes[next]) + 1);
    setView(next);
  };

  return {
    filters,
    source,
    view,
    changeView,
    page,
    setPage,
    pageSize,
    sortMode,
    listParams,
    apiSupported,
    sourceUnavailable: source === 'api' && !apiSupported,
    fillOrderSupported,
    update,
    hasFilters: Object.keys(defaults).some(
      (k) => filters[k as keyof CredentialFilters] !== defaults[k as keyof CredentialFilters]
    ),
    clear: () => update(defaults),
    setPageSize: (value: number) => {
      const next = clampCardPageSize(value);
      if (next === pageSize) return;
      setSizes((previous) => ({ ...previous, [view]: next }));
      setPage(1);
    },
    changeSort: (value: string) => {
      if (!isAuthFilesSortMode(value) || value === sortMode) return;
      setSort(value);
      setPage(1);
    },
  };
}

export type CredentialDesk = ReturnType<typeof useCredentialDesk>;
