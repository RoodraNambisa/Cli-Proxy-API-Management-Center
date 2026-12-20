import { useEffect, useMemo, useState } from 'react';
import type { ProviderFormState } from '@/components/providers';
import { modelsApi } from '@/services/api';
import { areKeyValueEntriesEqual } from '@/utils/compare';
import { buildHeaderObject, hasHeader } from '@/utils/headers';
import type { ModelInfo } from '@/utils/models';
import { draftErrorMessage } from './codexEditForm';

type Source = Pick<ProviderFormState, 'apiKey' | 'baseUrl' | 'headers'>;
type Request = { baseUrl: string; apiKey?: string; headers: Record<string, string> };
type Discovery = {
  source?: Source;
  request?: Request;
  signature: string;
  endpoint: string;
  models: ModelInfo[];
  error: string;
  search: string;
  selected: Set<string>;
};

function emptyDiscovery(): Discovery {
  return { signature: '', endpoint: '', models: [], error: '', search: '', selected: new Set() };
}

function modelRequest({ baseUrl = '', apiKey, headers }: Source): Request {
  const custom = buildHeaderObject(headers);
  return {
    baseUrl,
    apiKey: hasHeader(custom, 'authorization') ? undefined : apiKey.trim() || undefined,
    headers: custom,
  };
}

function startDiscovery(source: Source, previousSignature = ''): Discovery {
  const request = modelRequest(source);
  const endpoint = modelsApi.buildV1ModelsEndpoint(request.baseUrl);
  const state = { ...emptyDiscovery(), source, endpoint };
  if (!endpoint || (!request.apiKey && !hasHeader(request.headers, 'authorization'))) return state;

  const headers = Object.entries(request.headers)
    .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map(([key, value]) => `${key}:${value}`)
    .join('|');
  const signature = `${endpoint}||${source.apiKey.trim()}||${headers}`;
  return { ...state, signature, request: previousSignature === signature ? undefined : request };
}

function matches(model: ModelInfo, term: string) {
  return (
    model.name.toLowerCase().includes(term) ||
    model.alias?.toLowerCase().includes(term) ||
    model.description?.toLowerCase().includes(term)
  );
}

export function useCodexModelDiscovery({ baseUrl, apiKey, headers }: Source) {
  const [state, setState] = useState(emptyDiscovery);
  const { source, request, models, selected, search } = state;
  if (
    source &&
    (source.baseUrl !== baseUrl ||
      source.apiKey !== apiKey ||
      !areKeyValueEntriesEqual(source.headers, headers))
  ) {
    setState(startDiscovery({ baseUrl, apiKey, headers }, state.signature));
  }

  // This API has no AbortSignal. Only publish the result to its owning request.
  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    const finish = (list: ModelInfo[], error = '') => {
      if (cancelled) return;
      const names = new Set(list.map((model) => model.name));
      setState((current) => {
        if (current.request !== request) return current;
        return {
          ...current,
          request: undefined,
          models: list,
          error,
          selected: new Set([...current.selected].filter((name) => names.has(name))),
        };
      });
    };
    void modelsApi
      .fetchV1ModelsViaApiCall(request.baseUrl, request.apiKey, request.headers)
      .then((list) => finish(list))
      .catch((err: unknown) => finish([], draftErrorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [request]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? models.filter((model) => matches(model, term)) : models;
  }, [models, search]);
  const allVisibleSelected = useMemo(
    () => filtered.length > 0 && filtered.every(({ name }) => selected.has(name)),
    [filtered, selected]
  );

  const toggle = (name: string) => {
    setState((current) => {
      const next = new Set(current.selected);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return { ...current, selected: next };
    });
  };
  const selectVisible = () => {
    setState((current) => {
      const next = new Set(current.selected);
      filtered.forEach(({ name }) => next.add(name));
      return { ...current, selected: next };
    });
  };

  return {
    open: !!source,
    show: () => setState(startDiscovery({ baseUrl, apiKey, headers })),
    // Keep the catalog available for tier suggestions after the dialog closes.
    close: () =>
      setState((current) => ({ ...current, source: undefined, request: undefined, signature: '' })),
    refresh: () =>
      setState((current) => ({
        ...current,
        request: modelRequest({ baseUrl, apiKey, headers }),
        error: '',
      })),
    fetching: !!request,
    endpoint: state.endpoint,
    error: state.error,
    search,
    setSearch: (search: string) => setState((current) => ({ ...current, search })),
    models,
    filtered,
    selected,
    allVisibleSelected,
    selectVisible,
    toggle,
    clear: () => setState((current) => ({ ...current, selected: new Set() })),
  };
}

export type CodexModelDiscovery = ReturnType<typeof useCodexModelDiscovery>;
