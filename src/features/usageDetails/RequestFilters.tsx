import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconX } from '@/components/ui/icons';
import { usageApi } from '@/services/api/usage';
import { resolveSourceDisplay } from '@/utils/sourceResolver';
import { normalizeUsageSourceId, normalizeAuthIndex } from '@/utils/usage';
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
}
const quick = ['all', 'persistent', 'updates', 'switched', 'changed', 'retried', 'issues'] as const;
const more = ['compatibility', 'echoed', 'unreported'] as const;
export function RequestFilters({
  data,
  filters,
  rows,
  sourceInfoMap,
  authFileMap,
  pathSupported,
  loaded,
  filtersSupported,
}: Props) {
  const { t } = useTranslation();
  const { range, availableModels, availableSources, authSummaries } = data;
  const {
    modelFilter,
    sourceFilter,
    authIndexFilter,
    sourceSearch,
    resultFilter,
    pathSearch,
    execution,
    session,
  } = filters;
  const moreFilter = more.find((item) => item === execution);
  const executionOptions = filtersSupported
    ? quick
    : execution === 'all'
      ? []
      : (['all', execution] as const);
  const [remoteSources, setRemoteSources] = useState<string[]>([]);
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
          setRemoteSources(
            (response.items ?? []).map((item) => String(item.value ?? '').trim()).filter(Boolean)
          );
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

  const { sourceOptions, sourceValues } = useMemo(() => {
    const sourceValues = new Map<string, string>();
    if (!sourceInfoMap) return { sourceOptions: [], sourceValues };
    const optionMap = new Map<string, string>();
    [...availableSources, ...remoteSources].forEach((source) => {
      const sourceFilterValue = source.trim();
      const sourceFilterKey = normalizeUsageSourceId(sourceFilterValue);
      if (!sourceFilterValue || !sourceFilterKey) return;
      sourceValues.set(sourceFilterKey, sourceFilterValue);
      const sourceInfo = resolveSourceDisplay(sourceFilterKey, null, sourceInfoMap, authFileMap);
      optionMap.set(sourceFilterKey, sourceInfo.displayName);
    });
    rows.forEach((row) => {
      if (row.sourceFilterValue) {
        sourceValues.set(row.sourceFilterKey, row.sourceFilterValue);
      }
      if (row.sourceFilterValue && row.sourceFilterKey && !optionMap.has(row.sourceFilterKey)) {
        optionMap.set(row.sourceFilterKey, row.source);
      }
    });
    if (sourceFilter !== ALL_FILTER && !optionMap.has(sourceFilter)) {
      optionMap.set(sourceFilter, sourceFilter);
    }

    const labelCounts = new Map<string, number>();
    optionMap.forEach((label) => labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1));

    const sourceOptions = [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(optionMap.entries()).map(([value, label]) => ({
        value,
        label: (labelCounts.get(label) ?? 0) > 1 ? `${label} · ${value}` : label,
      })),
    ];
    return { sourceOptions, sourceValues };
  }, [authFileMap, availableSources, remoteSources, rows, sourceFilter, sourceInfoMap, t]);

  const authIndexOptions = useMemo(() => {
    const values = new Set(
      [
        ...authSummaries.map((auth) => auth.auth_index ?? auth.authIndex ?? ''),
        ...rows.map((row) => row.authIndex),
      ]
        .map((authIndex) => normalizeAuthIndex(authIndex))
        .filter((authIndex): authIndex is string => Boolean(authIndex) && authIndex !== '-')
    );
    if (authIndexFilter !== ALL_FILTER) values.add(authIndexFilter);
    return [
      { value: ALL_FILTER, label: t('usage_stats.filter_all') },
      ...Array.from(values, (authIndex) => {
        const name = authFileMap.get(authIndex)?.name;
        return {
          value: authIndex,
          label: name && name !== authIndex ? name + ' · ' + authIndex : authIndex,
        };
      }),
    ];
  }, [authFileMap, authIndexFilter, authSummaries, rows, t]);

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
                filters.setSourceFilter(key);
                filters.setSourceValue(sourceValues.get(key));
              }}
              fullWidth
            />
          </div>
        </div>
        {select('auth_index', authIndexFilter, authIndexOptions, filters.setAuthIndexFilter)}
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
          {filtersSupported && (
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
