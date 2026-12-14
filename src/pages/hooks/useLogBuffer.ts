import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { LiveLogEvent } from '@/services/api/liveLogs';
import { parseLiveLogEvent, parseLogLine } from './logParsing';
import type { ParsedLogLine } from './logTypes';

export const MAX_LOG_LINES = 10_000;
export const MAX_LOG_BYTES = 8 * 1024 * 1024;
export const MAX_LINE_BYTES = 64 * 1024;
const BATCH_MS = 100;
const BATCH_LINES = 100;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const scratch = new Uint8Array(MAX_LINE_BYTES);

export type BufferedLine = ParsedLogLine & { bytes: number; serial: number };
type LogBuffer = { lines: BufferedLine[]; bytes: number; clipped: boolean };
const empty: LogBuffer = { lines: [], bytes: 0, clipped: false };

// Limit by encoded bytes before parsing a potentially very large file line.
// Decoding the prefix also releases the original string's backing store.
function measure(text: string) {
  const { read, written } = encoder.encodeInto(text, scratch);
  if (read === text.length) {
    scratch.fill(0, 0, written);
    return { raw: text, bytes: written, clipped: false };
  }
  const prefix = encoder.encodeInto(text, scratch.subarray(0, MAX_LINE_BYTES - 3));
  const raw = decoder.decode(scratch.subarray(0, prefix.written)) + '…';
  scratch.fill(0, 0, written);
  return {
    raw,
    bytes: prefix.written + 3,
    clipped: true,
  };
}

export function fileBatch(raw: string[], firstSerial = 0): LogBuffer {
  const lines: BufferedLine[] = [];
  let bytes = 0;
  let clipped = raw.length > MAX_LOG_LINES;
  for (let index = raw.length - 1; index >= 0 && lines.length < MAX_LOG_LINES; index -= 1) {
    if (typeof raw[index] !== 'string') continue;
    const line = measure(raw[index]);
    if (bytes + line.bytes > MAX_LOG_BYTES) {
      clipped = true;
      break;
    }
    bytes += line.bytes;
    clipped ||= line.clipped;
    lines.push({ ...parseLogLine(line.raw), bytes: line.bytes, serial: firstSerial + index });
  }
  return { lines: lines.reverse(), bytes, clipped };
}

export function appendBatch(current: LogBuffer, batch: LogBuffer): LogBuffer {
  if (!batch.lines.length && !batch.clipped) return current;
  let bytes = current.bytes + batch.bytes;
  let drop = 0;
  while (
    drop < current.lines.length &&
    (bytes > MAX_LOG_BYTES || current.lines.length - drop + batch.lines.length > MAX_LOG_LINES)
  ) {
    bytes -= current.lines[drop++].bytes;
  }
  return {
    lines: (drop ? current.lines.slice(drop) : current.lines).concat(batch.lines),
    bytes,
    clipped: current.clipped || batch.clipped || drop > 0,
  };
}

export function useLogBuffer(receiving: boolean) {
  const [buffer, setBuffer] = useState(empty);
  const serial = useRef(0);
  const pending = useRef<LogBuffer>({ ...empty, lines: [] });
  const timer = useRef<number | undefined>(undefined);
  const take = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const batch = pending.current;
    pending.current = { ...empty, lines: [] };
    return batch;
  }, []);
  const flush = useCallback(() => {
    const batch = take();
    if (batch.lines.length) setBuffer((current) => appendBatch(current, batch));
  }, [take]);
  // The stream cursor has already advanced. Publish its last partial batch on pause.
  useLayoutEffect(() => {
    if (receiving) return flush;
  }, [receiving, flush]);

  const reset = useCallback(() => {
    take();
    setBuffer(empty);
  }, [take]);
  const onLine = useCallback(
    (event: LiveLogEvent) => {
      const parsed = parseLiveLogEvent(event);
      const { bytes, clipped, raw } = measure(parsed.raw);
      const line: ParsedLogLine = clipped
        ? {
            raw,
            level: parsed.level,
            statusCode: parsed.statusCode,
            timestamp: parsed.timestamp?.slice(0, 64),
            requestId:
              parsed.requestId && parsed.requestId.length <= 128 ? parsed.requestId : undefined,
            message: raw,
          }
        : parsed;
      const batch = pending.current;
      batch.lines.push({ ...line, bytes, serial: serial.current++ });
      batch.bytes += bytes;
      batch.clipped ||= clipped;
      if (batch.lines.length >= BATCH_LINES) flush();
      else if (timer.current === undefined) timer.current = window.setTimeout(flush, BATCH_MS);
    },
    [flush]
  );
  const onFile = useCallback((lines: string[], incremental: boolean) => {
    const batch = fileBatch(lines, serial.current);
    serial.current += lines.length;
    setBuffer((current) => (incremental ? appendBatch(current, batch) : batch));
  }, []);

  return { ...buffer, onFile, onLine, reset };
}
