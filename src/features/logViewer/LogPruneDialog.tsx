import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient } from '@/services/api/client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import {
  logsApi,
  type LogPruneKind,
  type LogPruneResult,
  type LogPruneRules,
} from '@/services/api/logs';
import { logBytes, logErrorStatus, logFailure } from './logData';
import { type LogMessage, useLogMessages } from './logMessages';
import styles from './RequestLogs.module.scss';

const kinds = ['main', 'request', 'error', 'all'] as const;
const integer = (value: string) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value));

interface Props {
  initialKind: LogPruneKind;
  onClose: () => void;
  onPruned: (kind: LogPruneKind) => void;
}

export function LogPruneDialog({ initialKind, onClose, onPruned }: Props) {
  const m = useLogMessages();
  const { t } = useTranslation();
  // Login can replace the API client before its state reaches the page.
  const [connection] = useState(() => apiClient.captureConnection().generation);
  const [kind, setKind] = useState(initialKind);
  const [days, setDays] = useState('0');
  const [size, setSize] = useState('0');
  const [all, setAll] = useState(false);
  const [preview, setPreview] = useState<{ rules: LogPruneRules; result: LogPruneResult }>();
  const [result, setResult] = useState<LogPruneResult>();
  const [error, setError] = useState<LogMessage>();
  const [busy, setBusy] = useState<'preview' | 'prune'>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const valid = all || (integer(days) && integer(size) && (Number(days) > 0 || Number(size) > 0));
  const reset = () => {
    setError(undefined);
    setPreview(undefined);
  };

  const submit = async (execute: boolean) => {
    if (
      pending.current ||
      !valid ||
      (execute && (!preview?.result.version || !preview.result.matched_files))
    )
      return;
    if (connection !== apiClient.captureConnection().generation) {
      setPreview(undefined);
      setError('expired');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setBusy(execute ? 'prune' : 'preview');
    reset();
    try {
      if (execute && preview) {
        // Bind the deletion to the exact snapshot, never to the current form fields.
        const response = await logsApi.prune(
          { ...preview.rules, version: preview.result.version },
          signal
        );
        if (signal.aborted) return;
        setResult(response);
        onPruned(preview.rules.kind);
      } else {
        const rules: LogPruneRules = {
          kind,
          older_than_days: all ? 0 : Number(days),
          max_storage_megabytes: all ? 0 : Number(size),
          ...(all && { all: true }),
        };
        const response = await logsApi.previewPrune(rules, signal);
        if (signal.aborted) return;
        if (
          typeof response?.version !== 'string' ||
          !response.version.trim() ||
          !Number.isSafeInteger(response.matched_files) ||
          response.matched_files < 0 ||
          !Number.isFinite(response.matched_bytes) ||
          response.matched_bytes < 0 ||
          !Number.isSafeInteger(response.protected_files) ||
          response.protected_files < 0
        ) {
          throw new Error('Invalid log cleanup preview');
        }
        setPreview({ rules, result: response });
      }
    } catch (err) {
      if (!signal.aborted) {
        const status = logErrorStatus(err);
        setError(status === 422 ? 'scopeTooLarge' : status === 409 ? 'conflict' : logFailure(err));
      }
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(undefined);
    }
  };

  return (
    <Modal
      open
      title={m('prune')}
      onClose={onClose}
      closeDisabled={busy === 'prune'}
      footer={
        <>
          <Button variant="secondary" disabled={busy === 'prune'} onClick={onClose}>
            {t(result ? 'common.close' : 'common.cancel')}
          </Button>
          {!result &&
            (preview || busy === 'prune' ? (
              <Button
                variant="danger"
                loading={busy === 'prune'}
                disabled={!preview?.result.matched_files}
                onClick={() => void submit(true)}
              >
                {m('confirm')}
              </Button>
            ) : (
              <Button loading={!!busy} disabled={!valid} onClick={() => void submit(false)}>
                {m('preview')}
              </Button>
            ))}
        </>
      }
    >
      <div className={styles.stack}>
        <fieldset disabled={!!busy || !!result} className={styles.stack} onChange={reset}>
          <label className={styles.select}>
            {m('kind')}
            <select
              className="input"
              value={kind}
              onChange={(event) => setKind(event.target.value as LogPruneKind)}
            >
              {kinds.map((value) => (
                <option key={value} value={value}>
                  {m(value === 'all' ? 'allKinds' : value)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={all}
              onChange={(event) => setAll(event.target.checked)}
            />
            {m('allHistory')}
          </label>
          {!all && (
            <>
              <div className={styles.fields}>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={days}
                  label={m('older')}
                  onChange={(event) => setDays(event.target.value)}
                />
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={size}
                  label={m('maxSize')}
                  onChange={(event) => setSize(event.target.value)}
                />
              </div>
              <p className={styles.muted}>{m('rulesHint')}</p>
            </>
          )}
        </fieldset>
        {error && (
          <div role="alert" className="error-box">
            {m(error === 'missing' ? 'failed' : error)}
          </div>
        )}
        {preview && (
          <div role="status" className={styles.warning}>
            <strong>
              {m('matched')} · {preview.result.matched_files} ·{' '}
              {logBytes(preview.result.matched_bytes)}
            </strong>
            <div>
              {m('protected')} · {preview.result.protected_files}
            </div>
          </div>
        )}
        {result && (
          <div role="status">
            <strong>
              {m('removed')} · {result.removed_files ?? '—'} ·{' '}
              {logBytes(result.removed_bytes ?? NaN)}
            </strong>
            <div>
              {m('protected')} · {result.protected_files}
            </div>
            {!!result.failed_files && (
              <div className={styles.warning}>
                {m('failedFiles')} · {result.failed_files}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
