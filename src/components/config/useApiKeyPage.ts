import { useCallback, useMemo, useRef, useState } from 'react';
import { maskApiKey } from '@/utils/format';

const pageSize = 25;

// Filter only the text shown in the panel. No secret is added to a URL,
// browser preferences, suggestion cache or analytics.
export function useApiKeyPage(keys: string[], names: Record<string, string>) {
  const top = useRef<HTMLDivElement>(null);
  const [query, setSearch] = useState('');
  const [current, setCurrent] = useState(1);
  const [drafts, setDrafts] = useState<Set<string>>(() => new Set());
  const [onlyDrafts, setOnlyDrafts] = useState(false);
  const filterDrafts = onlyDrafts && drafts.size > 0;
  const term = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const indexes: number[] = [];
    for (const [index, key] of keys.entries()) {
      if (filterDrafts && !drafts.has(key)) continue;
      const name = Object.prototype.hasOwnProperty.call(names, key) ? names[key] : '';
      if (
        !term ||
        name.toLowerCase().includes(term) ||
        maskApiKey(key).toLowerCase().includes(term) ||
        term === '#' + (index + 1)
      )
        indexes.push(index);
    }
    return indexes;
  }, [keys, names, term, filterDrafts, drafts]);
  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(current, pages);
  const visibleIndexes = useMemo(
    () => matches.slice((page - 1) * pageSize, page * pageSize),
    [matches, page]
  );
  const visible = new Set(visibleIndexes);
  // Only keep edited rows mounted while filtering or paging. Their live
  // statistics are suspended until the row is visible again.
  const mountedIndexes = useMemo(() => {
    if (!drafts.size) return visibleIndexes;
    const mounted = new Set(visibleIndexes);
    keys.forEach((key, index) => {
      if (drafts.has(key)) mounted.add(index);
    });
    return Array.from(mounted);
  }, [drafts, keys, visibleIndexes]);
  const markDraft = useCallback((key: string, dirty: boolean) => {
    setDrafts((before) => {
      if (before.has(key) === dirty) return before;
      const next = new Set(before);
      if (dirty) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  if (onlyDrafts && !drafts.size) setOnlyDrafts(false);
  function showDrafts() {
    setSearch('');
    setCurrent(1);
    setOnlyDrafts(!filterDrafts);
  }
  function setQuery(value: string) {
    setSearch(value);
    setCurrent(1);
  }
  function changePage(next: number) {
    setCurrent(next);
    top.current?.scrollIntoView?.({ block: 'start' });
  }
  function reveal(index: number) {
    setOnlyDrafts(false);
    setSearch('');
    setCurrent(1 + Math.floor(index / pageSize));
  }
  return {
    top,
    query,
    setQuery,
    page,
    changePage,
    reveal,
    total,
    pages,
    visibleIndexes,
    visible,
    mountedIndexes,
    markDraft,
    drafts,
    filterDrafts,
    showDrafts,
  };
}
