import { assertNotAborted } from '@/services/api/requestSignal';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useTranslation } from 'react-i18next';
import { usageApi } from '@/services/api/usage';
import { useUsageAction } from './useUsageAction';
import { credentialName, matchesCredential } from '@/features/usageDetails/credentialLabels';
import { useAuthStore, useNotificationStore, useUsageStatsStore } from '@/stores';
import type {
  EffectiveUsageModelPrices,
  UsageAuthsQuery,
  UsageAuthSummary,
  UsageCostsResponse,
  UsageFailureSummary,
  UsageHealthResponse,
  UsageMeta,
  UsagePerformance,
  UsagePricesResponse,
  UsageRangeQuery,
  UsageRatesResponse,
  UsageTokensResponse,
} from '@/types';
import { downloadBlob } from '@/utils/download';
import {
  buildUsageRangeForTimeRange,
  effectiveUsageModelPrices,
  loadModelPrices,
  normalizeUsagePrices,
  sameModelPrices,
  type UsageTimeRange,
} from '@/utils/usage';

export interface UsagePayload {
  truncated?: boolean;
  performance?: UsagePerformance;
  version?: string | number;
  enabled?: boolean;
  available?: boolean;
  as_of?: string;
  total_requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  tokens?: Record<string, unknown>;
  apis?: Record<string, unknown>;
  models?: Record<string, unknown>;
  [key: string]: unknown;
}

export type UsageResourceStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'empty'
  | 'disabled'
  | 'unsupported'
  | 'error';

export interface UsageResource<T> {
  status: UsageResourceStatus;
  data: T | null;
  error: string;
}

export interface UsageQuerySnapshot {
  asOf: string;
  range: UsageRangeQuery;
  aggregateBucket: 'hour' | 'day';
}

export interface UsageAuthQueryState {
  page: number;
  pageSize: number;
  search: string;
  sortBy: NonNullable<UsageAuthsQuery['sort_by']>;
  sortOrder: 'asc' | 'desc';
}

export interface UsageAuthPagination {
  tpsSupported?: boolean;
  serverSide: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

type UsageCapability =
  | 'meta'
  | 'summary'
  | 'auths'
  | 'health'
  | 'failures'
  | 'rates'
  | 'tokens'
  | 'costs'
  | 'prices';

const HEALTH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_AUTH_PAGE_SIZE = 50;

const emptyResource = <T>(): UsageResource<T> => ({
  status: 'idle',
  data: null,
  error: '',
});

const loadingResource = <T>(current: UsageResource<T>): UsageResource<T> => ({
  status: 'loading',
  data: current.data,
  error: '',
});

const terminalResource = <T>(
  status: Extract<UsageResourceStatus, 'disabled' | 'unsupported'>
): UsageResource<T> => ({ status, data: null, error: '' });

const errorStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== 'object' || !('status' in error)) return undefined;
  const status = Number((error as { status?: unknown }).status);
  return Number.isFinite(status) ? status : undefined;
};

const isAbortError = (error: unknown): boolean =>
  Boolean(
    error &&
    typeof error === 'object' &&
    ('code' in error || 'name' in error) &&
    ((error as { code?: unknown }).code === 'ERR_CANCELED' ||
      (error as { name?: unknown }).name === 'AbortError')
  );

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : '';

const readUsageEnvelope = (response: unknown): UsagePayload => {
  if (!response || typeof response !== 'object') return {};
  const record = response as Record<string, unknown>;
  const value =
    record.usage && typeof record.usage === 'object'
      ? (record.usage as Record<string, unknown>)
      : record;
  const usage: UsagePayload = { ...value };
  if (usage.failure_count === undefined && typeof record.failed_requests === 'number') {
    usage.failure_count = record.failed_requests;
  }
  return usage;
};

const hasLegacyPrices = (): boolean => Object.keys(loadModelPrices()).length > 0;

const resourceStatusForData = <T>(data: T, isEmpty: (value: T) => boolean): UsageResource<T> => ({
  status: isEmpty(data) ? 'empty' : 'ready',
  data,
  error: '',
});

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

export interface UseUsageDataReturn {
  usage: UsagePayload | null;
  usageMeta: UsageMeta | null;
  authUsage: UsageAuthSummary[];
  summaryResource: UsageResource<UsagePayload>;
  authResource: UsageResource<UsageAuthSummary[]>;
  authQuery: UsageAuthQueryState;
  authPagination: UsageAuthPagination;
  healthResource: UsageResource<UsageHealthResponse>;
  failureResource: UsageResource<UsageFailureSummary>;
  ratesResource: UsageResource<UsageRatesResponse>;
  tokensResource: UsageResource<UsageTokensResponse>;
  costsResource: UsageResource<UsageCostsResponse>;
  pricesResource: UsageResource<UsagePricesResponse>;
  querySnapshot: UsageQuerySnapshot;
  detailsRange: UsageRangeQuery;
  refreshDetails: () => void;
  loading: boolean;
  authUsageLoading: boolean;
  setAuthPage: (page: number) => void;
  setAuthPageSize: (pageSize: number) => void;
  setAuthSearch: (search: string) => void;
  setAuthSort: (
    sortBy: UsageAuthQueryState['sortBy'],
    sortOrder: UsageAuthQueryState['sortOrder']
  ) => void;
  error: string;
  lastRefreshedAt: Date | null;
  modelPrices: EffectiveUsageModelPrices;
  legacyPriceImportAvailable: boolean;
  loadUsage: (verifiedPrices?: UsagePricesResponse) => Promise<void>;
  handleExport: () => Promise<void>;
  handleImport: () => void;
  handleImportChange: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleClearUsage: () => void;
  importInputRef: React.RefObject<HTMLInputElement | null>;
  exporting: boolean;
  importing: boolean;
  clearing: boolean;
}

export interface UseUsageDataOptions {
  timeRange: UsageTimeRange;
}

export function useUsageConnectionKey() {
  return useAuthStore((state) => `${state.connectionGeneration}:${state.apiBase}`);
}

export function useUsageData({ timeRange }: UseUsageDataOptions): UseUsageDataReturn {
  const { t } = useTranslation();
  const connection = useUsageConnectionKey();
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const beginAction = useUsageAction();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const [summaryResource, setSummaryResource] =
    useState<UsageResource<UsagePayload>>(emptyResource);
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
  const [healthResource, setHealthResource] =
    useState<UsageResource<UsageHealthResponse>>(emptyResource);
  const [failureResource, setFailureResource] =
    useState<UsageResource<UsageFailureSummary>>(emptyResource);
  const [ratesResource, setRatesResource] =
    useState<UsageResource<UsageRatesResponse>>(emptyResource);
  const [tokensResource, setTokensResource] =
    useState<UsageResource<UsageTokensResponse>>(emptyResource);
  const [costsResource, setCostsResource] =
    useState<UsageResource<UsageCostsResponse>>(emptyResource);
  const [pricesResource, setPricesResource] =
    useState<UsageResource<UsagePricesResponse>>(emptyResource);
  const [usageMeta, setUsageMeta] = useState<UsageMeta | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [legacyPriceImportAvailable, setLegacyPriceImportAvailable] = useState(false);
  const [querySnapshot, setQuerySnapshot] = useState<UsageQuerySnapshot>(() => {
    const asOfMs = Date.now();
    const asOf = new Date(asOfMs).toISOString();
    return {
      asOf,
      range: { ...buildUsageRangeForTimeRange(timeRange, asOfMs), to: asOf },
      aggregateBucket: timeRange === '7d' || timeRange === 'all' ? 'day' : 'hour',
    };
  });
  // A details-only refresh advances its own window without reloading every aggregate.
  const [detailsRange, setDetailsRange] = useState(querySnapshot.range);
  const refreshDetails = useCallback(
    () => setDetailsRange(buildUsageRangeForTimeRange(timeRange)),
    [timeRange]
  );
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const authRequestControllerRef = useRef<AbortController | null>(null);
  const authQueryRef = useRef(authQuery);
  const querySnapshotRef = useRef(querySnapshot);
  const usageAvailableRef = useRef(false);
  const unsupportedCapabilitiesRef = useRef<Set<UsageCapability>>(new Set());
  const lastPricesRef = useRef<UsagePricesResponse | null>(null);
  const summaryCacheRef = useRef<{
    version: string;
    rangeKey: string;
    data: UsagePayload;
  } | null>(null);

  // Never carry a snapshot or a cached 404 across connections, even if both
  // servers use the same billing revision.
  const previousConnection = useRef(connection);
  useLayoutEffect(() => {
    if (previousConnection.current === connection) return;
    previousConnection.current = connection;
    requestControllerRef.current?.abort();
    authRequestControllerRef.current?.abort();
    usageAvailableRef.current = false;
    unsupportedCapabilitiesRef.current.clear();
    lastPricesRef.current = null;
    summaryCacheRef.current = null;
    useUsageStatsStore.getState().invalidateUsageAuths();
    setUsageMeta(null);
    setLastRefreshedAt(null);
    setSummaryResource(emptyResource());
    setAuthResource(emptyResource());
    setHealthResource(emptyResource());
    setFailureResource(emptyResource());
    setRatesResource(emptyResource());
    setTokensResource(emptyResource());
    setCostsResource(emptyResource());
    setPricesResource(emptyResource());
    setLegacyPriceImportAvailable(false);
  }, [connection]);

  const requestResource = useCallback(
    async <T>(
      capability: UsageCapability,
      request: () => Promise<T>,
      isEmpty: (value: T) => boolean,
      signal?: AbortSignal
    ): Promise<UsageResource<T>> => {
      assertNotAborted(signal);
      if (unsupportedCapabilitiesRef.current.has(capability)) {
        return terminalResource('unsupported');
      }
      try {
        const data = await request();
        assertNotAborted(signal);
        return resourceStatusForData(data, isEmpty);
      } catch (error: unknown) {
        assertNotAborted(signal);
        if (isAbortError(error)) throw error;
        if (errorStatus(error) === 404) {
          unsupportedCapabilitiesRef.current.add(capability);
          return terminalResource('unsupported');
        }
        return { status: 'error', data: null, error: errorMessage(error) };
      }
    },
    []
  );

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
      if (usageAvailableRef.current) {
        void loadAuthPage(querySnapshotRef.current.range, next);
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

  const refresh = useCallback(
    async (force: boolean, verifiedPrices?: UsagePricesResponse) => {
      requestControllerRef.current?.abort();
      authRequestControllerRef.current?.abort();
      const controller = new AbortController();
      requestControllerRef.current = controller;

      const asOfMs = Date.now();
      const asOf = new Date(asOfMs).toISOString();
      const range = { ...buildUsageRangeForTimeRange(timeRange, asOfMs), to: asOf };
      const aggregateBucket = timeRange === '7d' || timeRange === 'all' ? 'day' : 'hour';
      const snapshot: UsageQuerySnapshot = { asOf, range, aggregateBucket };
      const healthRange = {
        from: new Date(asOfMs - HEALTH_WINDOW_MS).toISOString(),
        to: asOf,
      };
      const rangeKey = `${range.from || ''}::${range.to || ''}`;
      setQuerySnapshot(snapshot);
      setDetailsRange(range);
      querySnapshotRef.current = snapshot;
      usageAvailableRef.current = false;
      setSummaryResource({ status: 'loading', data: null, error: '' });
      setAuthResource({ status: 'loading', data: null, error: '' });
      setHealthResource((current) => loadingResource(current));
      setFailureResource({ status: 'loading', data: null, error: '' });
      setRatesResource((current) => loadingResource(current));
      setTokensResource((current) => loadingResource(current));
      setCostsResource((current) => loadingResource(current));
      setPricesResource((current) => loadingResource(current));

      const pricesTask = requestResource(
        'prices',
        async () => {
          const prices = normalizeUsagePrices(
            verifiedPrices ?? (await usageApi.getUsagePrices({ signal: controller.signal }))
          );
          if (!prices) throw new Error(t('usage_stats.price_invalid_response'));
          return prices;
        },
        (response) =>
          !response.billing &&
          Object.keys(response.models).length === 0 &&
          Object.keys(response.media_defaults ?? {}).length === 0 &&
          Object.keys(response.defaults ?? {}).length === 0 &&
          Object.keys(response.fast_defaults ?? {}).length === 0 &&
          Object.keys(response.ultrafast_defaults ?? {}).length === 0,
        controller.signal
      )
        .then((pricesResult) => {
          if (controller.signal.aborted) return;
          const next = pricesResult.data;
          const previous = lastPricesRef.current;
          if (
            !verifiedPrices &&
            next &&
            previous &&
            (previous.billing_revision !== next.billing_revision ||
              previous.defaults_as_of !== next.defaults_as_of ||
              previous.media_defaults_as_of !== next.media_defaults_as_of ||
              !sameModelPrices(previous.models ?? {}, next.models))
          ) {
            useUsageStatsStore.getState().invalidateUsageAuths();
          }
          if (next) lastPricesRef.current = next;
          setPricesResource((current) =>
            pricesResult.status === 'error' && current.data?.billing
              ? { ...pricesResult, data: current.data }
              : pricesResult
          );
          setLegacyPriceImportAvailable(
            pricesResult.data !== null &&
              Object.keys(pricesResult.data.models).length === 0 &&
              hasLegacyPrices()
          );
        })
        .catch((error: unknown) => {
          if (!isAbortError(error) && !controller.signal.aborted) {
            setPricesResource({ status: 'error', data: null, error: errorMessage(error) });
          }
        });

      const metaResult = await requestResource(
        'meta',
        () => usageApi.getUsageMeta({ signal: controller.signal }),
        () => false,
        controller.signal
      );
      if (controller.signal.aborted) return;

      if (metaResult.status === 'unsupported') {
        setUsageMeta(null);
        setSummaryResource(terminalResource('unsupported'));
        setAuthResource(terminalResource('unsupported'));
        setHealthResource(terminalResource('unsupported'));
        setFailureResource(terminalResource('unsupported'));
        setRatesResource(terminalResource('unsupported'));
        setTokensResource(terminalResource('unsupported'));
        setCostsResource(terminalResource('unsupported'));
        await pricesTask;
        if (!controller.signal.aborted) setLastRefreshedAt(new Date(asOfMs));
        return;
      }
      if (metaResult.status === 'error') {
        setSummaryResource({ status: 'error', data: null, error: metaResult.error });
        setAuthResource({ status: 'error', data: null, error: metaResult.error });
        setHealthResource({ status: 'error', data: null, error: metaResult.error });
        setFailureResource({ status: 'error', data: null, error: metaResult.error });
        setRatesResource({ status: 'error', data: null, error: metaResult.error });
        setTokensResource({ status: 'error', data: null, error: metaResult.error });
        setCostsResource({ status: 'error', data: null, error: metaResult.error });
        await pricesTask;
        return;
      }

      const meta = readUsageEnvelope(metaResult.data) as UsageMeta;
      setUsageMeta(meta);
      if (meta.enabled === false) {
        setSummaryResource(terminalResource('disabled'));
        setAuthResource(terminalResource('disabled'));
        setHealthResource(terminalResource('disabled'));
        setFailureResource(terminalResource('disabled'));
        setRatesResource(terminalResource('disabled'));
        setTokensResource(terminalResource('disabled'));
        setCostsResource(terminalResource('disabled'));
        await pricesTask;
        if (!controller.signal.aborted) setLastRefreshedAt(new Date(asOfMs));
        return;
      }
      if (meta.available === false) {
        const message = t('usage_stats.state_unavailable');
        setSummaryResource({ status: 'error', data: null, error: message });
        setAuthResource({ status: 'error', data: null, error: message });
        setHealthResource({ status: 'error', data: null, error: message });
        setFailureResource({ status: 'error', data: null, error: message });
        setRatesResource({ status: 'error', data: null, error: message });
        setTokensResource({ status: 'error', data: null, error: message });
        setCostsResource({ status: 'error', data: null, error: message });
        await pricesTask;
        if (!controller.signal.aborted) setLastRefreshedAt(new Date(asOfMs));
        return;
      }
      usageAvailableRef.current = true;

      const version = String(meta.version ?? '');
      const cachedSummary = summaryCacheRef.current;
      const canReuseSummary =
        !force &&
        Boolean(version) &&
        cachedSummary?.version === version &&
        cachedSummary.rangeKey === rangeKey;

      const summaryPromise = canReuseSummary
        ? Promise.resolve(
            resourceStatusForData(cachedSummary.data, (value) => (value.total_requests ?? 0) === 0)
          )
        : requestResource(
            'summary',
            () =>
              usageApi.getUsageSummary(
                { ...range, include_sources: false },
                { signal: controller.signal }
              ),
            (response) => (readUsageEnvelope(response).total_requests ?? 0) === 0,
            controller.signal
          ).then((result) => {
            if (result.data) {
              // Meta totals cover all history and must never fill gaps in a filtered summary.
              const data = {
                enabled: meta.enabled,
                available: meta.available,
                version: meta.version,
                as_of: meta.as_of,
                ...readUsageEnvelope(result.data),
              };
              summaryCacheRef.current = { version, rangeKey, data };
              return { ...result, data };
            }
            return result as UsageResource<UsagePayload>;
          });

      const applyResource = async <T>(
        promise: Promise<UsageResource<T>>,
        setter: Dispatch<SetStateAction<UsageResource<T>>>
      ) => {
        try {
          const result = await promise;
          if (!controller.signal.aborted) setter(result);
        } catch (error: unknown) {
          if (!isAbortError(error) && !controller.signal.aborted) {
            setter({ status: 'error', data: null, error: errorMessage(error) });
          }
        }
      };

      const tasks = [
        applyResource(summaryPromise, setSummaryResource),
        loadAuthPage(range, authQueryRef.current, controller.signal),
        applyResource(
          requestResource(
            'failures',
            () => usageApi.getUsageFailureSummary(range, { signal: controller.signal }),
            (response) => !response.failures || Number(response.failures.total) <= 0,
            controller.signal
          ).then((result) =>
            result.data
              ? { ...result, data: result.data.failures ?? null }
              : { status: result.status, data: null, error: result.error }
          ),
          setFailureResource
        ),
        applyResource(
          requestResource(
            'health',
            () =>
              usageApi.getUsageHealth(
                { ...healthRange, bucket: '15m', group_by: 'none' },
                { signal: controller.signal }
              ),
            (response) => !(response.items ?? []).some((item) => Number(item.requests) > 0),
            controller.signal
          ),
          setHealthResource
        ),
        applyResource(
          requestResource(
            'rates',
            () =>
              usageApi.getUsageRates(
                { window_minutes: 30, sparkline_minutes: 60 },
                { signal: controller.signal }
              ),
            (response) => Number(response.request_count) <= 0 && Number(response.token_count) <= 0,
            controller.signal
          ),
          setRatesResource
        ),
        applyResource(
          requestResource(
            'tokens',
            () =>
              usageApi.getUsageTokens(
                { ...range, bucket: aggregateBucket, group_by: 'none' },
                { signal: controller.signal }
              ),
            (response) => Number(response.total_tokens) <= 0,
            controller.signal
          ),
          setTokensResource
        ),
        applyResource(
          requestResource(
            'costs',
            () =>
              usageApi.getUsageCosts(
                { ...range, bucket: aggregateBucket },
                { signal: controller.signal }
              ),
            (response) =>
              Number(response.total?.amount_micros) === 0 &&
              !response.coverage?.estimated &&
              (response.coverage?.calculated_requests ??
                response.coverage?.priced_requests ??
                0) === 0 &&
              (response.coverage?.calculated_tokens ?? response.coverage?.priced_tokens ?? 0) ===
                0 &&
              (response.coverage?.total_tokens ??
                response.total_tokens ??
                response.tokens?.total_tokens ??
                0) === 0 &&
              (response.coverage?.total_requests ?? 0) === 0 &&
              (response.uncalculated_models ?? []).length === 0 &&
              (response.by_model ?? []).length === 0 &&
              (response.by_api ?? []).length === 0 &&
              (response.unpriced_models ?? []).length === 0,
            controller.signal
          ),
          setCostsResource
        ),
        pricesTask,
      ];

      await Promise.all(tasks);
      if (!controller.signal.aborted) setLastRefreshedAt(new Date(asOfMs));
    },
    [loadAuthPage, requestResource, t, timeRange]
  );

  // Price writes may finish after a different range has already loaded.
  const latestRefresh = useRef(refresh);
  useLayoutEffect(() => {
    latestRefresh.current = refresh;
  }, [refresh]);
  const loadUsage = useCallback(async (verifiedPrices?: UsagePricesResponse) => {
    try {
      await latestRefresh.current(true, verifiedPrices);
    } catch (error) {
      if (!isAbortError(error)) throw error;
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    void refresh(false).catch((error: unknown) => {
      if (!isAbortError(error)) {
        setSummaryResource({ status: 'error', data: null, error: errorMessage(error) });
      }
    });
    return () => {
      requestControllerRef.current?.abort();
      authRequestControllerRef.current?.abort();
    };
  }, [connected, connection, refresh]);

  const handleExport = async () => {
    const action = beginAction();
    if (!action) return;
    setExporting(true);
    try {
      const data = await usageApi.exportUsage(action.request);
      if (!action.current()) return;
      const exportedAt =
        typeof data?.exported_at === 'string' ? new Date(data.exported_at) : new Date();
      const safeTimestamp = Number.isNaN(exportedAt.getTime())
        ? new Date().toISOString()
        : exportedAt.toISOString();
      const filename = `usage-export-${safeTimestamp.replace(/[:.]/g, '-')}.json`;
      downloadBlob({
        filename,
        blob: new Blob([JSON.stringify(data ?? {}, null, 2)], { type: 'application/json' }),
      });
      showNotification(t('usage_stats.export_success'), 'success');
    } catch (error: unknown) {
      if (!action.current()) return;
      const message = errorMessage(error);
      showNotification(
        `${t('notification.download_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setExporting(false);
    }
  };

  const handleImport = () => importInputRef.current?.click();

  const handleImportChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const action = beginAction();
    if (!action) return;
    setImporting(true);
    try {
      let payload: unknown;
      try {
        const text = await file.text();
        if (!action.current()) return;
        payload = JSON.parse(text);
      } catch {
        if (!action.current()) return;
        showNotification(t('usage_stats.import_invalid'), 'error');
        return;
      }
      if (!action.current()) return;
      const result = await usageApi.importUsage(payload, action.request);
      if (!action.current()) return;
      useUsageStatsStore.getState().invalidateUsageAuths();
      showNotification(
        t('usage_stats.import_success', {
          added: result?.added ?? 0,
          skipped: result?.skipped ?? 0,
          total: result?.total_requests ?? 0,
          failed: result?.failed_requests ?? 0,
        }),
        'success'
      );
      await loadUsage();
    } catch (error: unknown) {
      if (!action.current()) return;
      const message = errorMessage(error);
      showNotification(
        `${t('notification.upload_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleClearUsage = useCallback(() => {
    const action = beginAction();
    if (!action) return;
    showConfirmation({
      title: t('usage_stats.clear_confirm_title'),
      message: t('usage_workspace.clear_confirm'),
      variant: 'danger',
      confirmText: t('usage_stats.clear_confirm_button'),
      onConfirm: async () => {
        if (!action.current()) return;
        setClearing(true);
        try {
          const result = await usageApi.clearUsage(action.request);
          if (!action.current()) return;
          useUsageStatsStore.getState().invalidateUsageAuths();
          summaryCacheRef.current = null;
          await loadUsage();
          if (!action.current()) return;
          showNotification(
            t('usage_stats.clear_success', {
              total: result?.total_requests_before ?? 0,
              failed: result?.failed_requests_before ?? result?.failure_count_before ?? 0,
              tokens: result?.total_tokens_before ?? 0,
            }),
            'success'
          );
        } catch (error: unknown) {
          if (!action.current()) return;
          const message = errorMessage(error);
          showNotification(
            `${t('usage_stats.clear_failed')}${message ? `: ${message}` : ''}`,
            'error'
          );
        } finally {
          setClearing(false);
        }
      },
    });
  }, [beginAction, loadUsage, showConfirmation, showNotification, t]);

  const usage = summaryResource.data;
  const authUsage = authResource.data ?? [];
  // Keep the response separate so edits and imports only touch custom prices.
  const modelPrices = useMemo(
    () => effectiveUsageModelPrices(pricesResource.data),
    [pricesResource.data]
  );
  const loading = summaryResource.status === 'loading';
  const authUsageLoading = authResource.status === 'loading';

  return {
    usage,
    usageMeta,
    authUsage,
    summaryResource,
    authResource,
    authQuery,
    authPagination,
    healthResource,
    failureResource,
    ratesResource,
    tokensResource,
    costsResource,
    pricesResource,
    querySnapshot,
    detailsRange,
    refreshDetails,
    loading,
    authUsageLoading,
    setAuthPage,
    setAuthPageSize,
    setAuthSearch,
    setAuthSort,
    error: summaryResource.status === 'error' ? summaryResource.error : '',
    lastRefreshedAt,
    modelPrices,
    legacyPriceImportAvailable,
    loadUsage,
    handleExport,
    handleImport,
    handleImportChange,
    handleClearUsage,
    importInputRef,
    exporting,
    importing,
    clearing,
  };
}
