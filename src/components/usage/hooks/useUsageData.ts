import { useState, useCallback, useRef, useLayoutEffect, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore, useUsageStatsStore } from '@/stores';
import { usageApi } from '@/services/api/usage';
import { buildUsageRangeForTimeRange, type UsageTimeRange } from '@/utils/usage';
import type { UsageMeta, UsagePricesResponse } from '@/types';
import type {
  UseUsageDataOptions,
  UseUsageDataReturn,
  UsageQuerySnapshot,
  UsageResource,
} from './usageTypes';
import {
  useUsageRequest,
  errorMessage,
  emptyResource,
  isAbortError,
  readUsageEnvelope,
} from './useUsageRequest';
import { useUsageHistoryActions } from './useUsageHistoryActions';
import { useUsageReports } from './useUsageReports';
import { useUsageAuthPage } from './useUsageAuthPage';
import { useUsagePrices } from './useUsagePrices';
export type * from './usageTypes';

function queryAt(timeRange: UsageTimeRange, asOfMs: number): UsageQuerySnapshot {
  const range = buildUsageRangeForTimeRange(timeRange, asOfMs);
  return {
    range,
    asOf: range.to,
    aggregateBucket: timeRange === '7d' || timeRange === 'all' ? 'day' : 'hour',
  };
}

export function useUsageConnectionKey() {
  return useAuthStore((state) => `${state.connectionGeneration}:${state.apiBase}`);
}

type RefreshUsage = (force: boolean, prices?: UsagePricesResponse) => Promise<void>;

function useUsageLifecycle(
  connection: string,
  refresh: RefreshUsage,
  cancel: () => void,
  reset: () => void,
  onError: (error: unknown) => void
) {
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');

  // Reset before paint when switching servers, even if the new server is offline.
  const previousConnection = useRef(connection);
  useLayoutEffect(() => {
    if (previousConnection.current === connection) return;
    previousConnection.current = connection;
    cancel();
    reset();
  }, [cancel, connection, reset]);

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
      if (!isAbortError(error)) onError(error);
    });

    return cancel;
  }, [cancel, connected, connection, refresh, onError]);

  return loadUsage;
}

export function useUsageData({ timeRange }: UseUsageDataOptions): UseUsageDataReturn {
  const { t } = useTranslation();
  const connection = useUsageConnectionKey();

  const requestResource = useUsageRequest(connection);
  const { stopAuthPage, loadAuths, setAuthResource, authResource, ...authControls } =
    useUsageAuthPage(requestResource);
  const { loadPrices, resetPrices, ...prices } = useUsagePrices(requestResource);
  const {
    loadReports,
    clearSummary,
    setReportState,
    setSummaryResource,
    summaryResource,
    ...reports
  } = useUsageReports(requestResource);

  const [usageMeta, setUsageMeta] = useState<UsageMeta | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);

  const [querySnapshot, setQuerySnapshot] = useState(() => queryAt(timeRange, Date.now()));

  // A details-only refresh advances its own window without reloading every aggregate.
  const [detailsRange, setDetailsRange] = useState(querySnapshot.range);
  const refreshDetails = useCallback(
    () => setDetailsRange(buildUsageRangeForTimeRange(timeRange)),
    [timeRange]
  );

  const requestControllerRef = useRef<AbortController | null>(null);

  const resetReports = useCallback(
    (state: UsageResource<never>) => {
      setReportState(state);
      setAuthResource(state);
    },
    [setReportState, setAuthResource]
  );

  const cancel = useCallback(() => {
    requestControllerRef.current?.abort();
    stopAuthPage();
  }, [stopAuthPage]);

  const reset = useCallback(() => {
    resetPrices();
    clearSummary();
    useUsageStatsStore.getState().invalidateUsageAuths();
    setUsageMeta(null);
    setLastRefreshedAt(null);
    resetReports(emptyResource());
  }, [clearSummary, resetPrices, resetReports]);

  // Fetch prices independently of the statistics switch. All other reports
  // share one timestamp and controller, including the initial credential page.
  const refresh = useCallback(
    async (force: boolean, verifiedPrices?: UsagePricesResponse) => {
      cancel();
      const controller = new AbortController();
      requestControllerRef.current = controller;
      const { signal } = controller;
      const asOfMs = Date.now();
      const snapshot = queryAt(timeRange, asOfMs);
      setQuerySnapshot(snapshot);
      setDetailsRange(snapshot.range);
      resetReports({ status: 'loading', data: null, error: '' });
      const pricesTask = loadPrices(signal, verifiedPrices);
      const result = await requestResource(
        'meta',
        () => usageApi.getUsageMeta({ signal }),
        () => false,
        signal
      );
      if (signal.aborted) return;
      if (result.status === 'error') {
        resetReports({ status: 'error', data: null, error: result.error });
        await pricesTask;
        return;
      }
      if (result.status === 'unsupported') {
        setUsageMeta(null);
        resetReports({ status: 'unsupported', data: null, error: '' });
      } else {
        const meta: UsageMeta = readUsageEnvelope(result.data);
        setUsageMeta(meta);
        if (meta.enabled === false) {
          resetReports({ status: 'disabled', data: null, error: '' });
        } else if (meta.available === false) {
          resetReports({ status: 'error', data: null, error: t('usage_stats.state_unavailable') });
        } else {
          await loadReports(snapshot, meta, signal, force, loadAuths);
        }
      }
      await pricesTask;
      if (!signal.aborted) setLastRefreshedAt(new Date(asOfMs));
    },
    [cancel, loadAuths, loadPrices, loadReports, requestResource, resetReports, t, timeRange]
  );

  const onError = useCallback(
    (error: unknown) => {
      setSummaryResource({ status: 'error', data: null, error: errorMessage(error) });
    },
    [setSummaryResource]
  );
  const loadUsage = useUsageLifecycle(connection, refresh, cancel, reset, onError);
  const actions = useUsageHistoryActions(loadUsage, clearSummary);
  return {
    usage: summaryResource.data,
    usageMeta,
    authUsage: authResource.data ?? [],
    summaryResource,
    authResource,
    ...authControls,
    ...reports,
    ...prices,
    querySnapshot,
    detailsRange,
    refreshDetails,
    loading: summaryResource.status === 'loading',
    authUsageLoading: authResource.status === 'loading',
    error: summaryResource.status === 'error' ? summaryResource.error : '',
    lastRefreshedAt,
    loadUsage,
    ...actions,
  };
}
