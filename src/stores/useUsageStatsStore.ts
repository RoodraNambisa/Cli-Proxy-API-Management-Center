import { usageNumber } from '@/utils/usage/records';
import { create, type StoreApi } from 'zustand';
import { assertNotAborted } from '@/services/api/requestSignal';
import { staleConnectionError } from '@/services/api/serverIdentity';
import { usageFilterError } from '@/services/api/usage';
import { usageApi } from '@/services/api';
import { onConnectionChange } from './connectionLifecycle';
import { UsageSession, getErrorMessage, isNotFoundError } from './usageSession';
import {
  buildDetailsPage,
  canAppendDetails,
  hasUsageSearchFilter,
  type UsageDetailsPage,
} from './usageDetailsPage';
import type { UsageAuthSummary, UsageDetailsQuery, UsageMeta, UsageRangeQuery } from '@/types';
import {
  buildUsageRangeKey,
  normalizeAuthIndex,
  type KeyStats,
  type UsageDetail,
} from '@/utils/usage';
import i18n from '@/i18n';

export { normalizeUsageDetail } from '@/utils/usage/detailRow';
export {
  hasUsageSearchFilter,
  missingUsageSearchFilter,
  supportsExecutionFilters,
  type UsageDetailsPage,
} from './usageDetailsPage';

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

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
      success: Math.max(usageNumber(auth.success_count), 0),
      failure: Math.max(usageNumber(auth.failure_count), 0),
    };
  });

  return { bySource: {}, byAuthIndex };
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

type UsageStore = StoreApi<UsageStatsState>;

function createUsageStatsLoader(
  set: UsageStore['setState'],
  get: UsageStore['getState'],
  currentSession: () => UsageSession
): UsageStatsState['loadUsageStats'] {
  return async (options = {}) => {
    const force = options.force === true;
    const staleTimeMs = options.staleTimeMs ?? USAGE_STATS_STALE_TIME_MS;
    const range = options.range;
    const rangeKey = buildUsageRangeKey(range);
    const session = currentSession();
    const state = get();

    assertNotAborted(options.signal);
    if (session.pending?.rangeKey === rangeKey && session.pending.signal === options.signal) {
      await session.pending.promise;
      return;
    }

    const fresh =
      state.usageRangeKey === rangeKey &&
      state.lastRefreshedAt !== null &&
      Date.now() - state.lastRefreshedAt < staleTimeMs;

    if (!force && fresh) {
      // Switching back to cached data supersedes a pending read for another range.
      if (session.pending && session.pending.rangeKey !== rangeKey) {
        session.summary++;
        session.pending = null;
        set({ loading: false, error: null });
      } else if (state.error) {
        set({ error: null });
      }
      return;
    }

    const requestId = (session.summary += 1);
    set({ loading: true, error: null });

    const requestPromise = (async () => {
      try {
        const metaResponse = await session.request(
          'meta',
          () => usageApi.getUsageMeta({ signal: options.signal }),
          options.signal
        );

        if (session !== currentSession() || requestId !== session.summary) return;

        const metaUsage = getUsageEnvelopeData(metaResponse) ?? {};
        if (metaUsage.enabled === false || metaUsage.available === false) {
          set({
            usage: metaUsage,
            usageMeta: metaUsage as UsageMeta,
            usageDetails: [],
            loading: false,
            error: metaUsage.enabled === false ? null : i18n.t('usage_stats.state_unavailable'),
            lastRefreshedAt: Date.now(),
            usageRangeKey: rangeKey,
          });
          return;
        }
        const metaVersion = getUsageVersion(metaUsage);
        const current = get();
        const cachedVersion = getUsageVersion(current.usageMeta ?? current.usage);
        const canReuseSummary =
          !force &&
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
            usageRangeKey: rangeKey,
          });
          return;
        }

        const summaryResponse = await session.request(
          'summary',
          () => usageApi.getUsageSummary(range, { signal: options.signal }),
          options.signal
        );

        if (session !== currentSession() || requestId !== session.summary) return;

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
          usageRangeKey: rangeKey,
        });
      } catch (error: unknown) {
        if (session !== currentSession() || requestId !== session.summary) return;
        if (options.signal?.aborted) {
          set({ loading: false, error: null });
          throw error;
        }
        const message = getErrorMessage(error);
        set({
          loading: false,
          error: message,
        });
        throw new Error(message);
      } finally {
        if (session.pending?.id === requestId) {
          session.pending = null;
        }
      }
    })();

    session.pending = { id: requestId, rangeKey, promise: requestPromise, signal: options.signal };
    await requestPromise;
  };
}

function createUsageDetailsLoader(
  set: UsageStore['setState'],
  get: UsageStore['getState'],
  currentSession: () => UsageSession
): UsageStatsState['loadUsageDetails'] {
  return async (options = {}) => {
    assertNotAborted(options.signal);
    const query = { ...options.query };
    const filtered = hasUsageSearchFilter(query);
    const session = currentSession();
    const state = get();
    // The log viewer can replace the shared page while the usage tab retains its rows.
    const shared = state.detailsPage;
    const candidate =
      options.appendTo ??
      (options.append && shared?.details === state.usageDetails ? shared : null);
    const previous =
      candidate && canAppendDetails(candidate, query, session.origins.get(candidate.details))
        ? candidate
        : undefined;
    const replace =
      !previous &&
      (filtered || (shared && hasUsageSearchFilter(session.origins.get(shared.details) ?? {})));

    const requestId = (session.details += 1);
    set({
      ...(replace ? { usageDetails: [], detailsPage: null, detailsRefreshedAt: null } : {}),
      detailsLoading: true,
      detailsError: null,
    });

    try {
      const response = await session.request(
        'details',
        () => usageApi.getUsageDetails(query, { signal: options.signal }),
        options.signal
      );
      if (session !== currentSession()) throw staleConnectionError();
      // A proxy may return an HTML login page or a null body with HTTP 200.
      // Neither is evidence that a legacy server needs URL-based selectors.
      const hasRows = Array.isArray(response?.items) || Array.isArray(response?.details);
      if (!hasRows && !filtered) throw new Error(i18n.t('usage_stats.loading_error'));
      const nextPage = buildDetailsPage(hasRows ? response : {}, query, previous);

      session.origins.set(nextPage.details, query);
      if (requestId !== session.details) return nextPage;

      set({
        usageDetails: nextPage.details,
        detailsPage: nextPage,
        detailsLoading: false,
        detailsError: null,
        detailsRefreshedAt: Date.now(),
      });
      return nextPage;
    } catch (cause: unknown) {
      if (session !== currentSession()) throw staleConnectionError();
      const error =
        filtered && !options.signal?.aborted
          ? usageFilterError(cause, i18n.t('usage_stats.loading_error'))
          : cause;
      if (requestId !== session.details) {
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
      });
      // Consumers may need to start over after history was cleared or replaced.
      if (filtered || isNotFoundError(error) || query.snapshot) throw error;
      throw new Error(message);
    }
  };
}

function createCredentialStatsLoader(
  set: UsageStore['setState'],
  get: UsageStore['getState'],
  currentSession: () => UsageSession
): UsageStatsState['loadUsageAuths'] {
  return async (options = {}) => {
    const force = options.force === true;
    const staleTimeMs = options.staleTimeMs ?? USAGE_STATS_STALE_TIME_MS;
    const range = options.range;
    const rangeKey = buildUsageRangeKey(range);
    assertNotAborted(options.signal);
    const hasAuthIndexFilter = options.authIndexes !== undefined;
    const normalizedAuthIndexes = normalizeAuthIndexes(options.authIndexes);
    const indexKey = hasAuthIndexFilter ? JSON.stringify([...normalizedAuthIndexes].sort()) : '*';
    const includeCost =
      options.includeCost === true &&
      normalizedAuthIndexes.length > 0 &&
      !range?.from &&
      !range?.to;
    const session = currentSession();
    const state = get();

    const fresh =
      state.authsRangeKey === rangeKey &&
      state.authsIndexKey === indexKey &&
      (!includeCost || state.authsIncludeCost) &&
      state.authsRefreshedAt !== null &&
      Date.now() - state.authsRefreshedAt < staleTimeMs;

    if (!force && fresh) {
      return state.usageAuths;
    }

    const requestId = (session.auths += 1);
    set({
      authsLoading: true,
      authsError: null,
      // Only a successful response can make a new page or cost mode fresh.
      authsRefreshedAt: null,
    });

    if (hasAuthIndexFilter && normalizedAuthIndexes.length === 0) {
      set({
        usageAuths: [],
        keyStats: createEmptyKeyStats(),
        authsLoading: false,
        authsError: null,
        authsRefreshedAt: Date.now(),
        authsRangeKey: rangeKey,
        authsIndexKey: indexKey,
        authsIncludeCost: false,
      });
      return [];
    }

    try {
      const response = await session.request(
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

      if (session !== currentSession()) return [];
      if (requestId !== session.auths) {
        return get().usageAuths;
      }

      set({
        usageAuths,
        keyStats: computeKeyStatsFromAuths(usageAuths),
        authsLoading: false,
        authsError: null,
        authsRefreshedAt: Date.now(),
        authsRangeKey: rangeKey,
        authsIndexKey: indexKey,
        authsIncludeCost: includeCost,
      });
      return usageAuths;
    } catch (error: unknown) {
      if (session !== currentSession()) return [];
      if (requestId !== session.auths) {
        return get().usageAuths;
      }
      if (options.signal?.aborted) {
        set({ authsLoading: false, authsError: null });
        return get().usageAuths;
      }
      const message = getErrorMessage(error);
      set({ authsLoading: false, authsError: message });
      throw new Error(message);
    }
  };
}

function emptyUsage() {
  return {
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
    usageRangeKey: '',
    authsRangeKey: '',
    authsIndexKey: '',
    authsIncludeCost: false,
  };
}

export const useUsageStatsStore = create<UsageStatsState>((set, get) => {
  let session = new UsageSession();
  const current = () => session;
  return {
    ...emptyUsage(),
    loadUsageStats: createUsageStatsLoader(set, get, current),
    loadUsageDetails: createUsageDetailsLoader(set, get, current),
    loadUsageAuths: createCredentialStatsLoader(set, get, current),
    invalidateUsageAuths: () => {
      // A price change can revalue the same page without changing the usage version.
      session.auths += 1;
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
      session = new UsageSession();
      set(emptyUsage());
    },
  };
});

onConnectionChange(() => useUsageStatsStore.getState().clearUsageStats());
