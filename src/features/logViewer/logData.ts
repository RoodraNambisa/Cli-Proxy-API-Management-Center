import { useEffect, useState } from 'react';
import { logsApi } from '@/services/api/logs';
import type { LogMessage } from './logMessages';

export function logErrorStatus(error: unknown) {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number(error.status)
    : 0;
}

export function logFailure(error: unknown): LogMessage {
  switch (logErrorStatus(error)) {
    case 401:
    case 403:
      return 'denied';
    case 404:
      return 'missing';
    case 409:
    case 410:
      return 'expired';
    case 429:
      return 'limited';
    default:
      return 'failed';
  }
}

export async function probeLogs(signal: AbortSignal) {
  try {
    const status = await logsApi.status(signal);
    if (
      typeof status?.file_logging_enabled !== 'boolean' ||
      typeof status.live_logs_enabled !== 'boolean' ||
      typeof status.available !== 'boolean' ||
      !['all', 'errors', 'off'].includes(status.mode) ||
      (status.available && !status.groups)
    ) {
      throw new Error('Invalid log status');
    }
    return status;
  } catch (error) {
    if ([404, 405].includes(logErrorStatus(error))) return null;
    throw error;
  }
}

type Read<T> = (signal: AbortSignal) => Promise<T>;

// Only the current read may publish. A different query never renders its predecessor's data.
export function useLogResource<T>(active: boolean, read: Read<T>, revision = 0) {
  const [result, setResult] = useState<{ read: Read<T>; data?: T; error?: LogMessage }>();
  if (result && result.read !== read) setResult(undefined);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    void (async () => {
      try {
        const data = await read(signal);
        if (!signal.aborted) setResult({ read, data });
      } catch (error) {
        if (!signal.aborted) setResult({ read, error: logFailure(error) });
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [active, read, retry, revision]);
  const current = result?.read === read ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: active && (!current || loading),
    refresh: () => setRetry((value) => value + 1),
  };
}

export function logBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const index = bytes ? Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10)) : 0;
  return `${Number((bytes / 1024 ** index).toFixed(2))} ${units[index]}`;
}
