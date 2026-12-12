import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/services/api/client';
import { authFilesApi } from '@/services/api/authFiles';

type Props = { names: string[]; disabled: boolean; reload: () => Promise<unknown> };
type Outcome = { name: string; ok: boolean; code: string };

export function CredentialRecovery({
  names,
  disabled,
  reload,
  menuItem,
}: Props & { menuItem?: boolean }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  return (
    <>
      <Button
        role={menuItem ? 'menuitem' : undefined}
        tabIndex={menuItem ? -1 : undefined}
        variant="secondary"
        size="sm"
        disabled={disabled || !names.length}
        onClick={() => setOpen(true)}
      >
        {t('credential_recovery.title')}
      </Button>
      {open && <RecoveryDialog names={names} reload={reload} close={() => setOpen(false)} />}
    </>
  );
}

function RecoveryDialog({ names, reload, close }: Omit<Props, 'disabled'> & { close: () => void }) {
  const { t } = useTranslation();
  const [targets] = useState(() => names.slice());
  const [connection] = useState(() => apiClient.captureConnection());
  const request = useRef<AbortController | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [results, setResults] = useState<Outcome[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    if (targets.length === 1) {
      authFilesApi
        .getModelsForAuthFile(targets[0], connection, controller.signal)
        .then((rows) => {
          if (controller.signal.aborted) return;
          setModels(rows.map((row) => row.id).filter((id) => id && !/image|video/i.test(id)));
        })
        .catch(() => {
          if (!controller.signal.aborted) setFeedback('common.error');
        });
    }
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, [connection, targets]);
  const run = async (verify: boolean) => {
    if (request.current || (verify && (!model || targets.length !== 1))) return;
    const controller = new AbortController();
    request.current = controller;
    const options = { signal: controller.signal, timeout: 0 };
    setBusy(true);
    setFeedback('');
    setResults([]);
    try {
      if (verify) {
        const result = await apiClient.postAtConnection<{ verified: boolean; recovered: boolean }>(
          { ...connection, timeout: 0 },
          '/auth-files/verify',
          { name: targets[0], model },
          options
        );
        if (!controller.signal.aborted)
          setFeedback(
            'credential_recovery.' +
              (!result.verified ? 'failed' : result.recovered ? 'recovered' : 'verified')
          );
      } else {
        for (let start = 0; start < targets.length; start += 500) {
          const batch =
            targets.length === 1
              ? { name: targets[0] }
              : { names: targets.slice(start, start + 500) };
          const response = await apiClient.postAtConnection<{ results: Outcome[] }>(
            { ...connection, timeout: 0 },
            '/auth-files/refresh',
            batch,
            options
          );
          if (controller.signal.aborted) return;
          setResults((previous) => [...previous, ...response.results]);
        }
      }
    } catch {
      if (!controller.signal.aborted)
        setFeedback(verify ? 'credential_recovery.failed' : 'credential_recovery.refresh_failed');
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        request.current = null;
        void reload().catch(() => setFeedback('common.error'));
      }
    }
  };
  return (
    <Modal open onClose={close} title={t('credential_recovery.title')}>
      <div className="form-group">
        <p>{t('credential_recovery.hint', { n: targets.length })}</p>
        <Button size="sm" disabled={busy} onClick={() => void run(false)}>
          {t('credential_recovery.refresh')}
        </Button>
      </div>
      {targets.length === 1 ? (
        <div className="form-group">
          <p>{targets[0]}</p>
          <Select
            ariaLabel={t('credential_recovery.model')}
            value={model}
            onChange={setModel}
            disabled={busy}
            options={[
              { value: '', label: t('credential_recovery.model') },
              ...models.map((value) => ({ value, label: value })),
            ]}
          />
          <p className="hint">{t('credential_recovery.cost')}</p>
          <Button
            size="sm"
            variant="secondary"
            disabled={!model || busy}
            onClick={() => void run(true)}
          >
            {t('credential_recovery.verify')}
          </Button>
        </div>
      ) : (
        <p className="hint">{t('credential_recovery.single')}</p>
      )}
      {busy && (
        <Button size="sm" variant="ghost" onClick={close}>
          {t('common.cancel')}
        </Button>
      )}
      {feedback && <p role="status">{t(feedback)}</p>}
      {results.length > 0 && (
        <ul>
          {results.map((item) => (
            <li key={item.name}>
              {item.name} · {t('credential_recovery.' + item.code)}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
