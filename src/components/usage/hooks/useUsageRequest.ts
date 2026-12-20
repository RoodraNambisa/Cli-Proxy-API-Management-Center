import { useCallback, useRef, useLayoutEffect } from 'react';
import { assertNotAborted } from '@/services/api/requestSignal';
import type { UsagePayload, UsageResource, UsageResourceStatus } from './usageTypes';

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

export const emptyResource = <T>(): UsageResource<T> => ({
  status: 'idle',
  data: null,
  error: '',
});

export const loadingResource = <T>(current: UsageResource<T>): UsageResource<T> => ({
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

export const isAbortError = (error: unknown): boolean =>
  Boolean(
    error &&
    typeof error === 'object' &&
    ('code' in error || 'name' in error) &&
    ((error as { code?: unknown }).code === 'ERR_CANCELED' ||
      (error as { name?: unknown }).name === 'AbortError')
  );

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : '';

export const readUsageEnvelope = (response: unknown): UsagePayload => {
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

export const resourceStatusForData = <T>(
  data: T,
  isEmpty: (value: T) => boolean
): UsageResource<T> => ({
  status: isEmpty(data) ? 'empty' : 'ready',
  data,
  error: '',
});

// Cache a missing endpoint only for this connection. A stale request must
// check its abort signal before recording a 404 on a newly selected server.
export function useUsageRequest(connection: string) {
  const unsupportedCapabilitiesRef = useRef(new Set<UsageCapability>());
  useLayoutEffect(() => {
    unsupportedCapabilitiesRef.current.clear();
  }, [connection]);

  return useCallback(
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
}
export type RequestUsageResource = ReturnType<typeof useUsageRequest>;
