import { assertNotAborted } from '@/services/api/requestSignal';
import { usageFilterError } from '@/services/api/usage';
import {
  normalizeEvidence,
  normalizeExecution,
  normalizeModalities,
} from '@/utils/usage/execution';
import { create, type StoreApi } from 'zustand';
import { usageApi } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import type {
  UsageAuthSummary,
  UsageDetailsQuery,
  UsageDetailsResponse,
  UsageMeta,
  UsageRangeQuery,
} from '@/types';
import { parseTimestampMs } from '@/utils/timestamp';
import { normalizeUsageResponseMetrics } from '@/utils/usage/responseMetrics';
import { normalizeUsageMedia } from '@/utils/usage/media';
import { normalizeUsageFailureDetails } from '@/utils/usage/failureDetails';
import { normalizeUsageRequestRoute } from '@/utils/usage/requestRoute';
import {
  buildUsageRangeKey,
  extractLatencyMs,
  normalizeAuthIndex,
  normalizeUsageSourceId,
  type KeyStats,
  type UsageDetail,
} from '@/utils/usage';
import i18n from '@/i18n';

export const USAGE_STATS_STALE_TIME_MS = 240_000;

export type LoadUsageStatsOptions = {
  force?: boolean;
  staleTimeMs?: number;
  range?: UsageRangeQuery;
  signal?: AbortSignal;
};

export type LoadUsageDetailsOptions = {
  force?: boolean;
  query?: UsageDetailsQuery;
  append?: boolean;
  appendTo?: UsageDetailsPage;
  signal?: AbortSignal;
};

export type LoadUsageAuthsOptions = {
  force?: boolean;
  includeCost?: boolean;
  staleTimeMs?: number;
  authIndexes?: Array<string | number>;
  range?: UsageRangeQuery;
  signal?: AbortSignal;
};

type UsageStatsSnapshot = Record<string, unknown>;

type DetailCapabilities = {
  executionFiltersSupported?: boolean;
  websocketFiltersSupported?: boolean;
  requestPathSupported?: boolean;
  searchSupported?: boolean;
  searchApplied?: boolean;
  sourceHeaderSupported?: boolean;
  sourceHeaderApplied?: boolean;
  callerFilterSupported?: boolean;
  callerFilterApplied?: boolean;
  requestIdSupported?: boolean;
  requestIdVerified?: boolean;
  requestIdHeaderSupported?: boolean;
};

export type UsageDetailsPage = DetailCapabilities & {
  attemptAuthLabels?: Record<string, string>;
  snapshot?: string;
  details: UsageDetail[];
  offset: number;
  limit: number;
  nextOffset: number | null;
  // Older servers may only provide a cursor or total.
  hasMore?: boolean;
  totalMatched: number | null;
};

export function hasUsageSearchFilter(query: UsageDetailsQuery) {
  return (
    query.search !== undefined ||
    query.caller_id !== undefined ||
    query.request_id !== undefined ||
    query.source_header !== undefined
  );
}

// Support is a server capability. Application is evidence for the requested
// value only, so an unfiltered page cannot veto the first filtered read.
export function missingUsageSearchFilter(
  query: UsageDetailsQuery,
  flags: DetailCapabilities,
  receivedFor: UsageDetailsQuery = query
) {
  return (
    (query.search !== undefined &&
      (flags.searchSupported !== true ||
        (receivedFor.search === query.search && flags.searchApplied !== true))) ||
    (query.caller_id !== undefined &&
      (flags.callerFilterSupported !== true ||
        (receivedFor.caller_id === query.caller_id && flags.callerFilterApplied !== true))) ||
    (query.source_header !== undefined &&
      (flags.sourceHeaderSupported !== true ||
        (receivedFor.source_header === query.source_header &&
          flags.sourceHeaderApplied !== true))) ||
    (query.request_id !== undefined &&
      (flags.requestIdSupported !== true ||
        (receivedFor.request_id === query.request_id && flags.requestIdVerified !== true)))
  );
}

export function supportsExecutionFilters(
  query: UsageDetailsQuery,
  executionSupported?: boolean,
  websocketSupported?: boolean
) {
  if (query.session_id && executionSupported !== true) return false;
  const filter = query.execution_filter;
  if (!filter || filter === 'all') return true;
  return filter === 'websocket' || filter === 'ws_recovery'
    ? websocketSupported === true
    : executionSupported === true;
}

type UsageStatsState = {
  usage: UsageStatsSnapshot | null;
  usageMeta: UsageMeta | null;
  usageAuths: UsageAuthSummary[];
  keyStats: KeyStats;
  usageDetails: UsageDetail[];
  loading: boolean;
  authsLoading: boolean;
  detailsLoading: boolean;
  error: string | null;
  authsError: string | null;
  detailsError: string | null;
  lastRefreshedAt: number | null;
  authsRefreshedAt: number | null;
  detailsRefreshedAt: number | null;
  detailsPage: UsageDetailsPage | null;
  scopeKey: string;
  usageRangeKey: string;
  authsRangeKey: string;
  authsIndexKey: string;
  authsIncludeCost: boolean;
  loadUsageStats: (options?: LoadUsageStatsOptions) => Promise<void>;
  loadUsageDetails: (options?: LoadUsageDetailsOptions) => Promise<UsageDetailsPage>;
  loadUsageAuths: (options?: LoadUsageAuthsOptions) => Promise<UsageAuthSummary[]>;
  invalidateUsageAuths: () => void;
  clearUsageStats: () => void;
};

const createEmptyKeyStats = (): KeyStats => ({ bySource: {}, byAuthIndex: {} });

let usageRequestToken = 0;
let detailsRequestToken = 0;
let authsRequestToken = 0;
let unsupportedUsageCapabilities = new Set<string>();
let inFlightUsageRequest: {
  id: number;
  scopeKey: string;
  rangeKey: string;
  promise: Promise<void>;
} | null = null;

const getErrorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : i18n.t('usage_stats.loading_error');

const isNotFoundError = (error: unknown): boolean =>
  Boolean(
    error &&
    typeof error === 'object' &&
    'status' in error &&
    Number((error as { status?: unknown }).status) === 404
  );

const createUnsupportedCapabilityError = (): Error & { status: number } =>
  Object.assign(new Error(i18n.t('usage_stats.state_unsupported')), { status: 404 });

const requestUsageCapability = async <T>(
  scopeKey: string,
  capability: 'meta' | 'summary' | 'details' | 'auths',
  request: () => Promise<T>,
  signal?: AbortSignal
): Promise<T> => {
  assertNotAborted(signal);
  const key = `${scopeKey}::${capability}`;
  // A late response must only affect the login that issued the request.
  const unsupported = unsupportedUsageCapabilities;
  const authsToken = authsRequestToken;
  const detailsToken = detailsRequestToken;
  if (unsupported.has(key)) {
    throw createUnsupportedCapabilityError();
  }
  try {
    const response = await request();
    assertNotAborted(signal);
    return response;
  } catch (error: unknown) {
    assertNotAborted(signal);
    if (isNotFoundError(error)) {
      if (
        (capability !== 'auths' || authsToken === authsRequestToken) &&
        (capability !== 'details' || detailsToken === detailsRequestToken)
      ) {
        unsupported.add(key);
      }
      throw createUnsupportedCapabilityError();
    }
    throw error;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getUsageEnvelopeData = (response: unknown): UsageStatsSnapshot | null => {
  const record = isRecord(response) ? response : null;
  const rawUsage = isRecord(record?.usage) ? record.usage : record;
  if (!rawUsage) return null;

  const usage: UsageStatsSnapshot = { ...rawUsage };
  if (typeof record?.failed_requests === 'number' && typeof usage.failure_count !== 'number') {
    usage.failure_count = record.failed_requests;
  }
  return usage;
};

const getUsageVersion = (usage: unknown): string | null => {
  const record = isRecord(usage) ? usage : null;
  const version = record?.version;
  if (version === undefined || version === null || version === '') return null;
  return String(version);
};

const extractAuthIndex = (auth: UsageAuthSummary): string | null =>
  normalizeAuthIndex(auth.auth_index ?? auth.authIndex);

const computeKeyStatsFromAuths = (auths: UsageAuthSummary[]): KeyStats => {
  const byAuthIndex: KeyStats['byAuthIndex'] = {};

  auths.forEach((auth) => {
    const authIndex = extractAuthIndex(auth);
    if (!authIndex) return;
    byAuthIndex[authIndex] = {
      success: Math.max(toNumber(auth.success_count), 0),
      failure: Math.max(toNumber(auth.failure_count), 0),
    };
  });

  return { bySource: {}, byAuthIndex };
};

const buildAuthsIndexKey = (authIndexes: Array<string | number> | undefined): string => {
  if (authIndexes === undefined) return '*';
  return Array.from(
    new Set(
      authIndexes
        .map((item) => normalizeAuthIndex(item))
        .filter((item): item is string => Boolean(item))
    )
  )
    .sort((a, b) => a.localeCompare(b))
    .join(',');
};

const normalizeAuthIndexes = (authIndexes: Array<string | number> | undefined): string[] =>
  authIndexes === undefined
    ? []
    : Array.from(
        new Set(
          authIndexes
            .map((item) => normalizeAuthIndex(item))
            .filter((item): item is string => Boolean(item))
        )
      );

const normalizeTokenNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

export const normalizeUsageDetail = (detail: unknown, _index: number): UsageDetail => {
  const record = isRecord(detail) ? detail : {};
  const tokensRecord = isRecord(record.tokens) ? record.tokens : {};
  const total = tokensRecord.total_tokens;
  const totalTokens = typeof total === 'string' && total.trim() ? Number(total) : total;
  const sourceFilterValue =
    typeof record.source === 'string'
      ? record.source.trim()
      : record.source === null || record.source === undefined
        ? ''
        : String(record.source).trim();
  const timestamp =
    typeof record.timestamp === 'string'
      ? record.timestamp
      : typeof record.created_at === 'string'
        ? record.created_at
        : typeof record.time === 'string'
          ? record.time
          : '';
  const timestampMs = timestamp ? parseTimestampMs(timestamp) : 0;
  const modelName =
    typeof record.model === 'string'
      ? record.model
      : typeof record.model_name === 'string'
        ? record.model_name
        : typeof record.__modelName === 'string'
          ? record.__modelName
          : '';
  const endpoint =
    typeof record.api === 'string'
      ? record.api
      : typeof record.endpoint === 'string'
        ? record.endpoint
        : typeof record.__endpoint === 'string'
          ? record.__endpoint
          : '';
  const route = normalizeUsageRequestRoute(record, endpoint);
  const latencyMs = extractLatencyMs(record);
  const statusCode = toNumber(record.status ?? record.status_code);
  const failed =
    record.failed === true ||
    record.success === false ||
    (Number.isFinite(statusCode) && statusCode >= 400);

  return {
    timestamp,
    source: normalizeUsageSourceId(sourceFilterValue),
    auth_index: (record.auth_index ?? record.authIndex ?? record.AuthIndex ?? null) as
      | string
      | number
      | null,
    latency_ms: latencyMs ?? undefined,
    ...normalizeUsageResponseMetrics(record),
    ...normalizeUsageMedia(record),
    ...normalizeUsageFailureDetails(record),
    ...route,
    tokens: {
      ...normalizeModalities(tokensRecord),
      input_tokens: normalizeTokenNumber(tokensRecord.input_tokens),
      output_tokens: normalizeTokenNumber(tokensRecord.output_tokens),
      reasoning_tokens: normalizeTokenNumber(tokensRecord.reasoning_tokens),
      cached_tokens: Math.max(
        normalizeTokenNumber(tokensRecord.cached_tokens),
        normalizeTokenNumber(tokensRecord.cache_tokens)
      ),
      cache_tokens: normalizeTokenNumber(tokensRecord.cache_tokens),
      cache_creation_tokens: normalizeTokenNumber(
        tokensRecord.cache_creation_tokens ?? tokensRecord.cacheCreationTokens
      ),
      ...(typeof totalTokens === 'number' && Number.isSafeInteger(totalTokens) && totalTokens >= 0
        ? { total_tokens: totalTokens }
        : {}),
    },
    failed,
    ...normalizeExecution(record),
    ...normalizeEvidence(record),
    // A display-only label cannot be sent back as an exact historical source.
    __sourceFilterValue: record.source_masked === true ? undefined : sourceFilterValue || undefined,
    __modelName: modelName || undefined,
    __timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    __endpoint: route.request_path
      ? [route.request_method, route.request_path].filter(Boolean).join(' ')
      : endpoint,
    __endpointMethod: route.request_method,
    __endpointPath: route.request_path,
  } as UsageDetail;
};

// The hook keeps its own page even when another reader replaces the shared
// one. Bind filters to the rows without putting search text on the public page.
const filteredQueries = new WeakMap<UsageDetail[], UsageDetailsQuery>();

// Check the snapshot separately. Only pagination and transport controls can
// vary between fragments. Both request_id and source_header carry filter values.
const detailNonFilterKeys = new Set<keyof UsageDetailsQuery>([
  'offset',
  'limit',
  'snapshot',
  'private_request_id',
]);

function canAppendDetails(page: UsageDetailsPage, query: UsageDetailsQuery) {
  const origin = filteredQueries.get(page.details);
  if (!origin) return !hasUsageSearchFilter(query);
  if ((origin.snapshot ?? page.snapshot) !== query.snapshot) return false;
  const keys = Object.keys({ ...origin, ...query }) as (keyof UsageDetailsQuery)[];
  return keys.every((key) => detailNonFilterKeys.has(key) || origin[key] === query[key]);
}

function buildDetailsPage(
  response: UsageDetailsResponse,
  query: UsageDetailsQuery,
  previous?: UsageDetailsPage
): UsageDetailsPage {
  const raw = Array.isArray(response.items) ? response.items : response.details;
  // Older servers advertise the exact filter but do not echo its application.
  // Verify the full local ID on every row before normalization or appending.
  const requestIdVerified =
    query.request_id !== undefined &&
    (raw == null ||
      (Array.isArray(raw) &&
        raw.every(
          (row) =>
            row &&
            typeof row === 'object' &&
            'request_id' in row &&
            row.request_id === query.request_id
        )));
  const flags = {
    ...(response.execution_filters_supported === true ? { executionFiltersSupported: true } : {}),
    ...(response.websocket_filters_supported === true ? { websocketFiltersSupported: true } : {}),
    ...(response.request_path_supported === true ? { requestPathSupported: true } : {}),
    searchSupported: response.search_supported === true,
    searchApplied: response.search_applied === true,
    sourceHeaderSupported: Array.isArray(raw)
      ? response.source_header_supported === true
      : undefined,
    sourceHeaderApplied: response.source_header_applied === true,
    callerFilterSupported: response.caller_filter_supported === true,
    callerFilterApplied: response.caller_filter_applied === true,
    requestIdSupported: response.request_id_supported === true,
    requestIdHeaderSupported: response.request_id_header_supported === true,
    requestIdVerified:
      requestIdVerified &&
      (!query.private_request_id || response.request_id_header_applied === true),
  };
  const offset = Math.max(toNumber(query.offset), 0);
  // Verify each fragment before reading rows, labels or pagination metadata.
  if (
    missingUsageSearchFilter(query, flags) ||
    !supportsExecutionFilters(
      query,
      flags.executionFiltersSupported,
      flags.websocketFiltersSupported
    ) ||
    (query.request_path && !flags.requestPathSupported)
  ) {
    return { ...flags, details: [], offset, limit: 0, nextOffset: null, totalMatched: null };
  }

  const fragment = Array.isArray(raw) ? raw.map(normalizeUsageDetail) : [];
  const details = previous ? [...previous.details, ...fragment] : fragment;
  if (hasUsageSearchFilter(query)) filteredQueries.set(details, query);
  const labels = response.attempt_auth_labels;
  const validLabels = labels && typeof labels === 'object' ? labels : undefined;
  const attemptAuthLabels = previous?.attemptAuthLabels
    ? { ...previous.attemptAuthLabels, ...validLabels }
    : validLabels;
  const total = response.total ?? response.total_matched;
  return {
    ...flags,
    ...(typeof response.snapshot === 'string' &&
    /^\d{1,20}\.\d{1,20}\.\d{1,20}$/.test(response.snapshot)
      ? { snapshot: response.snapshot }
      : {}),
    ...(attemptAuthLabels ? { attemptAuthLabels } : {}),
    details,
    offset: Math.max(toNumber(response.offset ?? offset), 0),
    limit: Math.max(toNumber(response.limit), fragment.length),
    nextOffset: response.next_offset == null ? null : Math.max(toNumber(response.next_offset), 0),
    hasMore: typeof response.has_more === 'boolean' ? response.has_more : undefined,
    totalMatched: total == null ? null : Math.max(toNumber(total), 0),
  };
}

type UsageStore = StoreApi<UsageStatsState>;

function createUsageStatsLoader(
  set: UsageStore['setState'],
  get: UsageStore['getState']
): UsageStatsState['loadUsageStats'] {
  return async (options = {}) => {
    const force = options.force === true;
    const staleTimeMs = options.staleTimeMs ?? USAGE_STATS_STALE_TIME_MS;
    const range = options.range;
    const rangeKey = buildUsageRangeKey(range);
    const { apiBase = '', managementAccessPath = '', managementKey = '' } = useAuthStore.getState();
    const scopeKey = `${apiBase}::${managementAccessPath}::${managementKey}`;
    const state = get();
    const scopeChanged = state.scopeKey !== scopeKey;

    if (
      inFlightUsageRequest &&
      inFlightUsageRequest.scopeKey === scopeKey &&
      inFlightUsageRequest.rangeKey === rangeKey
    ) {
      await inFlightUsageRequest.promise;
      return;
    }

    if (inFlightUsageRequest && inFlightUsageRequest.scopeKey !== scopeKey) {
      usageRequestToken += 1;
      inFlightUsageRequest = null;
    }

    const fresh =
      !scopeChanged &&
      state.usageRangeKey === rangeKey &&
      state.lastRefreshedAt !== null &&
      Date.now() - state.lastRefreshedAt < staleTimeMs;

    if (!force && fresh) {
      return;
    }

    if (scopeChanged) {
      set({
        usage: null,
        usageMeta: null,
        usageAuths: [],
        keyStats: createEmptyKeyStats(),
        usageDetails: [],
        error: null,
        authsError: null,
        detailsError: null,
        lastRefreshedAt: null,
        authsRefreshedAt: null,
        detailsRefreshedAt: null,
        detailsPage: null,
        scopeKey,
        usageRangeKey: '',
        authsRangeKey: '',
        authsIndexKey: '',
        authsIncludeCost: false,
      });
    }

    const requestId = (usageRequestToken += 1);
    set({ loading: true, error: null, scopeKey, usageRangeKey: rangeKey });

    const requestPromise = (async () => {
      try {
        const metaResponse = await requestUsageCapability(scopeKey, 'meta', () =>
          usageApi.getUsageMeta({ signal: options.signal })
        );

        if (requestId !== usageRequestToken) return;

        const metaUsage = getUsageEnvelopeData(metaResponse) ?? {};
        if (metaUsage.enabled === false || metaUsage.available === false) {
          set({
            usage: metaUsage,
            usageMeta: metaUsage as UsageMeta,
            usageDetails: [],
            loading: false,
            error: metaUsage.enabled === false ? null : i18n.t('usage_stats.state_unavailable'),
            lastRefreshedAt: Date.now(),
            scopeKey,
            usageRangeKey: rangeKey,
          });
          return;
        }
        const metaVersion = getUsageVersion(metaUsage);
        const current = get();
        const cachedVersion = getUsageVersion(current.usageMeta ?? current.usage);
        const canReuseSummary =
          !force &&
          !scopeChanged &&
          current.usage !== null &&
          current.usageRangeKey === rangeKey &&
          metaVersion !== null &&
          cachedVersion === metaVersion;

        if (canReuseSummary) {
          set({
            usage: { ...current.usage, ...metaUsage },
            usageMeta: metaUsage as UsageMeta,
            loading: false,
            error: null,
            lastRefreshedAt: Date.now(),
            scopeKey,
            usageRangeKey: rangeKey,
          });
          return;
        }

        const summaryResponse = await requestUsageCapability(scopeKey, 'summary', () =>
          usageApi.getUsageSummary(range, { signal: options.signal })
        );

        if (requestId !== usageRequestToken) return;

        const summaryUsage = getUsageEnvelopeData(summaryResponse) ?? {};
        const usage: UsageStatsSnapshot = {
          ...metaUsage,
          ...summaryUsage,
        };

        set({
          usage,
          usageMeta: metaUsage as UsageMeta,
          usageDetails: [],
          loading: false,
          error: null,
          lastRefreshedAt: Date.now(),
          scopeKey,
          usageRangeKey: rangeKey,
        });
      } catch (error: unknown) {
        if (requestId !== usageRequestToken) return;
        const message = getErrorMessage(error);
        set({
          loading: false,
          error: message,
          scopeKey,
          usageRangeKey: rangeKey,
        });
        throw new Error(message);
      } finally {
        if (inFlightUsageRequest?.id === requestId) {
          inFlightUsageRequest = null;
        }
      }
    })();

    inFlightUsageRequest = { id: requestId, scopeKey, rangeKey, promise: requestPromise };
    await requestPromise;
  };
}

function createUsageDetailsLoader(
  set: UsageStore['setState'],
  get: UsageStore['getState']
): UsageStatsState['loadUsageDetails'] {
  return async (options = {}) => {
    assertNotAborted(options.signal);
    const query = { ...options.query };
    const filtered = hasUsageSearchFilter(query);
    const { apiBase = '', managementAccessPath = '', managementKey = '' } = useAuthStore.getState();
    const scopeKey = `${apiBase}::${managementAccessPath}::${managementKey}`;
    const state = get();
    const scopeChanged = state.scopeKey !== scopeKey;
    // The log viewer can replace the shared page while the usage tab retains its rows.
    const shared = state.detailsPage;
    const candidate =
      options.appendTo ??
      (options.append && shared?.details === state.usageDetails ? shared : null);
    const previous =
      !scopeChanged && candidate && canAppendDetails(candidate, query) ? candidate : undefined;
    const replace =
      scopeChanged || (!previous && (filtered || (shared && filteredQueries.has(shared.details))));

    const requestId = (detailsRequestToken += 1);
    set({
      ...(replace ? { usageDetails: [], detailsPage: null, detailsRefreshedAt: null } : {}),
      detailsLoading: true,
      detailsError: null,
      scopeKey,
    });

    try {
      const response = await requestUsageCapability(
        scopeKey,
        'details',
        () => usageApi.getUsageDetails(query, { signal: options.signal }),
        options.signal
      );
      // A proxy may return an HTML login page or a null body with HTTP 200.
      // Neither is evidence that a legacy server needs URL-based selectors.
      const hasRows = Array.isArray(response?.items) || Array.isArray(response?.details);
      if (!hasRows && !filtered) throw new Error(i18n.t('usage_stats.loading_error'));
      const nextPage = buildDetailsPage(hasRows ? response : {}, query, previous);

      if (requestId !== detailsRequestToken) return nextPage;

      set({
        usageDetails: nextPage.details,
        detailsPage: nextPage,
        detailsLoading: false,
        detailsError: null,
        detailsRefreshedAt: Date.now(),
        scopeKey,
      });
      return nextPage;
    } catch (cause: unknown) {
      const error =
        filtered && !options.signal?.aborted
          ? usageFilterError(cause, i18n.t('usage_stats.loading_error'))
          : cause;
      if (requestId !== detailsRequestToken) {
        // A different consumer's latest page cannot satisfy this query.
        if (options.signal?.aborted) return buildDetailsPage({}, {});
        throw error;
      }
      if (options.signal?.aborted) {
        set({ detailsLoading: false, detailsError: null });
        throw error;
      }
      const message = getErrorMessage(error);
      set({
        ...(filtered ? { usageDetails: [], detailsPage: null, detailsRefreshedAt: null } : {}),
        detailsLoading: false,
        detailsError: message,
        scopeKey,
      });
      // Consumers may need to start over after history was cleared or replaced.
      if (filtered || isNotFoundError(error) || query.snapshot) throw error;
      throw new Error(message);
    }
  };
}

function createCredentialStatsLoader(
  set: UsageStore['setState'],
  get: UsageStore['getState']
): UsageStatsState['loadUsageAuths'] {
  return async (options = {}) => {
    const force = options.force === true;
    const staleTimeMs = options.staleTimeMs ?? USAGE_STATS_STALE_TIME_MS;
    const range = options.range;
    const rangeKey = buildUsageRangeKey(range);
    const indexKey = buildAuthsIndexKey(options.authIndexes);
    const hasAuthIndexFilter = options.authIndexes !== undefined;
    const normalizedAuthIndexes = normalizeAuthIndexes(options.authIndexes);
    const includeCost =
      options.includeCost === true &&
      normalizedAuthIndexes.length > 0 &&
      !range?.from &&
      !range?.to;
    const { apiBase = '', managementAccessPath = '', managementKey = '' } = useAuthStore.getState();
    const scopeKey = `${apiBase}::${managementAccessPath}::${managementKey}`;
    const state = get();
    const scopeChanged = state.scopeKey !== scopeKey;

    const fresh =
      !scopeChanged &&
      state.authsRangeKey === rangeKey &&
      state.authsIndexKey === indexKey &&
      (!includeCost || state.authsIncludeCost) &&
      state.authsRefreshedAt !== null &&
      Date.now() - state.authsRefreshedAt < staleTimeMs;

    if (!force && fresh) {
      return state.usageAuths;
    }

    if (scopeChanged) {
      set({
        usageAuths: [],
        keyStats: createEmptyKeyStats(),
        authsError: null,
        authsRefreshedAt: null,
        authsRangeKey: '',
        authsIndexKey: '',
        authsIncludeCost: false,
        scopeKey,
      });
    }

    const requestId = (authsRequestToken += 1);
    set({
      authsLoading: true,
      authsError: null,
      // Only a successful response can make a new page or cost mode fresh.
      authsRefreshedAt: null,
      scopeKey,
    });

    if (hasAuthIndexFilter && normalizedAuthIndexes.length === 0) {
      set({
        usageAuths: [],
        keyStats: createEmptyKeyStats(),
        authsLoading: false,
        authsError: null,
        authsRefreshedAt: Date.now(),
        scopeKey,
        authsRangeKey: rangeKey,
        authsIndexKey: indexKey,
        authsIncludeCost: false,
      });
      return [];
    }

    try {
      const response = await requestUsageCapability(
        scopeKey,
        'auths',
        () =>
          usageApi.getUsageAuths(
            {
              ...range,
              ...(includeCost ? { include_cost: true } : {}),
              auth_index: hasAuthIndexFilter ? normalizedAuthIndexes : undefined,
            },
            { signal: options.signal }
          ),
        options.signal
      );
      const usageAuths: UsageAuthSummary[] = Array.isArray(response.auths) ? response.auths : [];

      if (requestId !== authsRequestToken) {
        return get().usageAuths;
      }

      set({
        usageAuths,
        keyStats: computeKeyStatsFromAuths(usageAuths),
        authsLoading: false,
        authsError: null,
        authsRefreshedAt: Date.now(),
        scopeKey,
        authsRangeKey: rangeKey,
        authsIndexKey: indexKey,
        authsIncludeCost: includeCost,
      });
      return usageAuths;
    } catch (error: unknown) {
      if (requestId !== authsRequestToken) {
        return get().usageAuths;
      }
      if (options.signal?.aborted) {
        set({ authsLoading: false, authsError: null });
        return get().usageAuths;
      }
      const message = getErrorMessage(error);
      set({ authsLoading: false, authsError: message, scopeKey });
      throw new Error(message);
    }
  };
}

export const useUsageStatsStore = create<UsageStatsState>((set, get) => ({
  usage: null,
  usageMeta: null,
  usageAuths: [],
  keyStats: createEmptyKeyStats(),
  usageDetails: [],
  loading: false,
  authsLoading: false,
  detailsLoading: false,
  error: null,
  authsError: null,
  detailsError: null,
  lastRefreshedAt: null,
  authsRefreshedAt: null,
  detailsRefreshedAt: null,
  detailsPage: null,
  scopeKey: '',
  usageRangeKey: '',
  authsRangeKey: '',
  authsIndexKey: '',
  authsIncludeCost: false,

  loadUsageStats: createUsageStatsLoader(set, get),

  loadUsageDetails: createUsageDetailsLoader(set, get),

  loadUsageAuths: createCredentialStatsLoader(set, get),

  invalidateUsageAuths: () => {
    // A price change can revalue the same page without changing the usage version.
    authsRequestToken += 1;
    set({
      usageAuths: [],
      keyStats: createEmptyKeyStats(),
      authsLoading: false,
      authsError: null,
      authsRefreshedAt: null,
      authsRangeKey: '',
      authsIndexKey: '',
      authsIncludeCost: false,
    });
  },

  clearUsageStats: () => {
    unsupportedUsageCapabilities = new Set();
    usageRequestToken += 1;
    detailsRequestToken += 1;
    authsRequestToken += 1;
    inFlightUsageRequest = null;
    set({
      usage: null,
      usageMeta: null,
      usageAuths: [],
      keyStats: createEmptyKeyStats(),
      usageDetails: [],
      loading: false,
      authsLoading: false,
      detailsLoading: false,
      error: null,
      authsError: null,
      detailsError: null,
      lastRefreshedAt: null,
      authsRefreshedAt: null,
      detailsRefreshedAt: null,
      detailsPage: null,
      scopeKey: '',
      usageRangeKey: '',
      authsRangeKey: '',
      authsIndexKey: '',
      authsIncludeCost: false,
    });
  },
}));
