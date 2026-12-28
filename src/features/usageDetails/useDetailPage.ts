import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUsageStatsStore, type UsageDetailsPage } from '@/stores';
import {
  hasUsageSearchFilter,
  missingUsageSearchFilter,
  supportsExecutionFilters,
} from '@/stores/useUsageStatsStore';
import type { UsageDetailsQuery } from '@/types';

type Options = {
  query: UsageDetailsQuery;
  active: boolean;
  pending: boolean;
  onRefresh?: () => void;
};

// A server cursor can skip offsets. Retain only page starts, never previous rows.
type PageStart = {
  offset: number;
  previous?: PageStart;
};

type Read = PageStart & {
  snapshot?: string;
  appendTo?: UsageDetailsPage;
};

type VisiblePage = UsageDetailsPage & { hasMore: boolean };

type Loaded = {
  query: UsageDetailsQuery;
  page: VisiblePage;
  privatePicker?: boolean;
  privateRequestId?: boolean;
  privateClientIp?: boolean;
  previous?: PageStart;
};

type Failure = {
  query: UsageDetailsQuery;
  message: string;
  filterRejected: boolean;
};

// The store merges appendTo's rows but returns the metadata of the latest fragment.
function visiblePage(result: UsageDetailsPage, read: Read, size: number): VisiblePage {
  const offset = read.appendTo?.offset ?? read.offset;
  const overflow = result.details.length > size;
  const details = overflow ? result.details.slice(0, size) : result.details;
  const end = offset + details.length;
  const next = overflow ? end : (result.nextOffset ?? end);
  const valid = Number.isSafeInteger(next) && next > read.offset && next >= end;
  const inferred =
    result.totalMatched == null
      ? result.nextOffset != null
      : Number.isSafeInteger(result.totalMatched) && next < result.totalMatched;
  const hasMore = valid && (overflow || (result.hasMore ?? inferred));

  return {
    ...result,
    details,
    offset,
    limit: size,
    snapshot: read.snapshot ?? result.snapshot,
    nextOffset: hasMore ? next : null,
    hasMore,
  };
}

export function useDetailPage({ query, active, pending, onRefresh }: Options) {
  const { t } = useTranslation();
  const loadUsageDetails = useUsageStatsStore((state) => state.loadUsageDetails);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const request = useRef<AbortController | null>(null);
  const context = useRef<Pick<Options, 'query' | 'onRefresh'> | null>(null);
  const size = query.limit ?? 200;
  const filtersSupported = loaded?.page.executionFiltersSupported === true;
  const upstreamFiltersSupported = loaded?.page.upstreamFiltersSupported === true;
  const websocketFiltersSupported = loaded?.page.websocketFiltersSupported === true;
  const searchSupported = loaded?.page.searchSupported === true;
  const callerFilterSupported = loaded?.page.callerFilterSupported === true;
  const requestIdSupported = loaded?.page.requestIdSupported === true;
  const privateClientIp = !!query.client_ip && (!loaded || loaded.privateClientIp === true);
  const privateRequestId = !!query.request_id && loaded?.privateRequestId === true;
  // Keep the selection visible, but never replay it until all unsupported filters are removed.
  const pathSupported = loaded?.page.requestPathSupported === true;
  const pathUnavailable = !!loaded && !pathSupported && !!query.request_path;
  const executionUnavailable =
    !!loaded &&
    !supportsExecutionFilters(
      query,
      filtersSupported,
      websocketFiltersSupported,
      upstreamFiltersSupported
    );
  const missingSearchFilter =
    (failure?.query === query && failure.filterRejected) ||
    (!!loaded && missingUsageSearchFilter(query, loaded.page, loaded.query));
  const filtersUnavailable = executionUnavailable || pathUnavailable || missingSearchFilter;
  const enabled = active && !pending && !unsupported && !filtersUnavailable;
  const page = !unsupported && !filtersUnavailable && loaded?.query === query ? loaded.page : null;

  // A new refresh callback alone must not cancel or repeat a read.
  useLayoutEffect(() => {
    context.current = enabled ? { query, onRefresh } : null;
    return () => {
      context.current = null;
    };
  }, [enabled, onRefresh, query]);

  const load = useCallback(
    async function read(target: Read) {
      if (context.current?.query !== query) return;
      const { offset, snapshot, appendTo } = target;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setFailure(null);
      try {
        const result = await loadUsageDetails({
          query: {
            ...query,
            ...(privateClientIp ? { private_client_ip: true } : {}),
            ...(privateRequestId ? { private_request_id: true } : {}),
            offset,
            limit: size - (appendTo?.details.length ?? 0),
            ...(snapshot ? { snapshot } : {}),
          },
          appendTo,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const page = visiblePage(result, target, size);
        // Once confirmed for this connection, never resend a picker term in
        // the URL because a later response omitted a capability flag.
        setLoaded((prior) => ({
          query,
          page,
          previous: target.previous,
          privatePicker: prior?.privatePicker || page.sourceHeaderSupported,
          privateClientIp: prior?.privateClientIp || page.clientIpHeaderSupported,
          privateRequestId: prior?.privateRequestId || page.requestIdHeaderSupported,
        }));
      } catch (error) {
        if (controller.signal.aborted) return;
        const status =
          error && typeof error === 'object' && 'status' in error
            ? Number(error.status)
            : undefined;
        const message =
          error instanceof Error ? error.message : typeof error === 'string' ? error : '';
        if (status === 404) {
          setUnsupported(true);
        } else if (snapshot && status === 409 && message === 'usage_detail_snapshot_expired') {
          // Restart without a snapshot, so another conflict cannot trigger a retry loop.
          if (context.current?.onRefresh) context.current.onRefresh();
          else void read({ offset: 0 });
        } else {
          const filtered = hasUsageSearchFilter(query);
          setFailure({
            query,
            message: filtered ? '' : message,
            filterRejected:
              filtered && (error instanceof RangeError || status === 400 || status === 422),
          });
        }
      } finally {
        if (request.current === controller) {
          request.current = null;
          setLoading(false);
        }
      }
    },
    [loadUsageDetails, query, size, privateRequestId, privateClientIp]
  );

  useLayoutEffect(() => {
    if (!enabled) return;
    let disposed = false;
    if (!page) {
      // Skip short-lived mounts, including StrictMode's initial setup and cleanup.
      void Promise.resolve().then(() => {
        if (!disposed && !request.current) void load({ offset: 0 });
      });
    }
    return () => {
      disposed = true;
      if (request.current) {
        request.current.abort();
        request.current = null;
        setLoading(false);
      }
    };
  }, [enabled, load, page]);

  const next = () => {
    if (request.current || !page?.hasMore || page.nextOffset === null) return;
    const contiguous = page.nextOffset === page.offset + page.details.length;
    const appendTo = contiguous && page.details.length < size ? page : undefined;
    void load({
      offset: page.nextOffset,
      snapshot: page.snapshot,
      appendTo,
      previous: appendTo ? loaded?.previous : { offset: page.offset, previous: loaded?.previous },
    });
  };

  const previous = () => {
    if (request.current || !page || !loaded?.previous) return;
    void load({ ...loaded.previous, snapshot: page.snapshot });
  };

  const refresh = () => {
    if (!active || unsupported || filtersUnavailable) return;
    if (onRefresh) onRefresh();
    else if (!pending) void load({ offset: 0 });
  };

  return {
    page,
    capabilitiesKnown: loaded !== null,
    sourceHeaderSupported: loaded?.privatePicker,
    loading,
    unsupported,
    error:
      executionUnavailable || missingSearchFilter
        ? t('detail_desk.filters_unavailable')
        : pathUnavailable
          ? t('usage_stats.request_path_unsupported')
          : failure?.query === query
            ? failure.message || t('usage_stats.loading_error')
            : null,
    pathSupported,
    filtersSupported,
    websocketFiltersSupported,
    upstreamFiltersSupported,
    searchSupported,
    callerFilterSupported,
    requestIdSupported,
    missingSearchFilter,
    filtersUnavailable,
    offset: page?.offset ?? 0,
    next,
    previous,
    refresh,
  };
}
