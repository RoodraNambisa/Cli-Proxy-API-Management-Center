import { useManagementRequest } from '@/hooks/useManagementRequest';
import { KeyGroupSession, KeyUpdateInterrupted } from '@/components/config/KeyGroupSession';
import { ConfigHelp } from '@/components/ui/ConfigHelp';
import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import type { ClientApiKeyGroup } from '@/types/config';
import { emptyQueue } from '@/domain/traffic/types';
import { QueueFields } from './QueueFields';
import styles from './Traffic.module.scss';
export function KeyAdmissionEditor({
  apiKey,
  value,
  disabled,
  onSaved,
  onDraftChange,
}: {
  apiKey: string;
  value?: ClientApiKeyGroup;
  disabled: boolean;
  onSaved: (limits: Pick<ClientApiKeyGroup, 'concurrencyLimit' | 'rpmLimit' | 'queue'>) => void;
  onDraftChange?: (apiKey: string, dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const { updates, conflict } = useContext(KeyGroupSession);
  const [concurrencyLimit, setConcurrency] = useState(value?.concurrencyLimit ?? 0);
  const [rpmLimit, setRPM] = useState(value?.rpmLimit ?? 0);
  const [queue, setQueue] = useState(value?.queue ?? emptyQueue());
  const requests = useManagementRequest(apiKey);
  const [pending, setPending] = useState<typeof requests>();
  const saving = pending === requests;
  const [error, setError] = useState('');
  const dirty =
    concurrencyLimit !== (value?.concurrencyLimit ?? 0) ||
    rpmLimit !== (value?.rpmLimit ?? 0) ||
    JSON.stringify(queue) !== JSON.stringify(value?.queue ?? emptyQueue());
  useEffect(() => {
    if (!dirty || !onDraftChange) return;
    onDraftChange(apiKey, true);
    return () => onDraftChange(apiKey, false);
  }, [apiKey, dirty, onDraftChange]);
  const valid =
    [concurrencyLimit, rpmLimit, queue['max-waiting'], queue['wait-timeout-seconds']].every(
      (n) => Number.isSafeInteger(n) && n >= 0
    ) && queue['wait-timeout-seconds'] <= 86400;
  const save = async () => {
    if (disabled || conflict || !dirty || !valid) return;
    const operation = requests.begin('exclusive');
    if (!operation) return;
    setPending(requests);
    setError('');
    try {
      const limits = { concurrencyLimit, rpmLimit, queue };
      await updates.updateAdmission(apiKey, limits);
      if (operation.current()) onSaved(limits);
    } catch (e) {
      if (operation.current() && !(e instanceof KeyUpdateInterrupted))
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (operation.finish()) setPending(undefined);
    }
  };
  return (
    <div className={styles.editor}>
      <div className={styles.editorTitle}>
        <strong>{t('traffic.key_limits')}</strong>
        <ConfigHelp
          compact
          title={t('traffic.key_limits')}
          text={[t('traffic.zero_unlimited'), t('traffic.key_active_hint')].join('\n')}
        />
      </div>
      <div className={styles.fields}>
        <Input
          type="number"
          min={0}
          label={t('traffic.concurrency_limit')}
          value={concurrencyLimit === 0 ? '' : concurrencyLimit}
          placeholder={t('traffic.unlimited')}
          disabled={disabled || saving}
          onChange={(e) => setConcurrency(Number(e.target.value))}
        />
        <Input
          type="number"
          min={0}
          label={t('traffic.key_rpm')}
          value={rpmLimit === 0 ? '' : rpmLimit}
          placeholder={t('traffic.unlimited')}
          disabled={disabled || saving}
          onChange={(e) => setRPM(Number(e.target.value))}
        />
      </div>
      <QueueFields
        value={queue}
        disabled={disabled || saving}
        onChange={(next) => setQueue(next ?? emptyQueue())}
      />
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      <div className={styles.editorActions}>
        <Button
          size="sm"
          loading={saving}
          disabled={disabled || conflict || !dirty || !valid}
          onClick={() => void save()}
        >
          {t('traffic.save_limits')}
        </Button>
        {dirty && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || saving}
            onClick={() => {
              setConcurrency(value?.concurrencyLimit ?? 0);
              setRPM(value?.rpmLimit ?? 0);
              setQueue(value?.queue ?? emptyQueue());
              setError('');
            }}
          >
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </div>
  );
}
