import { useState, useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { usageApi } from '@/services/api/usage';
import { buildUsageRangeKey } from '@/utils/usage';
import type {
  UsageCostsResponse,
  UsageFailureSummary,
  UsageHealthResponse,
  UsageRatesResponse,
  UsageTokensResponse,
  UsageMeta,
  UsageRangeQuery,
} from '@/types';
import type { UsageQuerySnapshot, UsagePayload, UsageResource } from './usageTypes';
import {
  emptyResource,
  loadingResource,
  errorMessage,
  isAbortError,
  readUsageEnvelope,
  resourceStatusForData,
  type RequestUsageResource,
} from './useUsageRequest';

const HEALTH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function emptyCosts(response: UsageCostsResponse) {
  return (
    Number(response.total?.amount_micros) === 0 &&
    !response.coverage?.estimated &&
    (response.coverage?.calculated_requests ?? response.coverage?.priced_requests ?? 0) === 0 &&
    (response.coverage?.calculated_tokens ?? response.coverage?.priced_tokens ?? 0) === 0 &&
    (response.coverage?.total_tokens ??
      response.total_tokens ??
      response.tokens?.total_tokens ??
      0) === 0 &&
    (response.coverage?.total_requests ?? 0) === 0 &&
    (response.uncalculated_models ?? []).length === 0 &&
    (response.by_model ?? []).length === 0 &&
    (response.by_api ?? []).length === 0 &&
    (response.unpriced_models ?? []).length === 0
  );
}

async function publishReport<T>(
  signal: AbortSignal,
  promise: Promise<UsageResource<T>>,
  setter: Dispatch<SetStateAction<UsageResource<T>>>
) {
  try {
    const result = await promise;
    if (!signal.aborted) setter(result);
  } catch (error: unknown) {
    if (!isAbortError(error) && !signal.aborted) {
      setter({ status: 'error', data: null, error: errorMessage(error) });
    }
  }
}

type ReportState = Pick<UsageResource<never>, 'status' | 'error' | 'data'>;

export function useUsageReports(requestResource: RequestUsageResource) {
  const [summaryResource, setSummaryResource] =
    useState<UsageResource<UsagePayload>>(emptyResource);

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

  const summaryCacheRef = useRef<{
    version: string;
    rangeKey: string;
    data: UsagePayload;
  } | null>(null);

  const clearSummary = useCallback(() => {
    summaryCacheRef.current = null;
  }, []);
  const setReportState = useCallback((state: ReportState) => {
    setSummaryResource(state);
    setFailureResource(state);
    const update = state.status === 'loading' ? loadingResource : state;
    setHealthResource(update);
    setRatesResource(update);
    setTokensResource(update);
    setCostsResource(update);
  }, []);
  const loadSummary = useCallback(
    (range: UsageRangeQuery, meta: UsageMeta, signal: AbortSignal, force: boolean) => {
      const rangeKey = buildUsageRangeKey(range);

      const version = String(meta.version ?? '');
      const cachedSummary = summaryCacheRef.current;
      const canReuseSummary =
        !force &&
        Boolean(version) &&
        cachedSummary?.version === version &&
        cachedSummary.rangeKey === rangeKey;

      return canReuseSummary
        ? Promise.resolve(
            resourceStatusForData(cachedSummary.data, (value) => (value.total_requests ?? 0) === 0)
          )
        : requestResource(
            'summary',
            () => usageApi.getUsageSummary({ ...range, include_sources: false }, { signal }),
            (response) => (readUsageEnvelope(response).total_requests ?? 0) === 0,
            signal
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
              if (!signal.aborted) summaryCacheRef.current = { version, rangeKey, data };
              return { ...result, data };
            }
            return result as UsageResource<UsagePayload>;
          });
    },
    [requestResource]
  );
  const loadReports = useCallback(
    async (
      snapshot: UsageQuerySnapshot,
      meta: UsageMeta,
      signal: AbortSignal,
      force: boolean,
      loadAuths: (range: UsageRangeQuery, signal: AbortSignal) => Promise<void>
    ) => {
      const { range, aggregateBucket, asOf } = snapshot;
      const healthRange = {
        from: new Date(Date.parse(asOf) - HEALTH_WINDOW_MS).toISOString(),
        to: asOf,
      };
      const summaryPromise = loadSummary(range, meta, signal, force);

      const tasks = [
        publishReport(signal, summaryPromise, setSummaryResource),
        loadAuths(range, signal),
        publishReport(
          signal,
          requestResource(
            'failures',
            () => usageApi.getUsageFailureSummary(range, { signal }),
            (response) => !response.failures || Number(response.failures.total) <= 0,
            signal
          ).then((result) =>
            result.data
              ? { ...result, data: result.data.failures ?? null }
              : { status: result.status, data: null, error: result.error }
          ),
          setFailureResource
        ),
        publishReport(
          signal,
          requestResource(
            'health',
            () =>
              usageApi.getUsageHealth(
                { ...healthRange, bucket: '15m', group_by: 'none' },
                { signal }
              ),
            (response) => !(response.items ?? []).some((item) => Number(item.requests) > 0),
            signal
          ),
          setHealthResource
        ),
        publishReport(
          signal,
          requestResource(
            'rates',
            () => usageApi.getUsageRates({ window_minutes: 30, sparkline_minutes: 60 }, { signal }),
            (response) => Number(response.request_count) <= 0 && Number(response.token_count) <= 0,
            signal
          ),
          setRatesResource
        ),
        publishReport(
          signal,
          requestResource(
            'tokens',
            () =>
              usageApi.getUsageTokens(
                { ...range, bucket: aggregateBucket, group_by: 'none' },
                { signal }
              ),
            (response) => Number(response.total_tokens) <= 0,
            signal
          ),
          setTokensResource
        ),
        publishReport(
          signal,
          requestResource(
            'costs',
            () => usageApi.getUsageCosts({ ...range, bucket: aggregateBucket }, { signal }),
            emptyCosts,
            signal
          ),
          setCostsResource
        ),
      ];
      await Promise.all(tasks);
    },
    [loadSummary, requestResource]
  );
  return {
    setReportState,
    setSummaryResource,
    loadReports,
    clearSummary,
    summaryResource,
    healthResource,
    failureResource,
    ratesResource,
    tokensResource,
    costsResource,
  };
}
