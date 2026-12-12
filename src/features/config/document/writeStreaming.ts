import {
  deleteIfMapEmpty,
  ensureMapInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeStreaming({ doc, values: { streaming }, dirtyFields }: WriteContext) {
  if (dirtyFields.has('streaming.nonstreamKeepaliveInterval')) {
    setIntFromStringInDoc(
      doc,
      ['nonstream-keepalive-interval'],
      streaming.nonstreamKeepaliveInterval
    );
  }

  const keepalive = dirtyFields.has('streaming.keepaliveSeconds');
  const retries = dirtyFields.has('streaming.bootstrapRetries');
  const flush = dirtyFields.has('streaming.enableStreamFlush');
  const interval = dirtyFields.has('streaming.streamFlushIntervalMs');
  const minBytes = dirtyFields.has('streaming.streamFlushMinBytes');
  const trust = dirtyFields.has('streaming.trustUpstreamSSE');
  if (!keepalive && !retries && !flush && !interval && !minBytes && !trust) return;

  ensureMapInDoc(doc, ['streaming']);
  if (keepalive) {
    setIntFromStringInDoc(doc, ['streaming', 'keepalive-seconds'], streaming.keepaliveSeconds);
  }
  if (retries) {
    setIntFromStringInDoc(doc, ['streaming', 'bootstrap-retries'], streaming.bootstrapRetries);
  }
  if (flush) {
    doc.setIn(['streaming', 'enable-stream-flush'], streaming.enableStreamFlush);
    doc.deleteIn(['streaming', 'enableStreamFlush']);
  }
  if (interval) {
    setIntFromStringInDoc(
      doc,
      ['streaming', 'stream-flush-interval-ms'],
      streaming.streamFlushIntervalMs
    );
    doc.deleteIn(['streaming', 'streamFlushIntervalMs']);
    doc.deleteIn(['streaming', 'streamFlushIntervalMS']);
  }
  if (minBytes) {
    setIntFromStringInDoc(
      doc,
      ['streaming', 'stream-flush-min-bytes'],
      streaming.streamFlushMinBytes
    );
    doc.deleteIn(['streaming', 'streamFlushMinBytes']);
  }
  if (trust) {
    doc.setIn(['streaming', 'trust-upstream-sse'], streaming.trustUpstreamSSE);
    doc.deleteIn(['streaming', 'trustUpstreamSSE']);
    doc.deleteIn(['streaming', 'trustUpstreamSse']);
  }
  deleteIfMapEmpty(doc, ['streaming']);
}
