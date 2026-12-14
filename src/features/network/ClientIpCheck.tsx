import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import styles from './ClientIpCheck.module.scss';

interface Observation {
  peer_ip: string;
  client_ip: string;
  peer_listed: boolean;
  has_forwarded_for: boolean;
  has_real_ip: boolean;
  restart_required: boolean;
}

function isObservation(data: Observation) {
  return (
    data &&
    [data.client_ip, data.peer_ip].every(
      (v) => typeof v === 'string' && /^[.:\da-f]{1,45}$/i.test(v)
    ) &&
    [data.peer_listed, data.has_forwarded_for, data.has_real_ip, data.restart_required].every(
      (v) => typeof v === 'boolean'
    )
  );
}

function CurrentRequest() {
  const { t } = useTranslation();
  const [sample, setSample] = useState<Observation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);
  const check = async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    setSample(undefined);
    try {
      const row = await apiClient.get<Observation>('/network/client-ip', {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (isObservation(row)) setSample(row);
      else setError(t('network_settings.check_failed'));
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : t('network_settings.check_failed'));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const headers = [
    sample?.has_forwarded_for && 'X-Forwarded-For',
    sample?.has_real_ip && 'X-Real-IP',
  ].filter(Boolean);
  return (
    <div className={styles.check}>
      <div className={styles.controls}>
        <Button variant="secondary" size="sm" type="button" onClick={check} loading={busy}>
          {t('network_settings.check_ip')}
        </Button>
        {(sample || error) && (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => {
              setSample(undefined);
              setError('');
            }}
          >
            {t('common.close')}
          </Button>
        )}
      </div>
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      {sample && (
        <div role="status" className={styles.result}>
          <dl>
            <div>
              <dt>{t('network_settings.peer_ip')}</dt>
              <dd>{sample.peer_ip}</dd>
            </div>
            <div>
              <dt>{t('network_settings.client_ip')}</dt>
              <dd>{sample.client_ip}</dd>
            </div>
            <div>
              <dt>{t('network_settings.forwarded')}</dt>
              <dd>{headers.join(' · ') || '—'}</dd>
            </div>
          </dl>
          {sample.restart_required && <strong>{t('network_settings.restart_needed')}</strong>}
          {sample.client_ip === sample.peer_ip && (
            <span>
              {t(
                !headers.length
                  ? 'network_settings.no_forwarding'
                  : sample.peer_listed
                    ? 'network_settings.same_peer'
                    : 'network_settings.unlisted_peer'
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function ClientIpCheck() {
  const supported = useConfigStore((s) => s.config?.raw?.['client-ip-check-supported'] === true);
  const id = useAuthStore((s) =>
    s.connectionStatus === 'connected' && !s.serverIdMismatch ? s.connectionGeneration : null
  );
  return supported && id !== null ? <CurrentRequest key={id} /> : null;
}
