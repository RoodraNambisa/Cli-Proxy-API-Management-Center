import { usageApi } from '@/services/api/usage';
import { normalizeUsageDetail } from '@/stores/useUsageStatsStore';
import type { UsageDetailsQuery } from '@/types';
import type { UsageDetail } from '@/utils/usage';

export const LOG_USAGE_WINDOW_MS = 60_000;

export const normalizeLogPath = (path?: string) =>
  (path ?? '')
    .trim()
    .replace(/^"+|"+$/g, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '');

export function logTps(detail: UsageDetail) {
  return detail.failed || detail.image_aggregation ? undefined : detail.tps;
}

export async function readLogUsage(
  query: UsageDetailsQuery & { request_id?: string; limit: number },
  signal: AbortSignal
) {
  const { request_id: requestId, limit } = query;
  const response = await usageApi.getUsageDetails(query, { signal });
  const raw = response.items ?? response.details;
  const rows = Array.isArray(raw) ? raw : [];
  // Older servers may ignore the filter. Compare the full local ID before
  // normalization can truncate it. Neither upstream nor client IDs qualify.
  const details = rows
    .slice(0, limit)
    .filter(
      (row) =>
        !requestId ||
        (row && typeof row === 'object' && 'request_id' in row && row.request_id === requestId)
    )
    .map(normalizeUsageDetail);
  const total = response.total ?? response.total_matched;
  // A terminal page can still include an end offset. Without pagination
  // metadata a full page cannot establish uniqueness.
  const unknownEnd =
    response.has_more == null &&
    total == null &&
    (!!response.next_offset || rows.length >= (response.limit || limit));
  return {
    details,
    unverifiedFilter: !!requestId && response.request_id_supported !== true,
    incomplete:
      rows.length > limit ||
      !!response.offset ||
      !!response.has_more ||
      (total ?? 0) > rows.length ||
      unknownEnd,
  };
}
