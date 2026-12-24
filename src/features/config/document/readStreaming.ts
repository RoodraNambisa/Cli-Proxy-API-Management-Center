import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import type { StreamingConfig } from '@/types/visualConfig';
import { asRecord } from './yaml';

// A present null leaves the field empty. Only an absent setting takes the default.
export function readFlushInterval(section: Record<string, unknown> | null, fallback: string) {
  const canonical = section?.['stream-flush-interval-ms'];
  const alias = section?.streamFlushIntervalMs;
  const legacy = section?.streamFlushIntervalMS;
  return canonical === undefined && alias === undefined && legacy === undefined
    ? fallback
    : String(canonical ?? alias ?? legacy ?? '');
}

export function readFlushMinBytes(section: Record<string, unknown> | null, fallback: string) {
  const canonical = section?.['stream-flush-min-bytes'];
  const alias = section?.streamFlushMinBytes;
  return canonical === undefined && alias === undefined
    ? fallback
    : String(canonical ?? alias ?? '');
}

export function readStreaming(parsed: Record<string, unknown>): StreamingConfig {
  const streaming = asRecord(parsed.streaming);
  const defaults = DEFAULT_VISUAL_VALUES.streaming;
  return {
    keepaliveSeconds: String(streaming?.['keepalive-seconds'] ?? ''),
    bootstrapRetries: String(streaming?.['bootstrap-retries'] ?? ''),
    enableStreamFlush: Boolean(streaming?.['enable-stream-flush'] ?? streaming?.enableStreamFlush),
    streamFlushIntervalMs: readFlushInterval(streaming, defaults.streamFlushIntervalMs),
    streamFlushMinBytes: readFlushMinBytes(streaming, defaults.streamFlushMinBytes),
    trustUpstreamSSE: Boolean(
      streaming?.['trust-upstream-sse'] ??
      streaming?.trustUpstreamSSE ??
      streaming?.trustUpstreamSse
    ),
    nonstreamKeepaliveInterval: String(parsed['nonstream-keepalive-interval'] ?? ''),
  };
}
