import { useCallback } from 'react';
import { useLogResource } from '@/features/logViewer/logData';
import {
  LOG_USAGE_WINDOW_MS,
  logTps,
  normalizeLogPath,
  readLogUsage,
} from '@/features/logViewer/logUsage';
import { parseTimestampMs } from '@/utils/timestamp';
import type { ParsedLogLine } from './logTypes';

const traceablePaths = new Set([
  '/v1/chat/completions',
  '/v1/messages',
  '/v1/responses',
  '/v1/responses/compact',
  '/v1/alpha/search',
  '/backend-api/codex/alpha/search',
  '/v1/images/generations',
  '/v1/images/edits',
  '/v1/realtime',
]);
export const isTraceableRequestPath = (path?: string) => {
  const value = normalizeLogPath(path);
  return traceablePaths.has(value) || value.startsWith('/v1beta/models/');
};

const TRACE_LIMIT = 50;

async function traceUsage(line: ParsedLogLine, signal: AbortSignal) {
  const requestId = line.requestId?.trim();
  const time = parseTimestampMs(line.timestamp);
  const path = normalizeLogPath(line.path);
  const model = line.message.match(/\bmodel[=:]\s*"?([\w.\-/]+)/i)?.[1]?.toLowerCase();
  if (!requestId && (!isTraceableRequestPath(path) || !Number.isFinite(time))) {
    return { candidates: [], unverifiedFilter: false };
  }

  const { details, unverifiedFilter } = await readLogUsage(
    requestId
      ? { request_id: requestId, image_aggregation_role: 'all', limit: TRACE_LIMIT }
      : {
          request_path: path,
          from: new Date(time - LOG_USAGE_WINDOW_MS).toISOString(),
          to: new Date(time + LOG_USAGE_WINDOW_MS).toISOString(),
          limit: TRACE_LIMIT,
        },
    signal
  );
  const candidates = details
    .flatMap((detail) => {
      const delta =
        Number.isFinite(time) && detail.__timestampMs
          ? Math.abs(time - detail.__timestampMs)
          : null;
      const modelMatched = !!model && model === detail.__modelName?.toLowerCase();
      if (
        !requestId &&
        (normalizeLogPath(detail.request_path) !== path ||
          (line.method && detail.request_method && line.method !== detail.request_method) ||
          (line.authIndex && String(detail.auth_index) !== line.authIndex) ||
          (model && detail.__modelName && !modelMatched) ||
          delta === null ||
          delta > LOG_USAGE_WINDOW_MS)
      )
        return [];
      // Retain only display metadata. No raw sources, sessions, or error bodies.
      return [
        {
          delta,
          modelMatched,
          endpoint: [detail.request_method, detail.request_path].filter(Boolean).join(' '),
          model: detail.__modelName,
          source: detail.source.replace(/^t:/, ''),
          authIndex: detail.auth_index,
          timestamp: detail.timestamp,
          failed: detail.failed,
          status: detail.status_code,
          tps: requestId ? logTps(detail) : undefined,
          attempts: detail.attempt_details,
          attemptCount: detail.execution?.attempts,
        },
      ];
    })
    .sort((a, b) => (a.delta ?? Infinity) - (b.delta ?? Infinity))
    .slice(0, requestId ? TRACE_LIMIT : 5);
  return { candidates, unverifiedFilter };
}

export function useTraceResolver(line: ParsedLogLine) {
  const read = useCallback((signal: AbortSignal) => traceUsage(line, signal), [line]);
  return useLogResource(true, read);
}
