import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import { shortCredentialId } from '@/features/authFiles/components/credentialLabels';
import { proxyCredentialLabels } from './credentialOptions';
import styles from './ProxyRegionStatus.module.scss';

type Filters = { scope: string; search: string; page: number };
type Credentials = Awaited<ReturnType<typeof proxyIPApi.credentials>>;

export function ProxyRegionCredentialSelect({
  connection,
  provider,
  value,
  onChange,
  disabled = false,
  active = true,
}: {
  connection: ApiClientConnectionSnapshot;
  provider?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  active?: boolean;
}) {
  const { t } = useTranslation();
  // Each connection gets fresh filter defaults, even when its URL hasn't changed.
  const view = useMemo(
    () => ({ connection, initial: { scope: 'bound', search: '', page: 1 } }),
    [connection]
  );
  const [edit, setEdit] = useState<{ initial: Filters; filters: Filters }>();
  const filters = edit?.initial === view.initial ? edit.filters : view.initial;
  const { scope, search } = filters;
  const changeFilters = (patch: Partial<Filters>) => {
    setEdit({ initial: view.initial, filters: { ...filters, ...patch } });
    onChange('');
  };
  const query = useMemo(
    () => (active ? { ...filters, provider, page_size: 20 } : null),
    [active, filters, provider]
  );
  const [result, setResult] = useState<{
    query: NonNullable<typeof query>;
    data?: Credentials;
    error?: 'region_status.selector_upgrade' | 'proxy_ip.failed';
  }>();
  const current = result?.query === query ? result : undefined;
  const loading = active && !current;
  const items = current?.data?.credentials ?? [];
  const labels = proxyCredentialLabels(items, t('proxy_pools.binding_auth'), true);
  const pagination = current?.data?.pagination;
  const page = pagination?.page ?? filters.page;
  const error = current?.error;
  const unsupported = error === 'region_status.selector_upgrade';

  useEffect(() => {
    if (!query) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void proxyIPApi
        .credentials(view.connection, query, abort.signal)
        .then((data) => {
          if (!abort.signal.aborted) setResult({ query, data });
        })
        .catch((e) => {
          if (abort.signal.aborted) return;
          const unavailable = [404, 405, 501].includes((e as { status?: number })?.status ?? 0);
          setResult({
            query,
            error: unavailable ? 'region_status.selector_upgrade' : 'proxy_ip.failed',
          });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [view, query]);
  return (
    <div className={styles.selector}>
      <div className={styles.filters}>
        <label>
          {t('region_status.filter')}
          <select
            className="input"
            value={scope}
            disabled={disabled || unsupported}
            onChange={(e) => changeFilters({ scope: e.target.value, page: 1 })}
          >
            {['bound', 'custom', 'all'].map((k) => (
              <option key={k} value={k}>
                {t(`region_status.filter_${k}`)}
              </option>
            ))}
          </select>
        </label>
        <Input
          label={t('region_status.search')}
          value={search}
          placeholder={t('region_status.search_hint')}
          disabled={disabled || unsupported}
          onChange={(e) => changeFilters({ search: e.target.value, page: 1 })}
        />
      </div>
      {error && (
        <p role="alert" className={styles.hint}>
          {t(error)}
        </p>
      )}
      {unsupported ? (
        <Input
          label={t('proxy_ip.auth_index')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      ) : (
        <>
          <label>
            {t('region_status.credential')}
            <select
              className="input"
              value={value}
              title={value || undefined}
              disabled={disabled || loading}
              onChange={(e) => onChange(e.target.value)}
            >
              <option value="">{t(loading ? 'common.loading' : 'region_status.select')}</option>
              {value && !items.some((i) => i.auth_index === value) && (
                <option value={value}>{shortCredentialId(value)}</option>
              )}
              {items.map((item, i) => (
                <option
                  key={item.auth_id}
                  value={item.auth_index}
                  title={item.auth_index}
                  disabled={!item.auth_index}
                >
                  {labels[i]}
                  {item.disabled ? ` · ${t('common.disabled')}` : ''}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.pagination}>
            <span>
              {loading
                ? t('common.loading')
                : t('region_status.matches', { count: pagination?.total ?? 0 })}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled || loading || page <= 1}
              onClick={() => changeFilters({ page: page - 1 })}
            >
              {t('proxy_ip.previous_page')}
            </Button>
            <span>
              {pagination?.page ?? 1} / {pagination?.total_pages ?? 1}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled || loading || !pagination || page >= pagination.total_pages}
              onClick={() => changeFilters({ page: page + 1 })}
            >
              {t('proxy_ip.next_page')}
            </Button>
          </div>
          {!loading && !error && pagination?.total === 0 && (
            <p className={styles.hint}>{t('region_status.no_matches')}</p>
          )}
        </>
      )}
    </div>
  );
}
