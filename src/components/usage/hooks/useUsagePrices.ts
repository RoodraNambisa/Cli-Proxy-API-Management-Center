import { useState, useCallback, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { usageApi } from '@/services/api/usage';
import type { UsagePricesResponse } from '@/types';
import { useUsageStatsStore } from '@/stores';
import {
  effectiveUsageModelPrices,
  loadModelPrices,
  normalizeUsagePrices,
  sameModelPrices,
} from '@/utils/usage';
import {
  emptyResource,
  loadingResource,
  errorMessage,
  isAbortError,
  type RequestUsageResource,
} from './useUsageRequest';
import type { UsageResource } from './usageTypes';

const hasLegacyPrices = (): boolean => Object.keys(loadModelPrices()).length > 0;

export function useUsagePrices(requestResource: RequestUsageResource) {
  const { t } = useTranslation();

  const [pricesResource, setPricesResource] =
    useState<UsageResource<UsagePricesResponse>>(emptyResource);

  const [legacyPriceImportAvailable, setLegacyPriceImportAvailable] = useState(false);

  const lastPricesRef = useRef<UsagePricesResponse | null>(null);

  const resetPrices = useCallback(() => {
    lastPricesRef.current = null;
    setPricesResource(emptyResource());
    setLegacyPriceImportAvailable(false);
  }, []);
  const loadPrices = useCallback(
    (signal: AbortSignal, verifiedPrices?: UsagePricesResponse) => {
      setPricesResource(loadingResource);

      return requestResource(
        'prices',
        async () => {
          const prices = normalizeUsagePrices(
            verifiedPrices ?? (await usageApi.getUsagePrices({ signal }))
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
        signal
      )
        .then((pricesResult) => {
          if (signal.aborted) return;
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
          if (!isAbortError(error) && !signal.aborted) {
            setPricesResource({ status: 'error', data: null, error: errorMessage(error) });
          }
        });
    },
    [requestResource, t]
  );

  // Keep the response separate so edits and imports only touch custom prices.
  const modelPrices = useMemo(
    () => effectiveUsageModelPrices(pricesResource.data),
    [pricesResource.data]
  );

  return { loadPrices, resetPrices, pricesResource, modelPrices, legacyPriceImportAvailable };
}
