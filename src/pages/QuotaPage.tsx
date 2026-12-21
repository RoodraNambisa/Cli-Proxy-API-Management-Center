import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useAuthStore, useQuotaStore } from '@/stores';
import { authFilesApi } from '@/services/api';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { IconChartLine, IconSearch, IconX } from '@/components/ui/icons';
import {
  QuotaSection,
  ANTIGRAVITY_CONFIG,
  CLAUDE_CONFIG,
  CODEX_CONFIG,
  KIMI_CONFIG,
  XAI_CONFIG,
  type QuotaConfig,
} from '@/components/quota';
import type { QuotaStatusState } from '@/components/quota/QuotaCard';
import type { QuotaSectionProps } from '@/components/quota/QuotaSection';
import { GOOGLE_ULTRA_CONFIG } from '@/features/quota/providers/googleUltra/data';
import { GoogleUltraQuotaSection } from '@/features/quota/providers/googleUltra/GoogleUltraQuotaSection';
import { matchesQuotaSearch } from '@/features/quota/quotaSearch';
import type { AuthFileItem } from '@/types';
import styles from '@/styles/views/QuotaPage.module.scss';

function quotaProvider<State extends QuotaStatusState, Data, Reset>(
  config: QuotaConfig<State, Data, Reset>
) {
  return {
    type: config.type,
    i18nPrefix: config.i18nPrefix,
    filter: config.filterFn,
    Section: (props: QuotaSectionProps) => <QuotaSection config={config} {...props} />,
  };
}

const providers = [
  quotaProvider(CLAUDE_CONFIG),
  quotaProvider(ANTIGRAVITY_CONFIG),
  quotaProvider(CODEX_CONFIG),
  quotaProvider(KIMI_CONFIG),
  quotaProvider(XAI_CONFIG),
  {
    type: GOOGLE_ULTRA_CONFIG.type,
    i18nPrefix: GOOGLE_ULTRA_CONFIG.i18nPrefix,
    filter: GOOGLE_ULTRA_CONFIG.filterFn,
    Section: GoogleUltraQuotaSection,
  },
];

export function QuotaPage() {
  const generation = useQuotaStore((state) => state.generation);
  return <QuotaWorkspace key={generation} />;
}

function QuotaWorkspace() {
  const { t } = useTranslation();
  const current = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const reconcileFiles = useQuotaStore((state) => state.reconcileFiles);
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('provider')?.trim().toLowerCase();
  const provider = requested === 'grok' || requested === 'x-ai' ? 'xai' : requested;
  const selected = providers.find(({ type }) => type === provider);
  const [files, setFiles] = useState<AuthFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const pending = useRef<AbortController | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const initialProvider = useRef(selected?.type);
  const selectedGroup = useRef<HTMLDivElement>(null);
  const enabled = current && connected;

  const refreshFiles = useCallback(async () => {
    if (!enabled) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError('');
    const message = (reason: unknown) =>
      reason instanceof Error ? reason.message : t('notification.refresh_failed');
    try {
      const response = await authFilesApi.list(undefined, signal);
      if (signal.aborted) return;
      const latest = response.files ?? [];
      reconcileFiles(latest.filter((file) => providers.some((entry) => entry.filter(file))));
      setFiles(latest);
      return latest;
    } catch (reason) {
      if (!signal.aborted) setError(message(reason));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [enabled, reconcileFiles, t]);

  useHeaderRefresh(async () => {
    await refreshFiles();
  }, enabled);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || !enabled) return;
      setFiles([]);
      void refreshFiles();
    });
    return () => {
      cancelled = true;
      pending.current?.abort();
    };
  }, [refreshFiles, enabled]);

  useEffect(() => {
    if (!enabled || loading || !initialProvider.current) return;
    const target = selectedGroup.current;
    initialProvider.current = undefined;
    if (!target || target.hidden || searchRef.current?.contains(document.activeElement)) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  }, [enabled, loading]);

  const selectProvider = (type?: string) => {
    initialProvider.current = undefined;
    const params = new URLSearchParams(searchParams);
    if (type) params.set('provider', type);
    else params.delete('provider');
    setSearchParams(params, { replace: true });
  };

  // Only the matching subset changes during search. Each section keeps its full cache.
  const groups = useMemo(
    () =>
      providers.map((entry) => ({
        ...entry,
        sectionFiles: files.filter(entry.filter),
      })),
    [files]
  );
  const term = search.trim().toLowerCase();
  const results = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        visibleFiles: term
          ? group.sectionFiles.filter((file) => matchesQuotaSearch(file, term, group.type))
          : group.sectionFiles,
      })),
    [groups, term]
  );
  const total = results.reduce((count, group) => count + group.visibleFiles.length, 0);
  const matches = selected
    ? results.find(({ type }) => type === selected.type)?.visibleFiles.length
    : total;

  const clearSearch = () => {
    setSearch('');
    searchRef.current?.querySelector('input')?.focus();
  };

  return (
    <div className={styles.container}>
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{t('quota_management.title')}</h1>
        <Link to="/quota/codex-analytics">
          <IconChartLine size={16} />
          {t('quota_management.codex_analytics')}
        </Link>
      </header>
      <div className={styles.searchPanel} ref={searchRef}>
        <Input
          aria-label={t('quota_management.search_label')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) clearSearch();
          }}
          placeholder={t('quota_management.search_placeholder')}
          autoComplete="off"
          rightElement={
            search ? (
              <button
                type="button"
                className={styles.searchClear}
                aria-label={t('console_overview.clear_search')}
                onClick={clearSearch}
              >
                <IconX size={16} />
              </button>
            ) : (
              <IconSearch size={16} className={styles.searchIcon} />
            )
          }
        />
        <div className={styles.filters} role="group" aria-label={t('nav.ai_providers')}>
          <button type="button" aria-pressed={!selected} onClick={() => selectProvider()}>
            {t('auth_files.filter_all')} <span>{total}</span>
          </button>
          {results.map(({ type, visibleFiles }) => (
            <button
              key={type}
              type="button"
              aria-pressed={selected?.type === type}
              onClick={() => selectProvider(type)}
            >
              {t(`auth_files.filter_${type}`)} <span>{visibleFiles.length}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className={styles.errorBox} role="alert">
          {error}
          <Button variant="ghost" size="sm" disabled={!enabled || loading} onClick={refreshFiles}>
            {t('common.refresh')}
          </Button>
        </div>
      )}
      <div className={styles.results} aria-busy={enabled && loading}>
        {!connected ? (
          <span role="status">{t('common.disconnected')}</span>
        ) : loading && !files.length ? (
          <span role="status">{t('common.loading')}</span>
        ) : (
          !matches &&
          (!error || files.length > 0) && (
            <EmptyState
              title={
                term
                  ? t('quota_management.search_empty_title')
                  : selected
                    ? t(`${selected.i18nPrefix}.empty_title`)
                    : t('console_overview.quota_empty')
              }
              description={!term && selected ? t(`${selected.i18nPrefix}.empty_desc`) : undefined}
              action={
                term ? (
                  <Button variant="secondary" size="sm" onClick={clearSearch}>
                    {t('console_overview.clear_search')}
                  </Button>
                ) : (
                  <Link
                    className="btn btn-secondary btn-sm"
                    to={
                      selected
                        ? `/auth-files?provider=${selected.type}&source=file`
                        : '/auth-files?source=file'
                    }
                  >
                    {t('nav.auth_files')}
                  </Link>
                )
              }
            />
          )
        )}
        {results.map(({ type, Section, sectionFiles, visibleFiles }) => (
          <div
            id={`quota-provider-${type}`}
            key={type}
            ref={selected?.type === type ? selectedGroup : undefined}
            className={styles.providerAnchor}
            hidden={
              !connected ||
              (selected !== undefined && selected.type !== type) ||
              !visibleFiles.length
            }
            role="region"
            aria-label={t(`auth_files.filter_${type}`)}
            tabIndex={-1}
          >
            <Section
              sectionFiles={sectionFiles}
              visibleFiles={visibleFiles}
              active={connected && (!selected || selected.type === type)}
              loading={loading || !enabled}
              disabled={!enabled}
              refreshFiles={refreshFiles}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
