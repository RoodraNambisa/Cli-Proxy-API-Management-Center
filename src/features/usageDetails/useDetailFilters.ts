import { useMemo, useEffect, useState } from 'react';
import type { UsageRangeQuery, UsageExecutionFilter } from '@/types';
import { ALL_FILTER, buildUsageDetailsQuery } from './requestDetailsQuery';

type Choice = { value: string; label: string };

export function useDetailFilters(range: UsageRangeQuery) {
  const [modelFilter, setModelFilter] = useState(ALL_FILTER);
  const [pathSearch, setPathSearch] = useState('');
  const [pathFilter, setPathFilter] = useState('');
  const [selectedSource, setSelectedSource] = useState<Choice & { raw: string }>();
  const [sourceSearch, setSourceSearch] = useState('');
  const [selectedAuth, setSelectedAuth] = useState<Choice>();
  const [authSearch, setAuthSearch] = useState('');
  const authIndexFilter = selectedAuth?.value ?? ALL_FILTER;
  const sourceFilter = selectedSource?.value ?? ALL_FILTER;
  const [resultFilter, setResultFilter] = useState(ALL_FILTER);
  const sourceValue = selectedSource?.raw;
  // Each refresh supplies a new range, even when the clock returns the same millisecond.

  const [execution, setExecution] = useState<UsageExecutionFilter>('all');
  const [session, setSession] = useState<string>();
  const pathPending = pathSearch.trim() !== pathFilter;
  useEffect(() => {
    if (!pathPending) return;
    const timer = window.setTimeout(() => setPathFilter(pathSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [pathPending, pathSearch]);
  const query = useMemo(
    () =>
      buildUsageDetailsQuery(
        {
          requestPath: pathFilter,
          model: modelFilter,
          source: sourceFilter,
          authIndex: authIndexFilter,
          result: resultFilter,
          execution,
          session,
        },
        range,
        sourceValue
      ),
    [
      execution,
      session,
      authIndexFilter,
      modelFilter,
      pathFilter,
      range,
      resultFilter,
      sourceFilter,
      sourceValue,
    ]
  );

  const active = !!(
    session ||
    sourceSearch ||
    authSearch ||
    pathSearch ||
    pathFilter ||
    modelFilter !== ALL_FILTER ||
    sourceFilter !== ALL_FILTER ||
    authIndexFilter !== ALL_FILTER ||
    resultFilter !== ALL_FILTER ||
    execution !== 'all'
  );
  const reset = () => {
    setPathSearch('');
    setPathFilter('');
    setModelFilter(ALL_FILTER);
    setSelectedSource(undefined);
    setSourceSearch('');
    setSelectedAuth(undefined);
    setAuthSearch('');
    setResultFilter(ALL_FILTER);
    setSession(undefined);
    setExecution('all');
  };
  return {
    query,
    active,
    reset,
    pathPending,
    flush: () => setPathFilter(pathSearch.trim()),
    modelFilter,
    setModelFilter,
    pathSearch,
    setPathSearch,
    clearPath: () => {
      setPathSearch('');
      setPathFilter('');
    },
    selectedSource,
    setSelectedSource,
    sourceSearch,
    setSourceSearch,
    authIndexFilter,
    selectedAuth,
    setSelectedAuth,
    authSearch,
    setAuthSearch,
    resultFilter,
    setResultFilter,
    execution,
    setExecution,
    session,
    setSession,
  };
}
