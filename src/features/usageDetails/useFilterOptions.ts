import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usageApi } from '@/services/api/usage';
import type { UsageAuthSummary, UsageRangeQuery } from '@/types';
import { buildCredentialOptions, buildSourceOptions, indexSources } from './filterOptions';
import { ALL_FILTER } from './requestDetailsQuery';
import type { RequestEventsDetailsCardProps, useEventRows } from './rows';
import type { useDetailFilters, Choice } from './useDetailFilters';

type FilterData = ReturnType<typeof useEventRows> & {
  sourceHeaderSupported?: boolean;
  filters: ReturnType<typeof useDetailFilters>;
  data: RequestEventsDetailsCardProps;
};

const noSources: readonly string[] = [];
const noCredentials: readonly UsageAuthSummary[] = [];

function useSourceFacets(
  range: UsageRangeQuery,
  term: string | null,
  setUnsupported: (unsupported: boolean) => void,
  privateSearch: boolean | undefined
) {
  // Only a confirmed legacy server may receive a picker term in the URL.
  const query = useMemo(
    () =>
      term === null || privateSearch === undefined
        ? null
        : { ...range, kind: 'source' as const, q: term, limit: 100 },
    [range, term, privateSearch]
  );
  const [loaded, setLoaded] = useState<{ query: typeof query; values: string[] }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await usageApi.getUsageFacets(query, {
          signal: controller.signal,
          privateSearch,
        });
        if (controller.signal.aborted) return;
        if (privateSearch && query.q && response.search_applied !== true) {
          // The independent initial page can still supply local channel matches.
          setLoaded({ query, values: [] });
          return;
        }
        const values = (response.items ?? [])
          .slice(0, query.limit)
          .map((item) => String(item.value ?? '').trim())
          .filter(Boolean);
        setLoaded({ query, values });
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        if (
          error &&
          typeof error === 'object' &&
          'status' in error &&
          Number(error.status) === 404
        ) {
          setUnsupported(true);
        } else {
          setLoaded({ query, values: [] });
        }
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, setUnsupported, privateSearch]);
  const ready = loaded?.query === query;
  return { values: ready ? loaded.values : noSources, loading: !!query && !ready };
}

function useSourceOptions(
  { rows, sourceInfoMap, data, filters, sourceHeaderSupported }: FilterData,
  expanded: boolean,
  all: string,
  fallback: string
) {
  const { range, availableSources } = data;
  const { sourceSearch, selectedSource, setSelectedSource } = filters;
  const [unsupported, setUnsupported] = useState(false);
  const enabled = expanded && !unsupported;
  // A server can upgrade in place. Revalidate a retained source by header before
  // the next interaction, but never move a private selection back into the URL.
  useLayoutEffect(() => {
    if (sourceHeaderSupported && selectedSource && !selectedSource.viaHeader) {
      setSelectedSource({ ...selectedSource, viaHeader: true });
    }
  }, [sourceHeaderSupported, selectedSource, setSelectedSource]);

  // The server matches raw values. Local channel names need the unfiltered page,
  // even if the user types before it arrives. Each request owns its cancellation.
  const initial = useSourceFacets(range, enabled ? '' : null, setUnsupported, sourceHeaderSupported);
  const matches = useSourceFacets(
    range,
    enabled ? sourceSearch.trim() || null : null,
    setUnsupported,
    sourceHeaderSupported
  );
  const selectedRaw = selectedSource?.raw;
  const sources = useMemo(() => {
    const values = new Set(availableSources.map((value) => value.trim()).filter(Boolean));
    for (const raw of initial.values) values.add(raw);
    for (const raw of matches.values) values.add(raw);
    for (const row of rows) if (row.sourceFilterValue) values.add(row.sourceFilterValue);
    if (selectedRaw) values.add(selectedRaw);
    return values;
  }, [availableSources, initial.values, matches.values, rows, selectedRaw]);

  const [previous, setPrevious] = useState(() => indexSources(sources));
  const current = useMemo(() => indexSources(sources, previous), [sources, previous]);
  if (current !== previous) setPrevious(current);

  const choices = useMemo(
    () =>
      buildSourceOptions({
        sources,
        ids: current.bySource,
        rows,
        sourceInfoMap,
        selected: selectedSource,
        search: sourceSearch,
        all,
        fallback,
      }),
    [sources, current, rows, sourceInfoMap, selectedSource, sourceSearch, all, fallback]
  );
  return { ...choices, sourceFacetsLoading: initial.loading || matches.loading };
}

function useCredentialOptions(
  { rows, authFileMap, channels, data, filters, sourceHeaderSupported }: FilterData,
  all: string,
  fallback: string
) {
  const { range, authSummaries } = data;
  const { authSearch, selectedAuth } = filters;
  const authQuery = useMemo(() => {
    const q = authSearch.trim();
    if (!q || sourceHeaderSupported === undefined) return null;
    return { ...range, q, paged: true, page: 1, page_size: 50 };
  }, [authSearch, range, sourceHeaderSupported]);
  const [matches, setMatches] = useState<{
    query: typeof authQuery;
    rows: UsageAuthSummary[];
    filtered: boolean;
  }>();
  useEffect(() => {
    if (!authQuery) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const result = await usageApi
        .getUsageAuths(authQuery, {
          signal: controller.signal,
          privateSearch: sourceHeaderSupported,
        })
        .catch(() => null);
      if (controller.signal.aborted) return;
      // Pagination alone cannot confirm that a proxy forwarded the search header.
      const confirmed = result?.search_applied === true;
      const legacy = sourceHeaderSupported === false;
      setMatches({
        query: authQuery,
        rows: legacy || confirmed ? (result?.auths?.slice(0, authQuery.page_size) ?? []) : [],
        // Unpaged legacy servers may ignore q. Filter their results locally.
        filtered: legacy ? result?.pagination?.enabled === true : confirmed,
      });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [authQuery, sourceHeaderSupported]);
  const remote = matches?.query === authQuery ? matches : undefined;
  const authIndexOptions = useMemo(
    () =>
      buildCredentialOptions({
        rows,
        authFileMap,
        channels,
        summaries: authSummaries,
        remote: remote?.rows ?? noCredentials,
        remoteFiltered: remote?.filtered,
        selected: selectedAuth,
        search: authSearch,
        all,
        fallback,
      }),
    [rows, authFileMap, channels, authSummaries, remote, selectedAuth, authSearch, all, fallback]
  );
  return { authIndexOptions, authLoading: !!authQuery && !remote };
}

export function useFilterOptions(props: FilterData, sourceEnabled: boolean) {
  const { t } = useTranslation();
  const {
    rows,
    data: { availableModels },
    filters: { modelFilter },
  } = props;
  const all = t('usage_stats.filter_all');
  const sources = useSourceOptions(
    props,
    sourceEnabled,
    all,
    t('usage_stats.request_events_source')
  );
  const credentials = useCredentialOptions(props, all, t('usage_stats.credential_name'));
  const modelOptions = useMemo(() => {
    const values = new Set(
      [...availableModels, ...rows.map((row) => row.model)]
        .map((model) => model.trim())
        .filter((model) => model && model !== '-')
    );
    if (modelFilter !== ALL_FILTER) values.add(modelFilter);
    return [
      { value: ALL_FILTER, label: all },
      ...Array.from(values).map((model) => ({ value: model, label: model })),
    ];
  }, [availableModels, modelFilter, rows, all]);
  return { modelOptions, ...sources, ...credentials };
}

export function useCallerOptions(range: RequestEventsDetailsCardProps['range'], selected?: Choice) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const q = search.trim();
  const query = useMemo(
    () => (open ? { ...range, kind: 'caller' as const, q, limit: 100 } : null),
    [range, q, open]
  );
  const [loaded, setLoaded] = useState<{ query: typeof query; items: Choice[]; failed: boolean }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        try {
          const data = await usageApi.getUsageFacets(query, { signal: controller.signal });
          if (controller.signal.aborted) return;
          if (data.kind !== 'caller' || (query.q && data.search_applied !== true)) {
            throw new Error('Unconfirmed caller search');
          }
          const items: Choice[] = [];
          for (const item of data.items ?? []) {
            if (
              typeof item.value === 'string' &&
              /^[0-9a-f]{32}$/.test(item.value) &&
              typeof item.label === 'string' &&
              item.label.trim()
            )
              items.push({ label: item.label, value: item.value });
          }
          setLoaded({ query, items, failed: false });
        } catch {
          if (!controller.signal.aborted) setLoaded({ query, items: [], failed: true });
        }
      },
      query.q ? 250 : 0
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const ready = loaded?.query === query;
  const options = [
    { value: ALL_FILTER, label: t('usage_stats.filter_all') },
    ...(ready ? loaded.items : []),
  ];
  // The closed trigger needs a label. While open, only actual matches belong
  // in the list, otherwise the previous selection can hide lookup failures.
  if (!open && selected) options.push(selected);
  return {
    options,
    search,
    setSearch,
    setOpen,
    loading: !!query && !ready,
    failed: !!query && ready && loaded.failed,
  };
}
