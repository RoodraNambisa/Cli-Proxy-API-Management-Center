import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { validProxyRegion, type ProxyRegion } from './settings';
import styles from './ProxyRegionFields.module.scss';

export type { ProxyRegion } from './settings';

export function ProxyRegionFields({
  value = {},
  onChange,
  disabled = false,
  scope = 'proxy',
}: {
  value?: ProxyRegion;
  onChange: (value: ProxyRegion) => void;
  disabled?: boolean;
  scope?: 'proxy' | 'pool' | 'entry';
}) {
  const { t } = useTranslation();
  return (
    <fieldset disabled={disabled} className={styles.fields}>
      <legend>
        {t(scope === 'proxy' ? 'proxy_ip.manual_region' : `proxy_ip.manual_${scope}`)}
      </legend>
      <p className={styles.hint}>
        {t(scope === 'proxy' ? 'proxy_ip.manual_hint' : `proxy_ip.manual_${scope}_hint`)}
      </p>
      <div className={styles.grid}>
        {(['timezone', 'language'] as const).map((key) => (
          <Input
            key={key}
            label={t(`proxy_ip.manual_${key}`)}
            value={value[key] ?? ''}
            placeholder={key === 'timezone' ? 'Asia/Tokyo' : 'ja-JP'}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
            spellCheck={false}
          />
        ))}
      </div>
      {!validProxyRegion(value) && (
        <p className={styles.error} role="alert">
          {t('proxy_ip.manual_invalid')}
        </p>
      )}
    </fieldset>
  );
}
export function GlobalProxyRegionEditor({ disabled = false }: { disabled?: boolean }) {
  const key = useAuthStore(managementConnectionKey);
  return <ConnectionRegionEditor key={key} disabled={disabled} />;
}

function ConnectionRegionEditor({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const [connection] = useState(() => apiClient.captureConnection());
  const mounted = useRef(false);
  const [value, setValue] = useState<ProxyRegion>({}),
    [base, setBase] = useState<ProxyRegion>({}),
    [supported, setSupported] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    const a = new AbortController();
    mounted.current = true;
    void proxyIPApi
      .get(connection, a.signal)
      .then((r) => {
        if (!a.signal.aborted) {
          setSupported(r.capabilities?.proxy_region === true);
          setValue(r.proxy_region ?? {});
          setBase(r.proxy_region ?? {});
        }
      })
      .catch(() => {});
    return () => {
      mounted.current = false;
      a.abort();
    };
  }, [connection]);
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await apiClient.patchAtConnection(connection, '/proxy-ip', { 'proxy-region': value });
      if (mounted.current) {
        setBase(value);
        setSaved(true);
      }
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <section className={styles.editor}>
      <ProxyRegionFields
        value={value}
        onChange={(next) => {
          setValue(next);
          setSaved(false);
        }}
        disabled={disabled || !supported || busy}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.footer}>
        <p className={styles.hint} role={saved ? 'status' : undefined}>
          {t(saved ? 'region_status.saved' : 'proxy_ip.manual_save_hint')}
        </p>
        <Button
          type="button"
          size="sm"
          loading={busy}
          disabled={
            disabled ||
            !supported ||
            busy ||
            !validProxyRegion(value) ||
            JSON.stringify(base) === JSON.stringify(value)
          }
          onClick={() => void save()}
        >
          {t('proxy_ip.manual_save')}
        </Button>
      </div>
    </section>
  );
}
