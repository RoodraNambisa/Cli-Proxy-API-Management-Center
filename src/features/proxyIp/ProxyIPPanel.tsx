import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ProxyRegionCredentialSelect } from './ProxyRegionCredentialSelect';
import { ProxyRegionApplicationDetails } from './ProxyRegionApplication';
import { ProxyIPStatus } from './ProxyIPStatus';
import { useAuthStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import { type RegionSnapshot } from '@/types/proxyRegion';
import { proxyIPDefaults, validProxyIP, type ProxyIPConfig } from '@/domain/proxy/settings';
import styles from './ProxyIPPanel.module.scss';

export function ProxyIPPanel() {
  const { t } = useTranslation();
  const connectionKey = useAuthStore((s) =>
    JSON.stringify([s.apiBase, s.managementAccessPath, s.connectionGeneration, s.connectionStatus])
  );
  const connected = useAuthStore((s) => s.connectionStatus === 'connected');
  return connected ? (
    <ConnectionProxyIPPanel key={connectionKey} />
  ) : (
    <p role="status">{t('config_management.status_disconnected')}</p>
  );
}

function ConnectionProxyIPPanel() {
  const {
    draft,
    t,
    loadError,
    error,
    supported,
    busy,
    field,
    dirty,
    changes,
    baseline,
    save,
    connection,
    index,
    setIndex,
    setPreview,
    lookup,
    preview,
  } = useConnectionProxyIP();
  const modeHint =
    draft['refresh-mode'] === 'scheduled'
      ? 'scheduled_hint'
      : draft['cold-cache-mode'] === 'wait'
        ? 'lazy_wait_hint'
        : 'lazy_fallback_hint';

  return (
    <section className={styles.panel} aria-label={t('proxy_ip.title')}>
      <header className={styles.header}>
        <h2>{t('proxy_ip.title')}</h2>
        <p>{t('proxy_ip.description')}</p>
      </header>
      {(loadError || error) && (
        <p role="alert" className="error-box">
          {loadError ? t(loadError) : error}
        </p>
      )}

      <div className={styles.settings}>
        <fieldset disabled={!supported || busy} className={styles.section}>
          <legend>{t('proxy_ip.policy_section')}</legend>
          <div className={styles.fields}>
            {field('refresh-mode')}
            {field('cold-cache-mode')}
          </div>
          <p className={styles.hint}>{t(`proxy_ip.${modeHint}`)}</p>
          <p className={styles.hint}>{t('proxy_ip.cold_hint')}</p>
        </fieldset>

        <fieldset disabled={!supported || busy} className={styles.section}>
          <legend>{t('proxy_ip.lookup_section')}</legend>
          <div className={styles.fields}>
            <div className={styles.wide}>{field('lookup-url')}</div>
            {field('lookup-timeout-seconds')}
            {field('lookup-concurrency')}
            {field('ip-cache-ttl-seconds')}
            {field('ip-cache-size')}
          </div>
          <p className={styles.hint}>{t('proxy_ip.cache_hint')}</p>
        </fieldset>

        <details className={styles.advanced}>
          <summary>{t('proxy_ip.advanced_section')}</summary>
          <div className={styles.advancedContent}>
            <fieldset disabled={!supported || busy} className={styles.section}>
              <legend>{t('proxy_ip.batch_section')}</legend>
              <div className={styles.fields}>
                {field('refresh-batch-size')}
                {field('refresh-interval-seconds')}
              </div>
            </fieldset>
            <fieldset disabled={!supported || busy} className={styles.section}>
              <legend>{t('proxy_ip.route_section')}</legend>
              <p className={styles.sectionDescription}>{t('proxy_ip.route_hint')}</p>
              <div className={styles.fields}>
                {field('temporary-route-check-interval-seconds')}
                {field('temporary-route-cache-size')}
              </div>
            </fieldset>
            <p className={styles.hint}>{t('proxy_ip.migration')}</p>
          </div>
        </details>

        <div className={styles.saveBar}>
          {dirty && (
            <ul className={styles.changes}>
              {Object.entries(changes).map(([key, value]) => (
                <li key={key}>
                  {t(`proxy_ip.${key}`)}: {String(baseline?.[key as keyof ProxyIPConfig])} →{' '}
                  {String(value)}
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            disabled={!supported || busy || !dirty || !validProxyIP(draft)}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>

      <ProxyIPStatus connection={connection} supported={supported} busy={busy} />
      <section className={styles.previewSection} aria-label={t('proxy_ip.preview_section')}>
        <h3>{t('proxy_ip.preview_section')}</h3>
        <p className={styles.hint}>{t('proxy_ip.preview_hint')}</p>
        <div className={styles.previewForm}>
          <ProxyRegionCredentialSelect
            connection={connection}
            value={index}
            onChange={(value) => {
              setIndex(value);
              setPreview(null);
            }}
            disabled={!supported || busy}
            active={supported}
          />
          <div className={styles.actions}>
            <Button disabled={!supported || !index || busy} onClick={() => void lookup(false)}>
              {t('proxy_ip.preview')}
            </Button>
            <Button
              variant="secondary"
              disabled={!supported || !index || busy}
              onClick={() => void lookup(true)}
            >
              {t('proxy_ip.enqueue')}
            </Button>
          </div>
        </div>
        {preview?.application && <ProxyRegionApplicationDetails value={preview.application} />}
        {preview && (
          <details className={styles.advanced}>
            <summary>{t('region_status.raw_diagnostics')}</summary>
            <pre className={styles.previewResult}>{JSON.stringify(preview, null, 2)}</pre>
          </details>
        )}
      </section>
    </section>
  );
}

function useConnectionProxyIP() {
  const { t } = useTranslation();
  const [connection] = useState(() => apiClient.captureConnection());
  const [baseline, setBaseline] = useState<ProxyIPConfig | null>(null),
    [draft, setDraft] = useState<ProxyIPConfig>(proxyIPDefaults);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<'proxy_ip.upgrade' | 'proxy_ip.failed'>();
  const supported = baseline !== null;
  const [index, setIndex] = useState(''),
    [preview, setPreview] = useState<RegionSnapshot | null>(null);
  const aborts = useRef(new Set<AbortController>());
  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    if (aborts.current.size) return;
    const a = new AbortController();
    aborts.current.add(a);
    setError('');
    setBusy(true);
    try {
      await work(a.signal);
    } catch (e) {
      if (!a.signal.aborted) setError((e as Error).message || t('proxy_ip.failed'));
    } finally {
      aborts.current.delete(a);
      if (!a.signal.aborted) setBusy(false);
    }
  };
  useEffect(() => {
    const a = new AbortController();
    void proxyIPApi
      .get(connection, a.signal)
      .then((r) => {
        if (a.signal.aborted) return;
        if (
          !r.capabilities?.region_lifecycle ||
          !r.capabilities?.proxy_ip ||
          !r.config ||
          !validProxyIP(r.config)
        ) {
          setLoadError('proxy_ip.upgrade');
          return;
        }
        setBaseline(r.config);
        setDraft(r.config);
      })
      .catch((error: unknown) => {
        if (a.signal.aborted) return;
        const status = (error as { status?: number })?.status;
        setLoadError(
          status === 404 || status === 405 || status === 501
            ? 'proxy_ip.upgrade'
            : 'proxy_ip.failed'
        );
      });
    const active = aborts.current;
    return () => {
      a.abort();
      active.forEach((a) => a.abort());
      active.clear();
    };
  }, [connection]);
  const changes = Object.fromEntries(
    Object.entries(draft).filter(([k, v]) => v !== baseline?.[k as keyof ProxyIPConfig])
  );
  const save = () =>
    run(async (signal) => {
      if (!baseline || !validProxyIP(draft)) return;
      if (!Object.keys(changes).length) return;
      await proxyIPApi.save(connection, changes, signal);
      if (!signal.aborted) setBaseline(draft);
    });
  const lookup = (refresh: boolean) =>
    run(async (signal) => {
      const r = await proxyIPApi.preview(connection, index, refresh, signal);
      if (!signal.aborted) setPreview(r);
    });
  const dirty = baseline !== null && Object.keys(changes).length > 0;
  const field = (key: keyof ProxyIPConfig) => (
    <label className={styles.field} key={key}>
      <span>
        {t(
          key === 'cold-cache-mode' && draft['refresh-mode'] === 'lazy'
            ? 'proxy_ip.lazy_initial'
            : `proxy_ip.${key}`
        )}
      </span>
      {key === 'refresh-mode' || key === 'cold-cache-mode' ? (
        <select
          className="input"
          value={draft[key]}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        >
          {(key === 'refresh-mode' ? ['lazy', 'scheduled'] : ['fallback', 'wait']).map((option) => (
            <option key={option} value={option}>
              {t(
                key === 'cold-cache-mode' && draft['refresh-mode'] === 'lazy'
                  ? `proxy_ip.lazy_${option}`
                  : `proxy_ip.${option}`
              )}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="input"
          type={typeof proxyIPDefaults[key] === 'number' ? 'number' : 'text'}
          min={typeof proxyIPDefaults[key] === 'number' ? 1 : undefined}
          value={draft[key]}
          onChange={(e) =>
            setDraft({
              ...draft,
              [key]:
                typeof proxyIPDefaults[key] === 'number' ? Number(e.target.value) : e.target.value,
            })
          }
        />
      )}
    </label>
  );
  return {
    draft,
    t,
    loadError,
    error,
    supported,
    busy,
    field,
    dirty,
    changes,
    baseline,
    save,
    connection,
    index,
    setIndex,
    setPreview,
    lookup,
    preview,
  };
}
