import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  appendBatch,
  fileBatch,
  MAX_LINE_BYTES,
  MAX_LOG_BYTES,
  MAX_LOG_LINES,
  useLogBuffer,
} from './useLogBuffer';

afterEach(() => vi.useRealTimers());

const event = (cursor: number) => ({
  cursor,
  timestamp: '2026-12-14T11:00:00Z',
  level: 'info',
  message: 'event-' + cursor,
});

test('coalesces up to 100 events or 100 ms and flushes the pending cursor on pause', () => {
  vi.useFakeTimers();
  const { result, rerender } = renderHook((running) => useLogBuffer(running), {
    initialProps: true,
  });
  act(() => {
    for (let i = 1; i < 100; i++) result.current.onLine(event(i));
    vi.advanceTimersByTime(99);
  });
  expect(result.current.lines).toHaveLength(0);
  act(() => result.current.onLine(event(100)));
  expect(result.current.lines).toHaveLength(100);
  act(() => {
    result.current.onLine(event(101));
    vi.advanceTimersByTime(100);
  });
  expect(result.current.lines).toHaveLength(101);
  act(() => result.current.onLine(event(102)));
  rerender(false);
  expect(result.current.lines).toHaveLength(102);
  rerender(true);
  act(() => {
    result.current.onLine(event(103));
    result.current.reset();
    vi.advanceTimersByTime(200);
  });
  expect(result.current.lines).toHaveLength(0);
});

test('trims UTF-8 safely and accounts for every retained byte even on oversized events', () => {
  const body = '📦'.repeat(18000);
  const file = fileBatch([body]);
  expect(file.clipped).toBe(true);
  expect(file.lines[0].raw).toMatch(/📦…$/u);
  expect(file.bytes).toBeLessThanOrEqual(MAX_LINE_BYTES);
  expect(new TextEncoder().encode(file.lines[0].raw).length).toBe(file.bytes);
  const { result } = renderHook(() => useLogBuffer(true));
  act(() => {
    for (let i = 1; i <= 200; i++) {
      result.current.onLine({
        ...event(i),
        status: 502,
        request_id: 'local-' + i,
        response_body: body,
      });
    }
  });
  const { bytes, clipped, lines } = result.current;
  expect(clipped).toBe(true);
  expect(bytes).toBeLessThanOrEqual(MAX_LOG_BYTES);
  expect(lines.reduce((sum, line) => sum + line.bytes, 0)).toBe(bytes);
  expect(lines[lines.length - 1]).toMatchObject({ statusCode: 502, requestId: 'local-200' });
  expect(lines[lines.length - 1].responseBody).toBeUndefined();
});

test('evicts oldest entries on count and byte limits without merging identical messages', () => {
  const batch = fileBatch(Array.from({ length: MAX_LOG_LINES + 20 }, () => 'duplicate'));
  const updated = appendBatch(batch, fileBatch(['duplicate', 'latest'], MAX_LOG_LINES + 20));
  expect(updated.clipped).toBe(true);
  expect(updated.lines.length).toBe(MAX_LOG_LINES);
  expect(updated.lines[0].serial).toBe(22);
  expect(updated.lines[MAX_LOG_LINES - 1].raw).toBe('latest');
  const raw = 'x'.repeat(MAX_LINE_BYTES);
  const large = fileBatch(Array(140).fill(raw));
  expect(large.bytes).toBe(MAX_LOG_BYTES);
  expect(large.lines.length).toBe(MAX_LOG_BYTES / MAX_LINE_BYTES);
});
