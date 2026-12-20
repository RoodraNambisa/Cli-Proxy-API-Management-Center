import { useState, useRef, useCallback } from 'react';
import { usageApi } from '@/services/api/usage';
import { credentialName, matchesCredential } from '@/features/usageDetails/credentialLabels';
import type { UsageAuthSummary, UsageRangeQuery } from '@/types';
import type { UsageAuthQueryState, UsageAuthPagination, UsageResource } from './usageTypes';
import {
  emptyResource,
  loadingResource,
  errorMessage,
  isAbortError,
  resourceStatusForData,
  type RequestUsageResource,
} from './useUsageRequest';

const DEFAULT_AUTH_PAGE_SIZE = 50;

const readAuthIndex = (auth: UsageAuthSummary): string =>
  String(auth.auth_index ?? auth.authIndex ?? auth.id ?? '');

const readAuthLabel = (auth: UsageAuthSummary): string =>
  credentialName(auth) || readAuthIndex(auth);

const readAuthStatus = (auth: UsageAuthSummary): string => {
  if (auth.stale) return 'stale';
  if (auth.disabled) return 'disabled';
  return String(auth.status ?? 'enabled');
};

const compareAuths = (
  left: UsageAuthSummary,
  right: UsageAuthSummary,
  sortBy: UsageAuthQueryState['sortBy']
): number => {
  const numberValue = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  switch (sortBy) {
    case 'name':
      return readAuthLabel(left).localeCompare(readAuthLabel(right));
    case 'provider':
      return String(left.provider ?? '').localeCompare(String(right.provider ?? ''));
    case 'status':
      return readAuthStatus(left).localeCompare(readAuthStatus(right));
    case 'total_requests':
      return numberValue(left.total_requests) - numberValue(right.total_requests);
    case 'tps':
      return numberValue(left.performance?.tps) - numberValue(right.performance?.tps);
    case 'total_tokens':
      return numberValue(left.total_tokens) - numberValue(right.total_tokens);
    case 'last_used_at': {
      const leftTime = Date.parse(String(left.last_used_at ?? ''));
      const rightTime = Date.parse(String(right.last_used_at ?? ''));
      return (
        (Number.isFinite(leftTime) ? leftTime : 0) - (Number.isFinite(rightTime) ? rightTime : 0)
      );
    }
    default:
      return readAuthIndex(left).localeCompare(readAuthIndex(right));
  }
};

const paginateLegacyAuths = (
  auths: UsageAuthSummary[],
  query: UsageAuthQueryState
): { auths: UsageAuthSummary[]; pagination: UsageAuthPagination } => {
  const search = query.search.trim().toLowerCase();
  const filtered = search
    ? auths.filter(
        (auth) =>
          matchesCredential(auth, search) || readAuthStatus(auth).toLowerCase().includes(search)
      )
    : [...auths];
  filtered.sort((left, right) => {
    if (query.sortBy === 'tps') {
      const missing = Number(!left.performance?.tps) - Number(!right.performance?.tps);
      if (missing) return missing;
    }
    const comparison = compareAuths(left, right, query.sortBy);
    if (comparison !== 0) return query.sortOrder === 'desc' ? -comparison : comparison;
    return readAuthIndex(left).localeCompare(readAuthIndex(right));
  });
  const total = filtered.length;
  const totalPages = total > 0 ? Math.ceil(total / query.pageSize) : 0;
  const page = totalPages > 0 ? Math.min(query.page, totalPages) : 1;
  const start = (page - 1) * query.pageSize;
  return {
    auths: filtered.slice(start, start + query.pageSize),
    pagination: {
      serverSide: false,
      tpsSupported: auths.some((row) => (row.performance?.tps ?? 0) > 0),
      page,
      pageSize: query.pageSize,
      total,
      totalPages,
    },
  };
};

export function useUsageAuthPage(requestResource: RequestUsageResource) {
  const [authResource, setAuthResource] =
    useState<UsageResource<UsageAuthSummary[]>>(emptyResource);
  const [authQuery, setAuthQuery] = useState<UsageAuthQueryState>({
    page: 1,
    pageSize: DEFAULT_AUTH_PAGE_SIZE,
    search: '',
    sortBy: 'total_requests',
    sortOrder: 'desc',
  });
  const [authPagination, setAuthPagination] = useState<UsageAuthPagination>({
    serverSide: true,
    page: 1,
    pageSize: DEFAULT_AUTH_PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });

  const authRequestControllerRef = useRef<AbortController | null>(null);
  const authQueryRef = useRef(authQuery);

  const activeRange = useRef<UsageRangeQuery | null>(null);
  const stopAuthPage = useCallback(() => {
    activeRange.current = null;
    authRequestControllerRef.current?.abort();
  }, []);

  const loadAuthPage = useCallback(
    async (range: UsageRangeQuery, query: UsageAuthQueryState, parentSignal?: AbortSignal) => {
      authRequestControllerRef.current?.abort();
      const controller = new AbortController();
      authRequestControllerRef.current = controller;
      const abortFromParent = () => controller.abort();
      parentSignal?.addEventListener('abort', abortFromParent, { once: true });
      if (parentSignal?.aborted) controller.abort();
      setAuthResource((current) => loadingResource(current));

      try {
        const result = await requestResource(
          'auths',
          () =>
            usageApi.getUsageAuths(
              {
                ...range,
                paged: true,
                page: query.page,
                page_size: query.pageSize,
                q: query.search,
                sort_by: query.sortBy,
                sort_order: query.sortOrder,
              },
              { signal: controller.signal }
            ),
          (response) => (response.auths ?? []).length === 0,
          controller.signal
        );
        if (controller.signal.aborted) return;
        if (!result.data) {
          setAuthResource({ status: result.status, data: null, error: result.error });
          return;
        }

        const rows = result.data.auths ?? [];
        const serverPagination = result.data.pagination;
        if (serverPagination?.enabled) {
          const page = Math.max(1, Number(serverPagination.page) || query.page);
          const pageSize = Math.max(1, Number(serverPagination.page_size) || query.pageSize);
          const total = Math.max(0, Number(result.data.total) || 0);
          const totalPages = Math.max(0, Number(serverPagination.total_pages) || 0);
          setAuthResource(resourceStatusForData(rows, (items) => items.length === 0));
          setAuthPagination({
            serverSide: true,
            tpsSupported: result.data.tps_supported === true,
            page,
            pageSize,
            total,
            totalPages,
          });
          if (page !== authQueryRef.current.page) {
            authQueryRef.current = { ...authQueryRef.current, page };
            setAuthQuery(authQueryRef.current);
          }
          return;
        }

        const legacy = paginateLegacyAuths(rows, query);
        setAuthResource(resourceStatusForData(legacy.auths, (items) => items.length === 0));
        setAuthPagination(legacy.pagination);
        if (legacy.pagination.page !== authQueryRef.current.page) {
          authQueryRef.current = { ...authQueryRef.current, page: legacy.pagination.page };
          setAuthQuery(authQueryRef.current);
        }
      } catch (error: unknown) {
        if (!controller.signal.aborted && !isAbortError(error)) {
          setAuthResource({ status: 'error', data: null, error: errorMessage(error) });
        }
      } finally {
        parentSignal?.removeEventListener('abort', abortFromParent);
        if (authRequestControllerRef.current === controller) {
          authRequestControllerRef.current = null;
        }
      }
    },
    [requestResource]
  );

  const updateAuthQuery = useCallback(
    (next: UsageAuthQueryState) => {
      authQueryRef.current = next;
      setAuthQuery(next);
      if (activeRange.current) {
        void loadAuthPage(activeRange.current, next);
      }
    },
    [loadAuthPage]
  );

  const setAuthPage = useCallback(
    (page: number) => {
      const maxPage = Math.max(1, authPagination.totalPages || 1);
      updateAuthQuery({ ...authQueryRef.current, page: Math.min(Math.max(1, page), maxPage) });
    },
    [authPagination.totalPages, updateAuthQuery]
  );

  const setAuthPageSize = useCallback(
    (pageSize: number) => {
      const normalized = Math.min(100, Math.max(1, Math.floor(pageSize)));
      updateAuthQuery({ ...authQueryRef.current, page: 1, pageSize: normalized });
    },
    [updateAuthQuery]
  );

  const setAuthSearch = useCallback(
    (search: string) => {
      updateAuthQuery({ ...authQueryRef.current, page: 1, search: search.trim() });
    },
    [updateAuthQuery]
  );

  const setAuthSort = useCallback(
    (sortBy: UsageAuthQueryState['sortBy'], sortOrder: UsageAuthQueryState['sortOrder']) => {
      updateAuthQuery({ ...authQueryRef.current, page: 1, sortBy, sortOrder });
    },
    [updateAuthQuery]
  );

  const loadAuths = useCallback(
    (range: UsageRangeQuery, signal: AbortSignal) => {
      activeRange.current = range;
      return loadAuthPage(range, authQueryRef.current, signal);
    },
    [loadAuthPage]
  );

  return {
    stopAuthPage,
    loadAuths,
    setAuthResource,
    authResource,
    authQuery,
    authPagination,
    setAuthPage,
    setAuthPageSize,
    setAuthSearch,
    setAuthSort,
  };
}
