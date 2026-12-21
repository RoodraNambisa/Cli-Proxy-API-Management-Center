import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconCopy, IconDownload, IconRefreshCw, IconX } from '@/components/ui/icons';
import { RequestTps } from '@/features/logViewer/LogTps';
import { copyToClipboard } from '@/utils/clipboard';
import { downloadBlob } from '@/utils/download';
import { statusOf, type CaptureApi } from './api';
import { bytes, reason, useMessages, type Message } from './messages';
import { selectedKeyLabels, useCredentialLabels } from './options';
import { PartViewer, type Side } from './PartViewer';
import { partKind } from '@/domain/requestCapture/settings';
import { issue } from './useCapture';
import { useRead, type Invalidate } from './useRead';
import {
  directions,
  type Attempt,
  type CaptureEvent,
  type Direction,
  type Directory,
  type Section,
  type Summary,
} from '@/domain/requestCapture/types';
import styles from './Capture.module.scss';

export function Status({ row }: { row: Summary }) {
  const t = useMessages();
  const tone =
    row.state === 'failed' || row.status >= 400
      ? styles.removed
      : row.state === 'completed'
        ? styles.added
        : '';
  return (
    <span className={styles.badge + ' ' + tone}>
      {row.status || ''} {t(row.state)}
    </span>
  );
}

export function Gaps({ row }: { row: Summary }) {
  const t = useMessages();
  const messages = [
    row.processing && t('processing'),
    row.truncated && t('truncated'),
    row.omitted_reason && reason(row.omitted_reason, t),
  ].filter(Boolean);
  return messages.length ? <small className={styles.danger}>{messages.join(' · ')}</small> : null;
}

type Source = { api: CaptureApi; session: string; invalidate: Invalidate };
type Labels = ReadonlyMap<string, string>;
type DetailProps = Source & { summary: Summary; keyLabels?: Labels; close: () => void };

export function Detail({ api, session, summary, keyLabels, invalidate, close }: DetailProps) {
  const t = useMessages();
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState<Message>();
  const [downloading, setDownloading] = useState(false);
  const download = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => download.current?.abort(), []);

  const { id, request_id } = summary;
  const read = useMemo(
    () => (signal: AbortSignal) => api.directory(session, id, signal),
    [api, session, id]
  );
  const result = useRead(read, invalidate, revision);
  const directory = result?.data;
  const authIndex = summary.auth_index || directory?.record.auth_index;
  // Resolve the summary and all sends together once the directory has settled.
  const indexes = useMemo(
    () => (result ? [authIndex, ...(directory?.attempts.map((item) => item.auth_index) ?? [])] : []),
    [authIndex, directory, result]
  );
  const credentials = useCredentialLabels(indexes, api);
  const keyRefs = api.settings()?.filters.key_refs;
  const showCounts = summary.attempts !== 1 || summary.sends !== 1;
  const copy = async () =>
    setFeedback((await copyToClipboard(request_id)) ? 'copied' : 'copyFailed');
  const cancelDownload = () => {
    download.current?.abort();
    download.current = null;
    setDownloading(false);
  };
  const save = async () => {
    if (download.current) return;
    const controller = new AbortController();
    download.current = controller;
    setDownloading(true);
    setFeedback(undefined);
    try {
      const blob = await api.export(session, id, controller.signal);
      if (!controller.signal.aborted) downloadBlob({ filename: 'cpa-capture-redacted.json', blob });
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = statusOf(error);
      if ([401, 403, 404, 409, 410].includes(status)) invalidate(status);
      else setFeedback(status && status < 500 ? issue(status) : 'exportInterrupted');
    } finally {
      // A cancelled adapter may settle after a new export has already started.
      if (download.current === controller) {
        download.current = null;
        if (!controller.signal.aborted) setDownloading(false);
      }
    }
  };

  return (
    <>
      <div className={styles.bar}>
        <div className={styles.line}>
          <h3>
            {summary.method} {summary.path}
          </h3>
          <Status row={summary} />
        </div>
        <div className={styles.line}>
          <Button
            size="sm"
            variant="secondary"
            onClick={downloading ? cancelDownload : save}
            disabled={!directory && !downloading}
          >
            {downloading ? <IconX size={15} /> : <IconDownload size={15} />}{' '}
            {t(downloading ? 'cancelExport' : 'download')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('refreshDetail')}
            title={t('refreshDetail')}
            onClick={() => setRevision((v) => v + 1)}
          >
            <IconRefreshCw size={15} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('close')}
            title={t('close')}
            onClick={close}
          >
            <IconX size={15} />
          </Button>
        </div>
      </div>
      <div className={styles.line}>
        <code>{request_id}</code>
        {request_id && (
          <Button size="sm" variant="ghost" aria-label={t('copy')} title={t('copy')} onClick={copy}>
            <IconCopy size={14} />
          </Button>
        )}
        <small>
          {summary.model} · {summary.protocol}
          {summary.turn !== undefined && ' #' + summary.turn} · {summary.duration_ms} ms ·{' '}
          {bytes(summary.bytes)}
          <RequestTps request={{ ...summary, auth_index: authIndex }} />
        </small>
      </div>
      {!!keyRefs?.length && (
        <small>
          {t('keyFilter')} {Array.from(selectedKeyLabels(keyRefs, keyLabels).values()).join(', ')}
        </small>
      )}
      {authIndex &&
        credentials.has(authIndex) &&
        (showCounts || !directory?.attempts.some((item) => item.auth_index === authIndex)) && (
          <small>
            {t('credential_refs')} {credentials.get(authIndex)}
          </small>
        )}
      {showCounts && (
        <small>
          {t('attempt')} {summary.attempts} · {t('send')} {summary.sends}
        </small>
      )}
      <Gaps row={summary} />
      {summary.error && <div className={styles.warning}>{summary.error}</div>}
      {feedback && <small role="status">{t(feedback)}</small>}
      {directory ? (
        <Content
          api={api}
          session={session}
          invalidate={invalidate}
          directory={directory}
          credentials={credentials}
          updated={
            directory.record.state !== summary.state ||
            directory.record.processing !== summary.processing ||
            directory.record.bytes !== summary.bytes
          }
        />
      ) : (
        <p role="status">{t(result?.error ?? 'loading')}</p>
      )}
    </>
  );
}

type Choice = { send: number; attempt?: Attempt };
type Tab = 'request' | 'response';
type Format = 'diff' | 'raw' | 'json' | 'events';

function attemptsFor(directory: Directory) {
  // Never infer an upstream send from an attempt's position. A summary may
  // have been dropped while its retained part still carries a send number.
  const choices: Choice[] = directory.attempts.map((attempt) => ({ send: attempt.send, attempt }));
  for (const { send } of directory.parts) {
    if (send > 0 && !choices.some((choice) => choice.send === send)) choices.push({ send });
  }
  return choices;
}

function AttemptLabel({ choice, credentials }: { choice: Choice; credentials: Labels }) {
  const t = useMessages();
  const { send, attempt } = choice;
  return (
    <>
      <span className={styles.bar}>
        <strong>
          {attempt && (
            <>
              {t('attempt')} {attempt.number} ·{' '}
            </>
          )}
          {send ? t(attempt?.control ? 'control' : 'send') + ' ' + send : t('notSent')}
        </strong>
        {!!attempt?.status && (
          <span
            className={styles.badge + ' ' + (attempt.status >= 400 ? styles.removed : styles.added)}
          >
            {attempt.status}
          </span>
        )}
      </span>
      {attempt && (
        <>
          <small>
            {[
              attempt.provider,
              credentials.get(attempt.auth_index),
              attempt.model,
              attempt.transport,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
          <small>
            {attempt.duration_ms} ms
            {attempt.first_byte_ms != null && (
              <>
                {' '}
                · {t('firstByte')} {attempt.first_byte_ms} ms
              </>
            )}
            {attempt.outcome && ' · ' + t(attempt.outcome as Message)}
          </small>
        </>
      )}
    </>
  );
}

const Content = memo(function Content({
  api,
  session,
  invalidate,
  directory,
  credentials,
  updated,
}: Source & { directory: Directory; credentials: Labels; updated: boolean }) {
  const t = useMessages();
  const { record, parts, events } = directory;
  const choices = useMemo(() => attemptsFor(directory), [directory]);
  const primary = choices.filter((choice) => !choice.attempt?.control);
  const final = primary[primary.length - 1];
  const lastSend =
    choices.length === primary.length
      ? Math.max(record.sends || 0, ...choices.map((choice) => choice.send))
      : final?.send;
  const [selected, setSelected] = useState(final ? choices.indexOf(final) : choices.length - 1);
  const { send = 0, attempt } = choices[selected] ?? {};
  const [tab, setTab] = useState<Tab>(
    parts.some((p) => p.kind.includes('.request.')) ? 'request' : 'response'
  );
  const [section, setSection] = useState<Section>(
    parts.some((p) => p.kind.endsWith(tab + '.body')) || !parts.length ? 'body' : 'headers'
  );
  const [format, setFormat] = useState<Format>(parts.length ? 'diff' : 'events');
  const [target, setTarget] = useState<CaptureEvent>();
  const chosen = api.settings()?.parts;
  const terminal = final?.attempt;
  const last =
    !choices.length ||
    (terminal?.send === 0 && terminal.number === record.attempts
      ? terminal === attempt
      : send === lastSend && (send > 0 || selected === choices.length - 1));
  const side = (direction: Direction): Side => {
    const kind = partKind(direction, section);
    const client = direction.startsWith('client.');
    const missing: Side = { direction, missing: 'missing' };
    if (!client && !send)
      return attempt || !record.sends ? { direction, missing: 'notSent' } : missing;
    if (direction === 'client.response' && !last) return { direction, missing: 'laterSend' };
    const part = parts.find((item) => item.kind === kind && item.send === (client ? 0 : send));
    if (part)
      return {
        direction,
        part,
        missing: 'missing',
        offset: target?.part_id === part.id ? target.offset : 0,
      };
    return chosen && !chosen.includes(kind) ? { direction, missing: 'notSelected' } : missing;
  };
  const openEvent = (event: CaptureEvent) => {
    const part = parts.find((item) => item.id === event.part_id);
    if (!part) return;
    setSelected(
      part.send
        ? choices.findIndex((item) => item.send === part.send)
        : final
          ? choices.indexOf(final)
          : choices.length - 1
    );
    setTab(part.kind.includes('.request.') ? 'request' : 'response');
    setSection(part.kind.endsWith('.body') ? 'body' : 'headers');
    setFormat('raw');
    setTarget(event);
  };
  const group = <T extends Tab | Section | Format>(
    values: T[],
    value: T,
    change: (v: T) => void
  ) => (
    <div className={styles.pills}>
      {values.map((key) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === value}
          onClick={() => {
            setTarget(undefined);
            change(key);
          }}
        >
          {t(key)}
        </button>
      ))}
    </div>
  );
  return (
    <>
      {updated && <small role="status">{t('updated')}</small>}
      {choices.length === 1 && attempt && (
        <div className={styles.singleAttempt}>
          <AttemptLabel choice={choices[0]} credentials={credentials} />
        </div>
      )}
      {choices.length > 1 && (
        <div className={styles.attempts}>
          {choices.map((choice, index) => (
            <button
              type="button"
              key={index}
              aria-pressed={selected === index}
              onClick={() => {
                setSelected(index);
                setTarget(undefined);
                if (parts.length && format === 'events') setFormat('diff');
              }}
            >
              <AttemptLabel choice={choice} credentials={credentials} />
            </button>
          ))}
        </div>
      )}
      {new Set(directory.attempts.map((item) => item.number)).size < record.attempts && (
        <small className={styles.danger}>{t('missingAttempts')}</small>
      )}
      {attempt?.upstream_request_id && (
        <small>
          {t('upstreamId')} {attempt.upstream_request_id}
        </small>
      )}
      {(attempt?.error_code || attempt?.error) && (
        <div className={styles.warning}>
          {[...new Set([attempt.error_code, attempt.error].filter(Boolean))].join(' · ')}
        </div>
      )}
      {!parts.length && <small>{t('noBody')}</small>}
      {!!(parts.length || events.length) && (
        <>
          {!!parts.length && (
            <div className={styles.tools}>
              {format !== 'events' && (
                <>
                  {group<Tab>(['request', 'response'], tab, setTab)}
                  {group<Section>(['body', 'headers'], section, setSection)}
                </>
              )}
              {group<Format>(['diff', 'raw', 'json', 'events'], format, setFormat)}
            </div>
          )}
          {format === 'events' ? (
            events.length ? (
              <div className={styles.events}>
                {events.map((event, index) => {
                  const part = parts.find((item) => item.id === event.part_id);
                  const direction = part?.kind ?? event.kind;
                  const eventSource = directions.find((item) => direction?.startsWith(item));
                  const link = part && event.offset >= 0 && event.offset < part.retained_bytes;
                  return (
                    <div key={index} className={styles.event}>
                      <small>{event.at_ms} ms</small>
                      <div>
                        <code>
                          #{event.seq} {event.type}
                        </code>
                        <small>
                          {eventSource ? t(eventSource) : direction}{' '}
                          {event.send > 0 && ' · ' + t('send') + ' ' + event.send} ·{' '}
                          {bytes(event.bytes)}
                        </small>
                      </div>
                      {link ? (
                        <Button variant="secondary" size="sm" onClick={() => openEvent(event)}>
                          {t('locate')}
                        </Button>
                      ) : (
                        <small>{t('missing')}</small>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className={styles.empty}>{t('noEvents')}</p>
            )
          ) : (
            <>
              {target && (
                <small>
                  {t('events')} #{target.seq} · {target.type} · {t('offset')} {target.offset} B
                </small>
              )}
              <PartViewer
                api={api}
                session={session}
                record={record.id}
                invalidate={invalidate}
                left={side(tab === 'request' ? 'client.request' : 'upstream.response')}
                right={side(tab === 'request' ? 'upstream.request' : 'client.response')}
                format={format}
                headers={section === 'headers'}
              />
            </>
          )}
        </>
      )}
    </>
  );
});
