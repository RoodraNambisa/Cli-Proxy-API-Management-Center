import { useCallback } from 'react';
import { useLogResource } from '@/features/logViewer/logData';
import { usageApi } from '@/services/api/usage';
import { normalizeUsageDetail } from '@/stores/useUsageStatsStore';
import type { UsageDetailsQuery } from '@/types';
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
const normalizePath = (path?: string) =>
  (path ?? '')
    .trim()
    .replace(/^"+|"+$/g, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '');
export const isTraceableRequestPath = (path?: string) => {
  const value = normalizePath(path);
  return traceablePaths.has(value) || value.startsWith('/v1beta/models/');
};

const WINDOW_MS = 60_000;
const TRACE_LIMIT = 50;

async function traceUsage(line: ParsedLogLine, signal: AbortSignal) {
  const requestId = line.requestId?.trim();
  const time = parseTimestampMs(line.timestamp);
  const path = normalizePath(line.path);
  const model = line.message.match(/\bmodel[=:]\s*"?([\w.\-/]+)/i)?.[1]?.toLowerCase();
  if (!requestId && (!isTraceableRequestPath(path) || !Number.isFinite(time))) {
    return { candidates: [], unverifiedFilter: false };
  }

  const query: UsageDetailsQuery & { request_id?: string } = requestId
    ? { request_id: requestId, image_aggregation_role: 'all', limit: TRACE_LIMIT }
    : {
        request_path: path,
        from: new Date(time - WINDOW_MS).toISOString(),
        to: new Date(time + WINDOW_MS).toISOString(),
        limit: TRACE_LIMIT,
      };
  const response = await usageApi.getUsageDetails(query, { signal });
  const rows = response.items ?? response.details;
  const unverifiedFilter = !!requestId && response.request_id_supported !== true;
  if (!Array.isArray(rows)) return { candidates: [], unverifiedFilter };

  // Older servers can silently ignore request_id. Check the untruncated local ID,
  // including when image deliveries or multiple WS turns share the same ID.
  const candidates = rows
    .slice(0, TRACE_LIMIT)
    .filter(
      (row) =>
        !requestId ||
        (row && typeof row === 'object' && 'request_id' in row && row.request_id === requestId)
    )
    .map(normalizeUsageDetail)
    .flatMap((detail) => {
      const delta =
        Number.isFinite(time) && detail.__timestampMs
          ? Math.abs(time - detail.__timestampMs)
          : null;
      const modelMatched = !!model && model === detail.__modelName?.toLowerCase();
      if (
        !requestId &&
        (normalizePath(detail.request_path) !== path ||
          (line.method && detail.request_method && line.method !== detail.request_method) ||
          (line.authIndex && String(detail.auth_index) !== line.authIndex) ||
          (model && detail.__modelName && !modelMatched) ||
          delta === null ||
          delta > WINDOW_MS)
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
