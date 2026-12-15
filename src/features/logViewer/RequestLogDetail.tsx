import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { credentialText, useCredentialNames } from '@/features/credentialNames';
import {
  LOG_CHUNK_BYTES,
  logsApi,
  type RequestLogItem,
  type RequestLogPart,
} from '@/services/api/logs';
import { downloadBlob } from '@/utils/download';
import { formatUnixTimestamp } from '@/utils/format';
import { logBytes, logErrorStatus, logFailure, useLogResource } from './logData';
import { logCredentialIndex } from './logCredentials';
import { useLogMessages, type LogMessage } from './logMessages';
import { RequestTps } from './LogTps';
import styles from './RequestLogs.module.scss';

interface DialogActions {
  onClose: () => void;
  onRevoked?: () => void;
}

function useFileDialog({ onClose, onRevoked }: DialogActions) {
  const pending = useRef<AbortController | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LogMessage>();
  useEffect(() => () => pending.current?.abort(), []);
  useLayoutEffect(() => {
    if (revoked) {
      onClose();
      onRevoked?.();
    }
  }, [revoked, onClose, onRevoked]);

  // Ignore old sections after a switch. A live denial invalidates the entire file.
  const guard = useCallback(async <T,>(signal: AbortSignal, load: () => Promise<T>) => {
    try {
      return await load();
    } catch (error) {
      if (!signal.aborted && logFailure(error) === 'denied') {
        pending.current?.abort();
        setRevoked(true);
      }
      throw error;
    }
  }, []);

  const save = async (name: string, load: (signal: AbortSignal) => Promise<{ data: Blob }>) => {
    if (pending.current) return false;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const response = await guard(controller.signal, () => load(controller.signal));
      if (controller.signal.aborted) return false;
      const filename = name.replace(/[^\w-]/g, '_').slice(0, 120);
      downloadBlob({
        filename: `${filename}.log`,
        blob: new Blob([response.data], { type: 'text/plain' }),
      });
      return true;
    } catch (err) {
      if (!controller.signal.aborted) setError(logFailure(err));
      return false;
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return { busy, save, error, guard, revoked };
}

export type OriginalLog = { requestId: string } | { filename: string };

export function OriginalLogDialog({
  target,
  onClose,
  onRevoked,
}: DialogActions & { target: OriginalLog }) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const file = useFileDialog({ onClose, onRevoked });
  if (file.revoked) return null;
  const name = 'filename' in target ? target.filename : target.requestId;
  const confirm = async () => {
    const saved = await file.save('original-' + name, (signal) =>
      'filename' in target
        ? logsApi.downloadErrorLog(target.filename, signal)
        : logsApi.downloadRequestLogById(target.requestId, signal)
    );
    if (saved) onClose();
  };
  return (
    <Modal
      open
      title={m('original')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={file.busy} onClick={confirm}>
            {m('original')}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <strong>{name}</strong>
        <p className={styles.warning}>{m('risk')}</p>
        {file.error && (
          <div className="error-box" role="alert">
            {m(file.error)}
          </div>
        )}
      </div>
    </Modal>
  );
}

type Position = { offset: number; estimated: boolean; history: number[] };
const firstPage: Position = { offset: 0, estimated: false, history: [] };

async function readChunk(id: string, part: string, page: Position, signal: AbortSignal) {
  // A computed byte boundary can land inside a UTF-8 code point. Moving forward
  // keeps the end of the section reachable without changing server cursors.
  const adjustments = page.estimated && page.offset > 0 ? 3 : 0;
  for (let attempt = 0; ; attempt++) {
    const offset = page.offset + attempt;
    try {
      const chunk = await logsApi.part(id, part, offset, signal);
      return { ...chunk, offset };
    } catch (error) {
      if (signal.aborted || attempt >= adjustments || logErrorStatus(error) !== 400) {
        throw error;
      }
    }
  }
}

function SectionPreview({
  id,
  part,
  guard,
}: {
  id: string;
  part: RequestLogPart;
  guard: ReturnType<typeof useFileDialog>['guard'];
}) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const [page, setPage] = useState(firstPage);
  const read = useCallback(
    async (signal: AbortSignal) => {
      const result = await guard(signal, () => readChunk(id, part.id, page, signal));
      // File-level coverage warnings can accompany a complete redacted section.
      const reason = result.omitted_reason;
      const coverageWarning = reason === 'truncated' || reason === 'partial';
      if (reason && (!coverageWarning || !result.text)) {
        return { ...result, text: '' };
      }
      if (
        typeof result.text !== 'string' ||
        result.text.length > LOG_CHUNK_BYTES ||
        new TextEncoder().encode(result.text).length > LOG_CHUNK_BYTES
      ) {
        throw new Error('Invalid log fragment');
      }
      return coverageWarning ? { ...result, omitted_reason: undefined, truncated: true } : result;
    },
    [guard, id, part.id, page]
  );
  const { data, error, refresh, loading } = useLogResource(true, read);
  const offset = data?.offset ?? page.offset;
  const next = data?.next_offset;
  const canAdvance = next !== undefined && Number.isSafeInteger(next) && next > offset;
  const end = Number.isSafeInteger(part.bytes) ? Math.max(0, part.bytes - LOG_CHUNK_BYTES) : 0;
  const jump = (to: number) => setPage({ offset: to, estimated: to > 0, history: [] });
  const previous = () => {
    const { history } = page;
    if (history.length) {
      setPage({
        offset: history[history.length - 1],
        estimated: false,
        history: history.slice(0, -1),
      });
    } else {
      jump(Math.max(0, offset - LOG_CHUNK_BYTES));
    }
  };
  const advance = () => {
    if (canAdvance) {
      setPage({ offset: next, estimated: false, history: [...page.history.slice(-30), offset] });
    }
  };

  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <strong>{part.label}</strong>
        <span className={styles.muted}>
          {offset.toLocaleString()} B / {logBytes(part.bytes)}
        </span>
        <div className={styles.row}>
          <Button size="sm" variant="ghost" disabled={!offset} onClick={() => setPage(firstPage)}>
            {m('first')}
          </Button>
          <Button size="sm" variant="secondary" disabled={!offset} onClick={previous}>
            {m('previous')}
          </Button>
          <Button size="sm" variant="secondary" disabled={!canAdvance} onClick={advance}>
            {m('next')}
          </Button>
          <Button size="sm" variant="ghost" disabled={end <= offset} onClick={() => jump(end)}>
            {m('last')}
          </Button>
        </div>
      </div>
      {loading ? (
        <span role="status">{t('common.loading')}</span>
      ) : error ? (
        <div className="error-box" role="alert">
          {m(error)}{' '}
          <Button size="sm" variant="secondary" onClick={refresh}>
            {m('retry')}
          </Button>
        </div>
      ) : (
        data && (
          <>
            {data.omitted_reason ? (
              <p className={styles.warning}>
                {m('summary')} {data.omitted_reason}
              </p>
            ) : (
              <pre key={offset} className={styles.preview} tabIndex={0}>
                {data.text}
              </pre>
            )}
            {data.truncated && <span className={styles.warning}>{m('truncated')}</span>}
          </>
        )
      )}
    </div>
  );
}

export function RequestLogDetailDialog({
  item,
  credentials,
  onClose,
  onRevoked,
}: DialogActions & { item: RequestLogItem; credentials: ReadonlyMap<string, string> }) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const [selected, setSelected] = useState<string>();
  const file = useFileDialog({ onClose, onRevoked });
  const { guard } = file;
  const read = useCallback(
    async (signal: AbortSignal) => {
      const data = await guard(signal, () => logsApi.request(item.id, signal));
      if (data.item.id !== item.id || data.item.request_id !== item.request_id) {
        throw Object.assign(new Error('Stale file'), { status: 410 });
      }
      return data;
    },
    [guard, item]
  );
  const { data, error, loading, refresh } = useLogResource(!file.revoked, read);
  const meta = data?.item ?? item;
  const index = logCredentialIndex(meta.auth_index);
  const pageLabel = index && credentials.get(index);
  // A newly indexed file can have a credential that wasn't in the list response.
  const extraNames = useCredentialNames(!file.revoked && index && !pageLabel ? [index] : []);
  if (file.revoked) return null;
  const parts = data?.parts ?? [];
  const part = parts.find((entry) => entry.id === selected);
  return (
    <Modal
      open
      title={m('details')}
      onClose={onClose}
      className={styles.drawer}
      width={800}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            loading={file.busy}
            disabled={!data}
            onClick={() =>
              void file.save('redacted-' + (meta.request_id || meta.kind), (signal) =>
                logsApi.exportRequest(meta.id, signal)
              )
            }
          >
            {m('export')}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <strong>{meta.request_id || '—'}</strong>
        <div className={styles.muted}>
          {[
            m(meta.kind),
            formatUnixTimestamp(meta.timestamp),
            logBytes(meta.bytes),
            meta.status,
            meta.path,
            meta.model,
          ]
            .filter(Boolean)
            .join(' · ')}
          {data && <RequestTps request={data.item} />}
        </div>
        {index && (
          <div>
            {t('logs.credential_label')}{' '}
            <strong title={t('logs.trace_auth_index') + ' · ' + index}>
              {pageLabel || credentialText(index, extraNames)}
            </strong>
          </div>
        )}
        {file.error && (
          <div role="alert" className="error-box">
            {m(file.error)}
          </div>
        )}
        {loading ? (
          <span role="status">{t('common.loading')}</span>
        ) : error ? (
          <div className="error-box" role="alert">
            {m(error)}{' '}
            <Button size="sm" variant="secondary" onClick={refresh}>
              {m('retry')}
            </Button>
          </div>
        ) : !parts.length ? (
          <p className={styles.warning}>{m('summary')}</p>
        ) : (
          <>
            <div className={styles.parts}>
              {parts.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  aria-pressed={entry.id === selected}
                  onClick={() => setSelected(entry.id)}
                >
                  {entry.label} <span>{logBytes(entry.bytes)}</span>
                </button>
              ))}
            </div>
            {part ? (
              <SectionPreview key={part.id} id={meta.id} part={part} guard={guard} />
            ) : (
              <p className={styles.muted}>{m('selectPart')}</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
