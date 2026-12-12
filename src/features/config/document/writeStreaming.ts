import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeStreaming({ doc, values }: WriteContext) {
  const keepaliveSeconds =
    typeof values.streaming?.keepaliveSeconds === 'string' ? values.streaming.keepaliveSeconds : '';
  const bootstrapRetries =
    typeof values.streaming?.bootstrapRetries === 'string' ? values.streaming.bootstrapRetries : '';
  const streamFlushIntervalMs =
    typeof values.streaming?.streamFlushIntervalMs === 'string'
      ? values.streaming.streamFlushIntervalMs
      : '';
  const streamFlushMinBytes =
    typeof values.streaming?.streamFlushMinBytes === 'string'
      ? values.streaming.streamFlushMinBytes
      : '';
  const nonstreamKeepaliveInterval =
    typeof values.streaming?.nonstreamKeepaliveInterval === 'string'
      ? values.streaming.nonstreamKeepaliveInterval
      : '';
  const streamingDefaults = DEFAULT_VISUAL_VALUES.streaming;

  const streamingDefined =
    docHas(doc, ['streaming']) ||
    keepaliveSeconds.trim() ||
    bootstrapRetries.trim() ||
    values.streaming.enableStreamFlush !== streamingDefaults.enableStreamFlush ||
    streamFlushIntervalMs !== streamingDefaults.streamFlushIntervalMs ||
    streamFlushMinBytes !== streamingDefaults.streamFlushMinBytes ||
    values.streaming.trustUpstreamSSE !== streamingDefaults.trustUpstreamSSE;
  if (streamingDefined) {
    ensureMapInDoc(doc, ['streaming']);
    setIntFromStringInDoc(doc, ['streaming', 'keepalive-seconds'], keepaliveSeconds);
    setIntFromStringInDoc(doc, ['streaming', 'bootstrap-retries'], bootstrapRetries);
    setBooleanInDoc(doc, ['streaming', 'enable-stream-flush'], values.streaming.enableStreamFlush);
    setIntFromStringInDoc(doc, ['streaming', 'stream-flush-interval-ms'], streamFlushIntervalMs);
    setIntFromStringInDoc(doc, ['streaming', 'stream-flush-min-bytes'], streamFlushMinBytes);
    setBooleanInDoc(doc, ['streaming', 'trust-upstream-sse'], values.streaming.trustUpstreamSSE);
    deleteIfMapEmpty(doc, ['streaming']);
  }

  setIntFromStringInDoc(doc, ['nonstream-keepalive-interval'], nonstreamKeepaliveInterval);
}
