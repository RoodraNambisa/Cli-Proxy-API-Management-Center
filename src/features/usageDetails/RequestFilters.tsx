import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconX } from '@/components/ui/icons';
import { usageApi } from '@/services/api/usage';
import type { UsageAuthSummary, UsageExecutionFilter } from '@/types';
import { normalizeUsageSourceId } from '@/utils/usage';
import {
  credentialIndex,
  credentialName,
  distinctNames,
  matchesCredential,
  readableName,
  sourceText,
  unnamedCredential,
} from './credentialLabels';
import { ALL_FILTER, FAILED_FILTER, SUCCESS_FILTER } from './requestDetailsQuery';
import type { RequestEventsDetailsCardProps, useEventRows } from './rows';
import type { useDetailFilters } from './useDetailFilters';
import styles from './Details.module.scss';

interface Props extends ReturnType<typeof useEventRows> {
  filters: ReturnType<typeof useDetailFilters>;
  data: RequestEventsDetailsCardProps;
  pathSupported: boolean;
  loaded: boolean;
  filtersSupported: boolean;
  websocketFiltersSupported: boolean;
}
const quick = ['all', 'persistent', 'updates', 'switched', 'changed', 'retried', 'issues'] as const;
const extra = ['compatibility', 'echoed', 'unreported'] as const;
const websocket = ['websocket', 'ws_recovery'] as const;
export function RequestFilters({
  data,
  filters,
  rows,
  sourceInfoMap,
  authFileMap,
  channels,
  pathSupported,
  loaded,
  filtersSupported,
  websocketFiltersSupported,
}: Props) {
  const { t } = useTranslation();
  const { range, availableModels, availableSources, authSummaries } = data;
  const {
    modelFilter,
    selectedSource,
    selectedAuth,
    authSearch,
    authIndexFilter,
    sourceSearch,
    resultFilter,
    pathSearch,
    execution,
    session,
  } = filters;
  const more = [
    ...(filtersSupported ? extra : []),
    ...(websocketFiltersSupported ? websocket : []),
  ];
  const moreFilter = more.find((item) => item === execution);
  const executionOptions: UsageExecutionFilter[] = filtersSupported ? [...quick] : [];
  if (!filtersSupported && (websocketFiltersSupported || execution !== 'all')) {
    executionOptions.push('all');
    if (execution !== 'all' && !websocket.some((item) => item === execution))
      executionOptions.push(execution);
  }
  const [remoteSources, setRemoteSources] = useState<{
    range: typeof range;
    initial: string[];
    matches: string[];
  }>();
  const [sourceFacetsLoading, setSourceFacetsLoading] = useState(false);
  const [sourceFacetsUnsupported, setSourceFacetsUnsupported] = useState(false);
  const sourceFacetsControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (sourceFacetsUnsupported) return;
    const timer = window.setTimeout(() => {
      sourceFacetsControllerRef.current?.abort();
      const controller = new AbortController();
      sourceFacetsControllerRef.current = controller;
      setSourceFacetsLoading(true);
      void usageApi
        .getUsageFacets(
          { ...range, kind: 'source', q: sourceSearch.trim(), limit: 100 },
          { signal: controller.signal }
        )
        .then((response) => {
          if (controller.signal.aborted) return;
          const values = (response.items ?? [])
            .map((item) => String(item.value ?? '').trim())
            .filter(Boolean);
          // The server searches source values. Keep the initial page to search
          // locally resolved account and channel names as well.
          setRemoteSources((previous) => ({
            range,
            initial: !sourceSearch.trim() ? values : previous?.range === range ? previous.initial : [],
            matches: sourceSearch.trim() ? values : [],
          }));
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          const status =
            error && typeof error === 'object' && 'status' in error
              ? Number((error as { status?: unknown }).status)
              : undefined;
          if (status === 404) setSourceFacetsUnsupported(true);
        })
        .finally(() => {
          if (sourceFacetsControllerRef.current === controller) {
            sourceFacetsControllerRef.current = null;
            setSourceFacetsLoading(false);
          }
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      sourceFacetsControllerRef.current?.abort();
    };
  }, [range, sourceFacetsUnsupported, sourceSearch]);

  const authQuery = useMemo(() => {
    const q = authSearch.trim();
    return q ? { ...range, q, paged: true, page: 1, page_size: 50 } : null;
  }, [authSearch, range]);
  const [matches, setMatches] = useState<{ query: typeof authQuery; rows: UsageAuthSummary[] }>();
  useEffect(() => {
    if (!authQuery) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const result = await usageApi
        .getUsageAuths(authQuery, { signal: controller.signal })
        .catch(() => null);
      if (!controller.signal.aborted) {
        setMatches({ query: authQuery, rows: result?.auths?.slice(0, authQuery.page_size) ?? [] });
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [authQuery]);

  const modelOptions = useMemo(() => {
    const values = new Set(
      [...availableModels, ...rows.map((row) => row.model)]
        .map((model) => model.trim())
        .filter((model) => model && model !== '-')
    );
    if (modelFilter !== ALL_FILTER) values.add(modelFilter);
    return [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(values).map((model) => ({ value: model, label: model })),
    ];
  }, [availableModels, modelFilter, rows, t]);

  const { sourceOptions, sourceValues, sourceFilter } = useMemo(() => {
    const search = sourceSearch.trim().toLowerCase();
    const names = new Map<string, string>();
    const bySource = new Map<string, string | null>();
    const matchingRows = new Set<string>();
    for (const row of rows) {
      const raw = row.sourceFilterValue;
      if (!raw) continue;
      const previous = bySource.get(raw);
      bySource.set(raw, previous === undefined || previous === row.source ? row.source : null);
      if (row.authIndex.toLowerCase().includes(search)) matchingRows.add(raw);
    }
    const remote = remoteSources?.range === range ? remoteSources : undefined;
    const sources = new Set([
      ...availableSources.map((source) => source.trim()),
      ...(remote?.initial ?? []),
      ...(remote?.matches ?? []),
      ...bySource.keys(),
    ]);
    if (selectedSource) sources.add(selectedSource.raw);
    const sourceValues = new Map<string, string>();
    let sourceFilter = ALL_FILTER;
    for (const raw of sources) {
      if (!raw || !sourceInfoMap) continue;
      const key = normalizeUsageSourceId(raw);
      const selected = selectedSource?.raw === raw;
      const text = sourceText(key, sourceInfoMap);
      const label =
        bySource.get(raw) ||
        readableName(sourceInfoMap.bySource.get(key)?.displayName) ||
        (selected && selectedSource.label) ||
        text ||
        t('usage_stats.request_events_source');
      if (
        !selected &&
        !matchingRows.has(raw) &&
        ![label, key, text].some((value) => value.toLowerCase().includes(search))
      )
        continue;
      // Different original values can normalize to the same masked source.
      // Keep the exact value private and use a page-local token in the select.
      const value = '#' + (sourceValues.size + 1);
      sourceValues.set(value, raw);
      names.set(value, label);
      if (selected) sourceFilter = value;
    }
    const sourceOptions = [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(distinctNames(names), ([value, label]) => ({ value, label })),
    ];
    return { sourceOptions, sourceValues, sourceFilter };
  }, [availableSources, range, remoteSources, rows, selectedSource, sourceInfoMap, sourceSearch, t]);

  const authIndexOptions = useMemo(() => {
    const search = authSearch.trim().toLowerCase();
    const names = new Map<string, string>();
    const matching = new Set<string>();
    const fallback = t('usage_stats.credential_name');
    const summaries =
      matches?.query === authQuery ? [...authSummaries, ...matches.rows] : authSummaries;
    for (const auth of summaries) {
      const id = credentialIndex(auth.auth_index ?? auth.authIndex);
      if (!id) continue;
      const name = channels?.get(id) || credentialName(auth) || authFileMap.get(id)?.name;
      if (name || !names.has(id)) names.set(id, name || '');
      if (matchesCredential(auth, search)) matching.add(id);
    }
    for (const row of rows) {
      const id = credentialIndex(row.authIndex);
      if (!id) continue;
      const name = names.get(id) || authFileMap.get(id)?.name;
      const hasAccount = row.source.includes('@') || /\.json$/i.test(row.source);
      const useSource = !!row.sourceType || hasAccount || id.length > 8;
      names.set(id, name || (useSource ? row.source : unnamedCredential(id, fallback)));
      if (row.source.toLowerCase().includes(search)) matching.add(id);
    }
    if (search) {
      channels?.forEach((name, id) => {
        if (name && (name.toLowerCase().includes(search) || id.toLowerCase().includes(search))) {
          names.set(id, name);
        }
      });
    }
    if (selectedAuth && !names.get(selectedAuth.value)) {
      names.set(selectedAuth.value, selectedAuth.label);
    }
    names.forEach((name, id) => {
      if (!name) names.set(id, unnamedCredential(id, fallback));
    });
    return [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(distinctNames(names), ([value, label]) => ({ value, label })).filter(
        ({ value, label }) =>
          value === authIndexFilter ||
          matching.has(value) ||
          value.toLowerCase().includes(search) ||
          label.toLowerCase().includes(search)
      ),
    ];
  }, [
    authFileMap,
    authIndexFilter,
    authQuery,
    authSearch,
    authSummaries,
    channels,
    matches,
    rows,
    selectedAuth,
    t,
  ]);

  const resultOptions = useMemo(
    () => [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      { value: SUCCESS_FILTER, label: t('stats.success') },
      { value: FAILED_FILTER, label: t('stats.failure') },
    ],
    [t]
  );

  const select = (
    kind: string,
    current: string,
    opts: { value: string; label: string }[],
    set: (v: string) => void
  ) => {
    const title = t('usage_stats.request_events_filter_' + kind);
    return (
      <div className={styles.field}>
        <span>{title}</span>
        <Select value={current} options={opts} onChange={set} ariaLabel={title} fullWidth />
      </div>
    );
  };
  return (
    <>
      <div className={styles.filters}>
        <div className={styles.field}>
          <span>{t('usage_stats.request_path_filter')}</span>
          <Input
            aria-label={t('usage_stats.request_path_filter')}
            placeholder={t('usage_stats.request_path_placeholder')}
            value={pathSearch}
            disabled={!pathSupported}
            onChange={(ev) => filters.setPathSearch(ev.target.value)}
          />
          {!pathSupported && pathSearch.trim() && (
            <button type="button" onClick={filters.clearPath}>
              {t('usage_stats.clear_filters')} · {t('usage_stats.request_path_filter')}
            </button>
          )}
          {loaded && !pathSupported && <small>{t('usage_stats.request_path_unsupported')}</small>}
        </div>
        {select('model', modelFilter, modelOptions, filters.setModelFilter)}
        <div className={styles.field}>
          <span>{t('usage_stats.request_events_filter_source')}</span>
          <div className={styles.source} aria-busy={sourceFacetsLoading}>
            <Input
              value={sourceSearch}
              onChange={(ev) => filters.setSourceSearch(ev.target.value)}
              aria-label={t('usage_stats.request_events_source_search')}
              placeholder={t('usage_stats.request_events_source_search')}
            />
            <Select
              value={sourceFilter}
              options={sourceOptions}
              ariaLabel={t('usage_stats.request_events_filter_source')}
              onChange={(key) => {
                const raw = sourceValues.get(key);
                const option = sourceOptions.find(({ value }) => value === key);
                filters.setSelectedSource(raw && option ? { ...option, raw } : undefined);
              }}
              fullWidth
            />
          </div>
        </div>
        <div className={styles.field}>
          <span>{t('usage_stats.request_events_filter_auth_index')}</span>
          <div className={styles.source} aria-busy={!!authQuery && matches?.query !== authQuery}>
            <Input
              value={authSearch}
              onChange={(ev) => filters.setAuthSearch(ev.target.value)}
              aria-label={t('usage_stats.request_events_credential_search')}
              placeholder={t('usage_stats.request_events_credential_search')}
            />
            <Select
              value={authIndexFilter}
              options={authIndexOptions}
              ariaLabel={t('usage_stats.request_events_filter_auth_index')}
              onChange={(id) =>
                filters.setSelectedAuth(
                  id === ALL_FILTER ? undefined : authIndexOptions.find((option) => option.value === id)
                )
              }
              fullWidth
            />
          </div>
        </div>
        {select('result', resultFilter, resultOptions, filters.setResultFilter)}
      </div>
      {(executionOptions.length > 0 || session) && (
        <div className={styles.quick} role="group" aria-label={t('detail_desk.quick')}>
          {executionOptions.map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={execution === item}
              disabled={!filtersSupported && item !== 'all'}
              onClick={() => filters.setExecution(item)}
            >
              {t('detail_desk.filter_' + item)}
            </button>
          ))}
          {more.length > 0 && (
            <Select
              value={moreFilter ?? ''}
              fullWidth={false}
              options={more.map((value) => ({ value, label: t('detail_desk.filter_' + value) }))}
              placeholder={t('detail_desk.more')}
              ariaLabel={t('detail_desk.more')}
              className={moreFilter ? styles.focusFilter : styles.moreFilter}
              onChange={(key) => filters.setExecution(more.find((x) => x === key) ?? 'all')}
            />
          )}
          {session && (
            <button
              type="button"
              className={styles.session}
              aria-label={t('detail_desk.stop_session')}
              title={t('detail_desk.stop_session')}
              onClick={() => filters.setSession(undefined)}
            >
              <span>{t('detail_desk.this_session')}</span>
              <IconX size={14} />
            </button>
          )}
        </div>
      )}
    </>
  );
}
