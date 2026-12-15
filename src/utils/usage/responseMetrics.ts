export interface UsageResponseMetrics {
  tps?: number;
  stream?: boolean;
  generate?: boolean;
  ttft_ms?: number;
  first_packet_ms?: number;
}

const positiveNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

// A null from a newer server means explicitly ineligible. Only older
// servers omit the field, in which case use the timing on this row alone.
function readRequestTps(record: Record<string, unknown>): number | undefined {
  const status = (record.execution as { status?: unknown } | null)?.status;
  const tokens = record.tokens as Record<string, unknown> | null;
  if (
    record.failed === true ||
    record.success === false ||
    record.generate === false ||
    record.auxiliary === true ||
    record.image_aggregation ||
    Number(record.status_code ?? record.status) >= 400 ||
    Number(record.upstream_status_code) >= 400 ||
    (status && status !== 'completed') ||
    Number(tokens?.image_output_tokens) > 0 ||
    Number(tokens?.audio_output_tokens) > 0 ||
    /\/(?:images|audio|embeddings|realtime)(?:\/|$)/i.test(String(record.request_path ?? ''))
  )
    return;
  if ('tps' in record) return positiveNumber(record.tps);
  const duration = positiveNumber(record.latency_ms);
  const output = positiveNumber(tokens?.output_tokens);
  const reasoning = tokens?.reasoning_tokens ?? 0;
  if (
    !duration ||
    !output ||
    !Number.isSafeInteger(output) ||
    typeof reasoning !== 'number' ||
    !Number.isSafeInteger(reasoning) ||
    reasoning < 0 ||
    reasoning > output
  )
    return;
  return positiveNumber((output * 1000) / duration);
}

export function normalizeUsageResponseMetrics(
  record: Record<string, unknown>
): UsageResponseMetrics {
  return {
    tps: readRequestTps(record),
    stream: typeof record.stream === 'boolean' ? record.stream : undefined,
    generate: typeof record.generate === 'boolean' ? record.generate : undefined,
    ttft_ms: positiveNumber(record.ttft_ms),
    first_packet_ms: positiveNumber(record.first_packet_ms),
  };
}
