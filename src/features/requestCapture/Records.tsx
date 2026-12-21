import { useLayoutEffect, useRef, useState } from 'react';
import { shallow } from 'zustand/shallow';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IconChevronLeft, IconChevronRight } from '@/components/ui/icons';
import { pageSize, type CaptureApi } from './api';
import { Detail, Status, Gaps } from './Detail';
import { time, useMessages, type Message } from './messages';
import type { CaptureOptions } from './options';
import { validRequestId } from '@/domain/requestCapture/settings';
import type { Query, RecordPage, Session, Summary } from '@/domain/requestCapture/types';
import { readCapture, type Invalidate } from './useRead';
import styles from './Capture.module.scss';

type Props = {
  api: CaptureApi;
  session: Session;
  options: CaptureOptions;
  page?: RecordPage;
  query: Query;
  onQuery: (next: Query) => void;
  problem?: Message;
  invalidate: Invalidate;
};

export function Records({
  api,
  session,
  options,
  query,
  page,
  problem,
  onQuery,
  invalidate,
}: Props) {
  const t = useMessages();
  const [id, setId] = useState(query.requestId);
  const [selected, setSelected] = useState<Summary | 'offPage' | 'expired'>();
  const snapshot = typeof selected === 'object' ? selected : undefined;
  const listed = snapshot && page?.items.find((item) => item.id === snapshot.id);
  const missing = !listed && page?.total ? snapshot?.id : undefined;
  const record = listed ?? snapshot;
  if (snapshot && !listed && !missing) setSelected('offPage');
  else if (listed && listed.state !== snapshot?.state) setSelected(listed);

  // Keep one check in flight across page updates, but cancel on a change of
  // selection. A new version can evict a record without changing the first page.
  const check = useRef<{ cancel?: () => void; version?: number }>({});
  useLayoutEffect(() => {
    const active = check.current;
    return () => {
      active.cancel?.();
      check.current = {};
    };
  }, [api, session.id, missing]);
  useLayoutEffect(() => {
    const active = check.current;
    if (!missing || !page || active.cancel || active.version === page.version) return;
    active.cancel = readCapture(
      (signal) => api.directory(session.id, missing, signal),
      invalidate,
      ({ data }) => {
        active.cancel = undefined;
        if (!data) return;
        active.version = page.version;
        setSelected((previous) =>
          typeof previous === 'object' && previous.id === missing && !shallow(previous, data.record)
            ? data.record
            : previous
        );
      }
    );
  }, [api, session, missing, page, invalidate]);

  const deadline = record && api.recordDeadline(session, record);
  useLayoutEffect(() => {
    if (deadline === undefined) return;
    const timer = window.setTimeout(
      () => setSelected('expired'),
      Math.max(0, deadline - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [deadline, record?.id]);

  const invalid = !!id.trim() && !validRequestId(id.trim());
  const change = (patch: Partial<Query>) => {
    setSelected(undefined);
    onQuery({ ...query, offset: 0, ...patch });
  };
  return (
    <div className={styles.frame}>
      <aside className={styles.list}>
        <div className={styles.bar}>
          <strong>
            {t('recent')} {page?.total}
          </strong>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={query.failed}
              onChange={(event) => change({ failed: event.target.checked })}
            />
            {t('failedOnly')}
          </label>
        </div>
        <form
          className={styles.search}
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            if (!invalid) change({ requestId: id.trim() });
          }}
        >
          <Input
            type="search"
            value={id}
            placeholder={t('requestId')}
            aria-label={t('requestId')}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            onChange={(event) => setId(event.target.value)}
          />
          <Button size="sm" variant="secondary" type="submit" disabled={invalid}>
            {t('search')}
          </Button>
        </form>
        {invalid && <small role="alert">{t('invalidId')}</small>}
        {query.requestId && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setId('');
              change({ requestId: '' });
            }}
          >
            {query.requestId} ×
          </Button>
        )}
        <div className={styles.entries}>
          {page?.items.map((row) => (
            <button
              type="button"
              key={row.id}
              className={styles.entry}
              aria-pressed={record?.id === row.id}
              onClick={() => {
                options.loadSessionKeys();
                setSelected(row);
              }}
            >
              <span className={styles.bar}>
                <Status row={row} />
                <small>{time(row.started_at)}</small>
              </span>
              <strong>{row.model || row.path}</strong>
              <small>
                {row.protocol}
                {row.turn !== undefined && ' #' + row.turn} · {row.duration_ms} ms
                {row.attempts > 1 && (
                  <>
                    {' '}
                    · {t('attempt')} {row.attempts}
                  </>
                )}{' '}
                · {row.request_id?.slice(0, 8)}
              </small>
              <Gaps row={row} />
            </button>
          ))}
        </div>
        {page && (query.offset > 0 || page.total > pageSize) && (
          <div className={styles.bar}>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('previousPage')}
              disabled={query.offset === 0}
              onClick={() => change({ offset: Math.max(0, query.offset - pageSize) })}
            >
              <IconChevronLeft size={16} />
            </Button>
            <small>
              {1 + query.offset / pageSize} / {Math.ceil(page.total / pageSize)}
            </small>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('nextPage')}
              disabled={query.offset + pageSize >= page.total}
              onClick={() => change({ offset: query.offset + pageSize })}
            >
              <IconChevronRight size={16} />
            </Button>
          </div>
        )}
      </aside>
      <div className={styles.detail}>
        {record ? (
          <Detail
            key={record.id}
            api={api}
            session={session.id}
            summary={record}
            keyLabels={options.preview?.keys}
            invalidate={invalidate}
            close={() => setSelected(undefined)}
          />
        ) : (
          <div className={styles.empty} role="status">
            {t(
              !page
                ? (problem ?? 'loading')
                : typeof selected === 'string'
                  ? selected
                  : page.items.length
                    ? 'select'
                    : query.requestId
                      ? 'noHistory'
                      : query.failed || !session.running
                        ? 'noMatches'
                        : 'waiting'
            )}
          </div>
        )}
      </div>
    </div>
  );
}
