import { usageNumber } from '@/utils/usage/records';
import {
  normalizeEvidence,
  normalizeExecution,
  normalizeModalities,
} from '@/utils/usage/execution';
import { parseTimestampMs } from '@/utils/timestamp';
import { normalizeUsageResponseMetrics } from '@/utils/usage/responseMetrics';
import { normalizeUsageMedia } from '@/utils/usage/media';
import { normalizeUsageFailureDetails } from '@/utils/usage/failureDetails';
import { normalizeUsageRequestRoute } from '@/utils/usage/requestRoute';
import { extractLatencyMs } from './latency';
import { normalizeUsageSourceId } from './sources';
import { normalizeClientIp } from './clientIp';
import type { UsageDetail } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const normalizeTokenNumber = (value: unknown): number => Math.max(0, usageNumber(value));

export const normalizeUsageDetail = (detail: unknown, _index: number): UsageDetail => {
  const record = isRecord(detail) ? detail : {};
  const tokensRecord = isRecord(record.tokens) ? record.tokens : {};
  const total = tokensRecord.total_tokens;
  const totalTokens = typeof total === 'string' && total.trim() ? Number(total) : total;
  const sourceFilterValue =
    typeof record.source === 'string'
      ? record.source.trim()
      : record.source === null || record.source === undefined
        ? ''
        : String(record.source).trim();
  const timestamp =
    typeof record.timestamp === 'string'
      ? record.timestamp
      : typeof record.created_at === 'string'
        ? record.created_at
        : typeof record.time === 'string'
          ? record.time
          : '';
  const timestampMs = timestamp ? parseTimestampMs(timestamp) : 0;
  const modelName =
    typeof record.model === 'string'
      ? record.model
      : typeof record.model_name === 'string'
        ? record.model_name
        : typeof record.__modelName === 'string'
          ? record.__modelName
          : '';
  const endpoint =
    typeof record.api === 'string'
      ? record.api
      : typeof record.endpoint === 'string'
        ? record.endpoint
        : typeof record.__endpoint === 'string'
          ? record.__endpoint
          : '';
  const route = normalizeUsageRequestRoute(record, endpoint);
  const latencyMs = extractLatencyMs(record);
  const statusCode = usageNumber(record.status ?? record.status_code);
  const failed =
    record.failed === true ||
    record.success === false ||
    (Number.isFinite(statusCode) && statusCode >= 400);

  return {
    timestamp,
    source: normalizeUsageSourceId(sourceFilterValue),
    auth_index: (record.auth_index ?? record.authIndex ?? record.AuthIndex ?? null) as
      | string
      | number
      | null,
    client_ip: normalizeClientIp(record.client_ip),
    latency_ms: latencyMs ?? undefined,
    ...normalizeUsageResponseMetrics(record),
    ...normalizeUsageMedia(record),
    ...normalizeUsageFailureDetails(record),
    ...route,
    tokens: {
      ...normalizeModalities(tokensRecord),
      input_tokens: normalizeTokenNumber(tokensRecord.input_tokens),
      output_tokens: normalizeTokenNumber(tokensRecord.output_tokens),
      reasoning_tokens: normalizeTokenNumber(tokensRecord.reasoning_tokens),
      cached_tokens: Math.max(
        normalizeTokenNumber(tokensRecord.cached_tokens),
        normalizeTokenNumber(tokensRecord.cache_tokens)
      ),
      cache_tokens: normalizeTokenNumber(tokensRecord.cache_tokens),
      cache_creation_tokens: normalizeTokenNumber(
        tokensRecord.cache_creation_tokens ?? tokensRecord.cacheCreationTokens
      ),
      ...(typeof totalTokens === 'number' && Number.isSafeInteger(totalTokens) && totalTokens >= 0
        ? { total_tokens: totalTokens }
        : {}),
    },
    failed,
    ...normalizeExecution(record),
    ...normalizeEvidence(record),
    // A display-only label cannot be sent back as an exact historical source.
    __sourceFilterValue: record.source_masked === true ? undefined : sourceFilterValue || undefined,
    __modelName: modelName || undefined,
    __timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    __endpoint: route.request_path
      ? [route.request_method, route.request_path].filter(Boolean).join(' ')
      : endpoint,
    __endpointMethod: route.request_method,
    __endpointPath: route.request_path,
  } as UsageDetail;
};
