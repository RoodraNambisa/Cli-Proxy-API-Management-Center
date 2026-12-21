import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconRefreshCw } from '@/components/ui/icons';
import { authFilesApi } from '@/services/api';
import type { AuthFileItem, AuthFilesResponse } from '@/types';
import { buildCredentialOptions, codexQuery, getAuthFileKey } from './codexCredentials';
import { SegmentedControl } from './SegmentedControl';
import type { AnalyticsRange, RangePreset } from './useCodexAnalytics';
import styles from '@/styles/views/CodexAnalyticsPage.module.scss';

type CredentialSelection = {
  initial: AuthFilesResponse;
  selected: AuthFileItem | null;
  onSelect: (file: AuthFileItem) => void;
};

function CodexCredentialSelect({
  initial,
  selected,
  onSelect,
  disabled,
}: CredentialSelection & { disabled: boolean }) {
  const { t } = useTranslation();
  const descriptionId = useId();
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [result, setResult] = useState<{ query: typeof query; data?: AuthFilesResponse }>();
  const search = query.search.trim();
  const remote = Boolean(initial.pagination?.enabled) && (initial.pagination?.total_pages ?? 1) > 1;
  const lookup = remote && (search !== '' || query.page > 1);
  const response = lookup ? (result?.query === query ? result.data : undefined) : initial;
  const pending = lookup && result?.query !== query;
  const page = response?.pagination?.page ?? query.page;
  const pages = response?.pagination?.total_pages ?? 1;

  useEffect(() => {
    if (!lookup) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await authFilesApi.listPaged(
          { ...codexQuery, search, page: query.page },
          undefined,
          abort.signal
        );
        if (!abort.signal.aborted) setResult({ query, data });
      } catch {
        if (!abort.signal.aborted) setResult({ query });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [lookup, query, search]);

  const {
    files,
    options,
    selectedLabel: label,
    selectedKey,
    matches,
  } = useMemo(
    () => buildCredentialOptions(response, selected, search, remote),
    [response, selected, search, remote]
  );
  const selectedLabel = label || t('codex_analytics.auth_placeholder');
  const searchLabel = t('codex_analytics.auth_search');

  return (
    <div className={styles.authPicker}>
      <Input
        type="search"
        aria-label={searchLabel}
        placeholder={searchLabel}
        value={query.search}
        onChange={(event) => setQuery({ search: event.target.value, page: 1 })}
      />
      <div
        className={styles.authSelect}
        title={[selectedLabel, selectedKey].filter(Boolean).join(' · ')}
      >
        <Select
          value={selectedKey}
          options={options}
          onChange={(value) => {
            const file = files.find((item) => getAuthFileKey(item) === value);
            if (file && value !== selectedKey) onSelect(file);
          }}
          placeholder={selectedLabel}
          disabled={disabled || !options.length}
          ariaLabel={t('codex_analytics.auth_label')}
          ariaDescribedBy={descriptionId}
        />
        <span id={descriptionId} hidden>
          {selectedLabel}
        </span>
      </div>
      {(search || pages > 1 || lookup) && (
        <div className={styles.authResults}>
          <span role="status">
            {pending
              ? t('common.loading')
              : !response
                ? t('codex_analytics.load_failed')
                : t('codex_analytics.auth_matches', { count: matches })}
          </span>
          {!pending && !response && (
            <Button size="sm" variant="ghost" onClick={() => setQuery({ ...query })}>
              {t('common.refresh')}
            </Button>
          )}
          {pages > 1 && (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={page <= 1}
                onClick={() => setQuery({ ...query, page: page - 1 })}
              >
                {t('codex_analytics.auth_previous')}
              </Button>
              <span>
                {page} / {pages}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={page >= pages}
                onClick={() => setQuery({ ...query, page: page + 1 })}
              >
                {t('codex_analytics.auth_next')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type FiltersProps = {
  credentials: CredentialSelection;
  range: AnalyticsRange;
  loading: boolean;
  lastRefreshedAt: Date | null;
  onRefresh: () => void;
  refreshDisabled: boolean;
};

export function CodexAnalyticsFilters({
  credentials,
  range,
  loading,
  lastRefreshedAt,
  onRefresh,
  refreshDisabled,
}: FiltersProps) {
  const { t } = useTranslation();
  const {
    rangePreset,
    setRangePreset,
    customStartDate,
    customEndDate,
    setCustomStartDate,
    setCustomEndDate,
    rangeError,
  } = range;
  const rangeOptions = useMemo<Array<{ value: RangePreset; label: string }>>(
    () => [
      { value: '7d', label: t('codex_analytics.range_7d') },
      { value: '30d', label: t('codex_analytics.range_30d') },
      { value: 'custom', label: t('codex_analytics.range_custom') },
    ],
    [t]
  );
  const lastUpdatedText = lastRefreshedAt
    ? t('codex_analytics.last_updated', {
        time: lastRefreshedAt.toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }),
      })
    : '';

  return (
    <div className={styles.filters}>
      <div className={styles.filterRow}>
        <CodexCredentialSelect {...credentials} disabled={loading} />
        <SegmentedControl
          value={rangePreset}
          options={rangeOptions}
          onChange={setRangePreset}
          disabled={loading}
          ariaLabel={t('codex_analytics.range_label')}
        />
        <div className={styles.refresh}>
          {lastUpdatedText && <span aria-live="polite">{lastUpdatedText}</span>}
          <button
            type="button"
            className={styles.iconButton}
            onClick={onRefresh}
            disabled={refreshDisabled}
            aria-label={t('codex_analytics.refresh')}
            title={t('codex_analytics.refresh')}
          >
            {loading ? (
              <span className="loading-spinner" aria-hidden />
            ) : (
              <IconRefreshCw size={16} aria-hidden />
            )}
          </button>
        </div>
      </div>
      {rangePreset === 'custom' && (
        <div className={styles.dateRow} title={t('codex_analytics.custom_range_hint')}>
          <Input
            type="date"
            label={t('codex_analytics.start_date')}
            value={customStartDate}
            readOnly={loading}
            onChange={(event) => setCustomStartDate(event.target.value)}
          />
          <Input
            type="date"
            label={t('codex_analytics.end_date')}
            value={customEndDate}
            readOnly={loading}
            onChange={(event) => setCustomEndDate(event.target.value)}
            error={rangeError || undefined}
          />
        </div>
      )}
    </div>
  );
}
