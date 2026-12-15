import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { validRequestId } from '@/features/requestCapture/settings';
import type { Summary } from '@/features/requestCapture/types';
import type { RequestLogItem } from '@/services/api/logs';
import { parseTimestampMs } from '@/utils/timestamp';
import { formatTps } from '@/utils/usage/throughput';
import { logCredentialIndex } from './logCredentials';
import { useLogResource } from './logData';
import { LOG_USAGE_WINDOW_MS, logTps, normalizeLogPath, readLogUsage } from './logUsage';

export function LogTps({
  tps,
  className,
  inline,
}: {
  tps?: number;
  className?: string;
  inline?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const value = formatTps(tps, i18n.language);
  if (value === '—') return null;
  return (
    <>
      {inline && ' · '}
      <span className={className} title={t('throughput.hint')}>
        {t('throughput.tps')} {value}
      </span>
    </>
  );
}

async function readRequestTps(requestId: string, signal: AbortSignal) {
  // Let a discarded StrictMode mount cancel before dispatching the lookup.
  await Promise.resolve();
  if (signal.aborted) return;
  const { details, incomplete } = await readLogUsage(
    { request_id: requestId, image_aggregation_role: 'all', limit: 2 },
    signal
  );
  // Count every match, including failures and rows with no TPS. A single
  // usable number does not identify a turn in a multi-turn request.
  if (incomplete || details.length !== 1) return;
  const [detail] = details;
  return {
    tps: logTps(detail),
    path: normalizeLogPath(detail.request_path),
    method: detail.request_method,
    model: detail.__modelName,
    status: detail.status_code,
    index: logCredentialIndex(detail.auth_index),
    timestamp: detail.__timestampMs,
    latency: detail.latency_ms,
  };
}

export function RequestTps({ request }: { request: RequestLogItem | Summary }) {
  const { request_id: requestId, path, model, status } = request;
  const captured = 'state' in request;
  const eligible =
    typeof requestId === 'string' &&
    validRequestId(requestId) &&
    /[a-z0-9]/i.test(requestId) &&
    (!status || status < 400) &&
    (captured
      ? request.state === 'completed' && request.turn === undefined
      : request.kind === 'request');
  const read = useCallback((signal: AbortSignal) => readRequestTps(requestId, signal), [requestId]);
  const { data } = useLogResource(eligible, read);
  if (!eligible || !data) return null;

  // A legacy short ID can recur. Reject contradictory metadata, never use
  // the path, timestamp or credential to find a substitute request.
  const index = logCredentialIndex(request.auth_index);
  const time = parseTimestampMs(captured ? request.started_at : request.timestamp);
  if (
    (path && data.path && normalizeLogPath(path) !== data.path) ||
    (captured && request.method && data.method && request.method.toUpperCase() !== data.method) ||
    (model && data.model && model !== data.model) ||
    (status && data.status && status !== data.status) ||
    (index && data.index && index !== data.index) ||
    (data.timestamp && Math.abs(time - data.timestamp) > LOG_USAGE_WINDOW_MS + (data.latency ?? 0))
  )
    return null;
  return <LogTps tps={data.tps} inline />;
}
