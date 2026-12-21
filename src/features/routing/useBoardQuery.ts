import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { fitsQuery } from '@/domain/routing/contract';
import { readInteger } from './draft';
import { defaultQuery, filterFor, type PageFilter, type Query } from '@/domain/routing/types';

function fromAddress(search: string) {
  const params = new URLSearchParams(search);
  const priority = readInteger(params.get('priority') ?? '', 'priority');
  const requested = params.get('provider')?.trim() ?? '';
  const model = params.get('model')?.trim() ?? '';
  const provider = fitsQuery(requested, 256) ? requested.toLowerCase() : '';
  const query: Query = { ...defaultQuery, provider, model };
  const filter = priority === undefined ? null : filterFor(priority);
  return { search, raw: query, filters: filter, query, request: filter };
}

// Debounce just free typing. Selecting a session, a provider or a model
// commits one coherent query and cancels any pending text edit.
export function useBoardQuery() {
  const { search } = useLocation();
  const [state, set] = useState(() => fromAddress(search));
  if (state.search !== search) set(fromAddress(search));
  const { raw, query, filters, request } = state;
  const typing = query !== raw || filters !== request;
  const invalid =
    !fitsQuery(raw.model.trim(), 512) || !fitsQuery(filters?.search.trim() ?? '', 256);
  useEffect(() => {
    if (!typing || invalid) return;
    const timer = window.setTimeout(
      () => set((old) => ({ ...old, query: old.raw, request: old.filters })),
      240
    );
    return () => window.clearTimeout(timer);
  }, [state, typing, invalid]);
  const change = useCallback((update: Partial<Query>, defer = false) => {
    set((old) => {
      const raw = { ...old.raw, ...update };
      const filters = old.filters
        ? { ...old.filters, page: 1, search: '', state: '' as const }
        : null;
      return {
        ...old,
        raw,
        filters,
        ...(defer && raw.model.trim() ? {} : { query: raw, request: filters }),
      };
    });
  }, []);
  const setFilters = useCallback((next: PageFilter | null) => {
    set((old) => {
      const defer = next?.search && old.filters?.search !== next.search;
      return { ...old, filters: next, ...(defer ? {} : { request: next, query: old.raw }) };
    });
  }, []);
  return { raw, query, filters, request, change, setFilters, typing, invalid, search };
}
