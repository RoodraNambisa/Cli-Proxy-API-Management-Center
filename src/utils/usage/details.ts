import type { UsageDetail, UsageDetailWithEndpoint } from './types';
import { isRecord, getApisRecord, visitUsageRecords } from './records';
import { normalizeUsageSourceId } from './sources';
import { parseTimestampMs } from '../timestamp';
import { extractLatencyMs } from './latency';
import { normalizeUsageResponseMetrics } from './responseMetrics';
import { normalizeUsageMedia } from './media';
import { normalizeExecution, normalizeEvidence } from './execution';
import { normalizeUsageFailureDetails } from './failureDetails';
import { normalizeUsageRequestRoute } from './requestRoute';

export function detailAuthIndex(detail: {
  auth_index?: unknown;
  authIndex?: unknown;
  AuthIndex?: unknown;
}): UsageDetail['auth_index'] {
  const index = detail.auth_index ?? detail.authIndex ?? detail.AuthIndex;
  return typeof index === 'string' || typeof index === 'number' ? index : null;
}

const usageDetailsCache = new WeakMap<object, UsageDetail[]>();

const usageDetailsWithEndpointCache = new WeakMap<object, UsageDetailWithEndpoint[]>();

type TimedDetail = UsageDetail & { __timestampMs: number };

function readDetails<T extends UsageDetail>(
  data: unknown,
  cache: WeakMap<object, T[]>,
  project: (detail: TimedDetail, raw: Record<string, unknown>, endpoint: string) => T
): T[] {
  if (!isRecord(data)) return [];
  const cached = cache.get(data);
  if (cached) return cached;
  const apis = getApisRecord(data);
  if (!apis) return [];

  const details: T[] = [];
  const sources = new Map<string, string>();
  visitUsageRecords(apis, (raw, model, endpoint) => {
    const timestamp = raw.timestamp;
    if (typeof timestamp !== 'string') return;
    const timestampMs = parseTimestampMs(timestamp);
    const sourceId = String(raw.source ?? '').trim();
    let source = sources.get(sourceId);
    if (source === undefined) {
      source = normalizeUsageSourceId(sourceId);
      sources.set(sourceId, source);
    }
    const tokens = isRecord(raw.tokens) ? raw.tokens : {};
    const detail: TimedDetail = {
      timestamp,
      source,
      auth_index: detailAuthIndex(raw),
      latency_ms: extractLatencyMs(raw) ?? undefined,
      ...normalizeUsageResponseMetrics(raw),
      ...normalizeUsageMedia(raw),
      ...normalizeExecution(raw),
      ...normalizeEvidence(raw),
      ...normalizeUsageFailureDetails(raw),
      tokens: tokens as unknown as UsageDetail['tokens'],
      failed: raw.failed === true,
      __modelName: model,
      __timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    };
    details.push(project(detail, raw, endpoint));
  });
  cache.set(data, details);
  return details;
}

export function collectUsageDetails(usageData: unknown): UsageDetail[] {
  return readDetails(usageData, usageDetailsCache, (detail) => detail);
}

export function collectUsageDetailsWithEndpoint(usageData: unknown): UsageDetailWithEndpoint[] {
  return readDetails(usageData, usageDetailsWithEndpointCache, (detail, raw, endpoint) => {
    const route = normalizeUsageRequestRoute(raw, endpoint);
    return Object.assign(detail, route, {
      __endpoint: route.request_path
        ? [route.request_method, route.request_path].filter(Boolean).join(' ')
        : endpoint,
      __endpointMethod: route.request_method,
      __endpointPath: route.request_path,
    });
  });
}

/**
 * 从单条明细提取总 tokens
 */
export function extractTotalTokens(detail: unknown): number {
  const record = isRecord(detail) ? detail : null;
  const tokensRaw = record?.tokens;
  const tokens = isRecord(tokensRaw) ? tokensRaw : {};
  if (typeof tokens.total_tokens === 'number') {
    return tokens.total_tokens;
  }
  const inputTokens = typeof tokens.input_tokens === 'number' ? tokens.input_tokens : 0;
  const outputTokens = typeof tokens.output_tokens === 'number' ? tokens.output_tokens : 0;
  const reasoningTokens = typeof tokens.reasoning_tokens === 'number' ? tokens.reasoning_tokens : 0;
  const cachedTokens = Math.max(
    typeof tokens.cached_tokens === 'number' ? Math.max(tokens.cached_tokens, 0) : 0,
    typeof tokens.cache_tokens === 'number' ? Math.max(tokens.cache_tokens, 0) : 0
  );

  return inputTokens + outputTokens + reasoningTokens + cachedTokens;
}
