import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { BufferedLine } from './useLogBuffer';

const WINDOW_LINES = 120;
const OVERSCAN = 32;

export const isNearBottom = (node: HTMLDivElement | null) =>
  !node || node.scrollHeight - node.scrollTop - node.clientHeight <= 24;

function rowAt(offsets: number[], top: number) {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (offsets[mid] <= top) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Measure only mounted rows. Unknown heights are estimated until they enter the
// window. Keep the first visible row anchored when a preceding height changes.
export function useLogScroller(lines: BufferedLine[], raw: boolean, active: boolean) {
  const logViewerRef = useRef<HTMLDivElement | null>(null);
  const measured = useRef(new WeakMap<BufferedLine, number>());
  const metrics = useRef({ offsets: [0], width: 0, raw, lines });
  const anchor = useRef<{ line: BufferedLine; within: number } | null>(null);
  const [view, setView] = useState({ first: -1, above: 0, below: 0 });
  const lastWindow = Math.max(0, lines.length - WINDOW_LINES);
  const first = view.first < 0 ? lastWindow : Math.min(lastWindow, view.first);
  const end = Math.min(lines.length, first + WINDOW_LINES);

  const update = useCallback(
    (measure: boolean) => {
      const node = logViewerRef.current;
      if (!active || !node || !lines.length) return;
      const previous = metrics.current;
      const resized = previous.width !== node.clientWidth;
      if (resized) measured.current = new WeakMap();
      let dirty =
        resized ||
        previous.lines !== lines ||
        previous.raw !== raw ||
        previous.offsets.length !== lines.length + 1;
      if (measure && !raw) {
        node.querySelectorAll<HTMLElement>('[data-log-index]').forEach((row) => {
          const line = lines[Number(row.dataset.logIndex)];
          const height = row.offsetHeight;
          if (line && height && measured.current.get(line) !== height) {
            measured.current.set(line, height);
            dirty = true;
          }
        });
      }
      if (dirty) {
        const offsets = new Array<number>(lines.length + 1);
        offsets[0] = 0;
        const estimate = node.clientWidth < 650 ? 74 : 42;
        for (let i = 0; i < lines.length; i++) {
          offsets[i + 1] =
            offsets[i] + (raw ? 18.75 : (measured.current.get(lines[i]) ?? estimate));
        }
        metrics.current = { lines, offsets, width: node.clientWidth, raw };
      }
      const { offsets } = metrics.current;
      let index = rowAt(offsets, node.scrollTop);
      if (!measure) {
        anchor.current =
          isNearBottom(node) || !lines[index]
            ? null
            : { line: lines[index], within: node.scrollTop - offsets[index] };
      } else if (anchor.current && dirty) {
        const found = lines.indexOf(anchor.current.line);
        if (found >= 0) {
          index = found;
          node.scrollTop = offsets[found] + anchor.current.within;
        } else {
          anchor.current = null;
        }
      }
      const start = anchor.current
        ? Math.min(lastWindow, Math.max(0, index - OVERSCAN))
        : lastWindow;
      const above = offsets[start];
      const below = offsets[lines.length] - offsets[Math.min(lines.length, start + WINDOW_LINES)];
      const nextFirst = anchor.current ? start : -1;
      setView((prev) =>
        prev.first === nextFirst && prev.above === above && prev.below === below
          ? prev
          : { first: nextFirst, above, below }
      );
      if (measure && !anchor.current) node.scrollTop = node.scrollHeight;
    },
    [lines, raw, active, lastWindow]
  );

  useLayoutEffect(() => {
    const node = logViewerRef.current;
    if (!node) {
      // Clearing the display must also release the previous search results.
      metrics.current = { lines: [], offsets: [0], width: 0, raw: false };
      anchor.current = null;
      return;
    }
    if (!active) return;
    update(true);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => update(true));
    observer.observe(node);
    const rows = node.firstElementChild;
    if (rows) observer.observe(rows);
    return () => observer.disconnect();
  }, [active, update, first, end, view]);

  return {
    logViewerRef,
    first,
    visibleLines: lines.slice(first, end),
    padding: { paddingTop: view.above, paddingBottom: view.below },
    handleLogScroll: () => update(false),
  };
}
