import { useLayoutEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import type { CaptureApi } from './api';
import type { CompareInput, Comparison, Delta } from './compare';
import CompareWorker from './compare.worker?worker&inline';
import { bytes, reason, useMessages, type Message } from './messages';
import { useRead, type Invalidate } from './useRead';
import type { Direction, Part } from '@/domain/requestCapture/types';
import styles from './Capture.module.scss';

type Source = { api: CaptureApi; session: string; record: string; invalidate: Invalidate };
export type Side = { direction: Direction; part?: Part; missing: Message; offset?: number };
type Props = Source & {
  left: Side;
  right: Side;
  format: 'raw' | 'json' | 'diff';
  headers: boolean;
};

function useSlice({ api, session, record, invalidate }: Source, side: Side) {
  const { part, offset: start = 0 } = side;
  const [cursor, setCursor] = useState<{ part?: Part; start: number; offsets: number[] }>();
  const offsets =
    cursor && cursor.part === part && cursor.start === start ? cursor.offsets : [start];
  const offset = offsets[offsets.length - 1];
  const move = (offsets: number[]) => setCursor({ part, start, offsets });
  // The directory is a snapshot. A growing stream can issue a valid next
  // offset beyond the bytes retained when the directory was read.
  const read = useMemo(
    () =>
      part?.id && (part.retained_bytes > offset || offset > start)
        ? async (signal: AbortSignal) => api.part(session, record, part.id, offset, signal)
        : null,
    [api, session, record, part, offset, start]
  );
  const result = useRead(read, invalidate);
  const data = result?.data;
  const next = data?.next_offset;
  const canAdvance = next !== undefined && Number.isSafeInteger(next) && next > offset;
  const truncated = part?.truncated || data?.truncated;
  const omitted = data?.omitted_reason || part?.omitted_reason;
  const complete = data && !part?.processing && !offset && !canAdvance && !truncated && !omitted;
  return {
    ...side,
    offset,
    text: data?.text,
    complete: complete ? data.text : undefined,
    loading: !!read && !result,
    error: result?.error,
    truncated,
    omitted,
    first: offset > 0 ? () => move([0]) : undefined,
    previous: offsets.length > 1 ? () => move(offsets.slice(0, -1)) : undefined,
    next: canAdvance ? () => move([...offsets.slice(-63), next]) : undefined,
  };
}
type Slice = ReturnType<typeof useSlice>;

function useComparison(input: CompareInput | null) {
  const [result, setResult] = useState<{ input: CompareInput; output: Comparison }>();
  useLayoutEffect(() => {
    if (!input) return;
    let disposed = false;
    let worker: Worker | undefined;
    const finish = (output: Comparison) => {
      worker?.terminate();
      if (!disposed) setResult({ input, output });
    };
    // Some installations forbid blob workers. Keep the bounded redacted text usable.
    void Promise.resolve()
      .then(() => {
        if (disposed) return;
        worker = new CompareWorker();
        worker.onmessage = (event: MessageEvent<Comparison>) => finish(event.data);
        worker.onerror = (event) => {
          event.preventDefault();
          finish({ fallback: true });
        };
        worker.onmessageerror = () => finish({ fallback: true });
        worker.postMessage(input);
      })
      .catch(() => finish({ fallback: true }));
    return () => {
      disposed = true;
      worker?.terminate();
    };
  }, [input]);
  return result?.input === input ? result.output : undefined;
}

function Preview({ slice, text, hide }: { slice: Slice; text?: string; hide: boolean }) {
  const t = useMessages();
  const { part, direction, truncated, omitted, loading, error, first, previous, next, offset } =
    slice;
  return (
    <div className={styles.preview}>
      <h4>{t(direction)}</h4>
      {part ? (
        <>
          <small>
            {part.content_type} · {t('retained')} {bytes(part.retained_bytes)} / {t('observed')}{' '}
            {bytes(part.observed_bytes)}
          </small>
          {part.processing && <small>{t('processing')}</small>}
          {truncated && <small className={styles.danger}>{t('truncated')}</small>}
          {omitted && <small className={styles.danger}>{reason(omitted, t)}</small>}
          {!part.retained_bytes && !part.processing && !omitted && <small>{t('emptyPart')}</small>}
          {loading && <small role="status">{t('loading')}</small>}
          {error && <small className={styles.danger}>{t(error)}</small>}
          {(first || next) && (
            <div className={styles.line}>
              <small>
                {t('offset')} {offset} B
              </small>
              {first && (
                <Button variant="ghost" size="sm" onClick={first}>
                  {t('first')}
                </Button>
              )}
              {previous && (
                <Button variant="ghost" size="sm" onClick={previous}>
                  {t('previous')}
                </Button>
              )}
              {next && (
                <Button variant="secondary" size="sm" onClick={next}>
                  {t('more')}
                </Button>
              )}
            </div>
          )}
          {!hide && text !== undefined && (
            <pre className={styles.code} tabIndex={0}>
              {text}
            </pre>
          )}
        </>
      ) : (
        <small>{t(slice.missing)}</small>
      )}
    </div>
  );
}

function DiffRow({ delta }: { delta: Delta }) {
  const t = useMessages();
  return (
    <div className={styles.diffRow}>
      <code>{delta.path}</code>
      {delta.masked ? (
        <small>{t('redacted')}</small>
      ) : (
        <>
          <pre className={delta.before === undefined ? undefined : styles.removed}>
            {delta.before === undefined ? t('absent') : '− ' + delta.before}
          </pre>
          <pre className={delta.after === undefined ? undefined : styles.added}>
            {delta.after === undefined ? t('absent') : '+ ' + delta.after}
          </pre>
        </>
      )}
    </div>
  );
}

export function PartViewer(props: Props) {
  const t = useMessages();
  const left = useSlice(props, props.left);
  const right = useSlice(props, props.right);
  const { format, headers } = props;
  const stream =
    !headers &&
    [left, right].some((side) =>
      /event-stream|ndjson|json-seq/i.test(side.part?.content_type ?? '')
    );
  const plain = [left, right].every((side) => /^text\/plain/i.test(side.part?.content_type ?? ''));
  const busy = left.loading || right.loading;
  const input = useMemo<CompareInput | null>(() => {
    if (busy || format === 'raw' || stream) return null;
    if (left.complete === undefined && right.complete === undefined) return null;
    if (format === 'diff' && (left.complete === undefined || right.complete === undefined))
      return null;
    return { format, headers, plain, left: left.complete, right: right.complete };
  }, [busy, format, stream, headers, plain, left.complete, right.complete]);
  const output = useComparison(input);
  const waiting = !!input && !output;
  const hide = waiting || !!output?.changes;
  return (
    <>
      <div className={styles.compare}>
        <Preview slice={left} text={output?.left ?? left.text} hide={hide} />
        <Preview slice={right} text={output?.right ?? right.text} hide={hide} />
      </div>
      {waiting && <small role="status">{t('loading')}</small>}
      {output?.changes && (
        <div className={styles.differences}>
          {output.changes.length === 0 ? (
            <small>{t('same')}</small>
          ) : (
            output.changes.map((delta) => <DiffRow key={delta.path} delta={delta} />)
          )}
          {output.limited && <small>{t('limitedDiff')}</small>}
        </div>
      )}
      {!busy &&
        !waiting &&
        format !== 'raw' &&
        (stream ? (
          <small>{t('streamText')}</small>
        ) : output?.fallback ? (
          <small>{t('fallback')}</small>
        ) : !input ||
          (left.text !== undefined && left.complete === undefined) ||
          (right.text !== undefined && right.complete === undefined) ? (
          <small>{t('incompletePair')}</small>
        ) : null)}
      <small>{t('safeText')}</small>
    </>
  );
}
