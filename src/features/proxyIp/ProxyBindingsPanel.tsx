import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { useAuthStore, useNotificationStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { proxyPoolsApi } from '@/services/api/proxyPools';
import type { RegionPagination } from '@/types/proxyRegion';
import type { ProxyBindingStatus } from '@/types';
import { ProxyRegionFieldStatus, ProxyRegionApplicationDetails } from './ProxyRegionApplication';
import { proxyCredentialLabels } from './credentialOptions';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';
import regionStyles from './ProxyRegionStatus.module.scss';

type PanelProps = { revision: number; onRebound: () => void };
export function ProxyBindingsPanel(props: PanelProps) {
  const key = useAuthStore((s) =>
    JSON.stringify([s.apiBase, s.managementAccessPath, s.connectionGeneration, s.connectionStatus])
  );
  const disabled = useAuthStore((s) => s.connectionStatus !== 'connected');
  return <ConnectionBindings key={key} {...props} disabled={disabled} />;
}

function useBindings({ revision, onRebound, disabled }: PanelProps & { disabled: boolean }) {
  const { t } = useTranslation();
  const [connection] = useState(() => apiClient.captureConnection());
  const mounted = useRef(false);
  const writing = useRef(false);
  const retry = useRef<{
    failed: Set<string>;
    search: string;
    page: number;
    revision: number;
  } | null>(null);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const notify = useNotificationStore((s) => s.showNotification);
  const [rows, setRows] = useState<ProxyBindingStatus[]>([]);
  const [pagination, setPagination] = useState<RegionPagination | null>(null);
  const [page, setPage] = useState(1),
    [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false),
    [rebinding, setRebinding] = useState(false),
    [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<ProxyBindingStatus | null>(null);
  const labels = useMemo(
    () => proxyCredentialLabels(rows, t('proxy_pools.binding_auth')),
    [rows, t]
  );
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (disabled) return;
    const a = new AbortController();
    const pending = retry.current;
    retry.current = null;
    setLoading(true);
    setError('');
    setRows([]);
    setPagination(null);
    setSelected(new Set());
    setDetail(null);
    const timer = setTimeout(() => {
      void proxyPoolsApi
        .getBindingsPage(connection, page, search, a.signal)
        .then((r) => {
          if (a.signal.aborted || !mounted.current) return;
          setRows(r.bindings);
          setPagination(r.pagination ?? null);
          if (
            pending &&
            pending.page === (r.pagination?.page ?? page) &&
            pending.search === search &&
            pending.revision === revision
          ) {
            const ids = r.bindings.map((row) => row.auth_id).filter((id) => pending.failed.has(id));
            setSelected(new Set(ids));
          }
        })
        .catch((e) => {
          if (!a.signal.aborted && mounted.current) setError((e as Error).message);
        })
        .finally(() => {
          if (!a.signal.aborted && mounted.current) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      a.abort();
    };
  }, [connection, disabled, page, search, revision, reload]);
  const rebind = async () => {
    if (!mounted.current || writing.current || !selected.size || loading || disabled) return;
    writing.current = true;
    setRebinding(true);
    setError('');
    try {
      const results = await proxyPoolsApi.rebind({ auth_ids: [...selected] }, connection);
      if (!mounted.current) return;
      // Only an explicit success on the selected credential acknowledges the write.
      const remaining = new Set(selected);
      for (const result of results) if (result.updated === true) remaining.delete(result.auth_id);
      const failed = remaining.size;
      retry.current = failed
        ? { page: pagination?.page ?? page, search, revision, failed: remaining }
        : null;
      notify(
        t(failed ? 'proxy_pools.rebind_partial' : 'proxy_pools.rebind_success', {
          failed,
          total: selected.size,
        }),
        failed ? 'warning' : 'success'
      );
      setSelected(new Set());
      setReload((n) => n + 1);
      onRebound();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      writing.current = false;
      if (mounted.current) setRebinding(false);
    }
  };
  return {
    t,
    disabled,
    loading,
    rebinding,
    selected,
    setSelected,
    rebind,
    search,
    setSearch,
    page: pagination?.page ?? page,
    setPage,
    error,
    rows,
    detail,
    setDetail,
    pagination,
    labels,
  };
}

function ConnectionBindings(props: PanelProps & { disabled: boolean }) {
  const {
    t,
    disabled,
    loading,
    rebinding,
    selected,
    setSelected,
    rebind,
    search,
    setSearch,
    page,
    setPage,
    error,
    rows,
    detail,
    setDetail,
    pagination,
    labels,
  } = useBindings(props);
  const formatTime = (value?: string) => (value ? new Date(value).toLocaleString() : '—');
  return (
    <section className={styles.viewSection}>
      <div className={styles.sectionHeader}>
        <div>
          <h2>{t('proxy_pools.bindings_title')}</h2>
          <p>{t('region_status.binding_hint')}</p>
        </div>
        <Button
          onClick={() => void rebind()}
          loading={rebinding}
          disabled={disabled || loading || !selected.size}
        >
          {t('proxy_pools.rebind_selected', { count: selected.size })}
        </Button>
      </div>
      <Input
        label={t('region_status.search')}
        placeholder={t('region_status.search_hint')}
        value={search}
        disabled={disabled || rebinding}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
      />
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">{t('common.loading')}</p>
      ) : rows.length === 0 ? (
        <div className={styles.emptyState}>{t('proxy_pools.bindings_empty')}</div>
      ) : (
        <div className={styles.bindingTableWrap}>
          <table className={`${styles.bindingTable} ${styles.regionBindingTable}`}>
            <thead>
              <tr>
                <th>
                  <SelectionCheckbox
                    checked={!!rows.length && selected.size === rows.length}
                    onChange={(checked) =>
                      setSelected(checked ? new Set(rows.map((r) => r.auth_id)) : new Set())
                    }
                    ariaLabel={t('region_status.select_page')}
                    disabled={rebinding}
                  />
                </th>
                {[
                  'proxy_pools.binding_auth',
                  'proxy_pools.binding_pool',
                  'proxy_pools.binding_exit',
                  'region_status.timezone',
                  'region_status.language',
                  'proxy_pools.binding_health',
                  'region_status.details',
                ].map((k) => (
                  <th key={k}>{t(k)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.binding_id || row.auth_id}>
                  <td>
                    <SelectionCheckbox
                      checked={selected.has(row.auth_id)}
                      ariaLabel={labels[i]}
                      disabled={rebinding}
                      onChange={() =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(row.auth_id)) next.delete(row.auth_id);
                          else next.add(row.auth_id);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td>
                    <strong title={row.auth_index}>{labels[i]}</strong>
                    <span>{row.provider || '—'}</span>
                  </td>
                  <td>
                    {row.direct ? (
                      t('proxy_pools.rule_target_direct')
                    ) : (
                      <>
                        <strong>{row.pool || '—'}</strong>
                        <span>
                          {row.entry || '—'}
                          {row.port ? `:${row.port}` : ''}
                        </span>
                      </>
                    )}
                  </td>
                  <td>
                    {row.direct ? (
                      '—'
                    ) : (
                      <>
                        <strong>{row.ip || '—'}</strong>
                        <span>{row.loc || '—'}</span>
                      </>
                    )}
                  </td>
                  <td>
                    <ProxyRegionFieldStatus
                      field={row.application?.timezone}
                      authDisabled={row.application?.auth_disabled}
                    />
                  </td>
                  <td>
                    <ProxyRegionFieldStatus
                      field={row.application?.language}
                      authDisabled={row.application?.auth_disabled}
                    />
                  </td>
                  <td>
                    <strong
                      className={
                        row.healthy === true
                          ? styles.healthGood
                          : row.healthy === false
                            ? styles.healthBad
                            : styles.healthUnknown
                      }
                    >
                      {t(
                        `proxy_pools.health.${row.direct ? 'not_applicable' : row.healthy === true ? 'healthy' : row.healthy === false ? 'unhealthy' : 'unknown'}`
                      )}
                    </strong>
                    <span>{row.direct ? '—' : `${row.elapsed_ms ?? '—'} ms`}</span>
                    <span>{formatTime(row.last_check_at)}</span>
                  </td>
                  <td>
                    <Button size="sm" variant="secondary" onClick={() => setDetail(row)}>
                      {t('region_status.details')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={regionStyles.pagination}>
        <span>{t('region_status.matches', { count: pagination?.total ?? 0 })}</span>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || loading || rebinding || page <= 1}
          onClick={() => setPage(page - 1)}
        >
          {t('proxy_ip.previous_page')}
        </Button>
        <span>
          {page} / {pagination?.total_pages ?? 1}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={
            disabled || loading || rebinding || !pagination || page >= pagination.total_pages
          }
          onClick={() => setPage(page + 1)}
        >
          {t('proxy_ip.next_page')}
        </Button>
      </div>
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={t('region_status.details')}
        width={720}
      >
        {detail && (
          <>
            <p className={regionStyles.hint}>
              <strong>{labels[rows.indexOf(detail)]}</strong>
              <br />
              {t('credential_target.id')} <code>{detail.auth_index || detail.auth_id}</code>
            </p>
            <ProxyRegionApplicationDetails value={detail.application} />
          </>
        )}
      </Modal>
    </section>
  );
}
