import { useMemo, useEffect, useState } from 'react';
import type { UsageRangeQuery, UsageExecutionFilter } from '@/types';
import { ALL_FILTER, buildUsageDetailsQuery } from './requestDetailsQuery';
import { normalizeClientIp } from '@/utils/usage/clientIp';
import { validExactRequestId } from './publicReference';

export type Choice = { value: string; label: string };

export function useDetailFilters(range: UsageRangeQuery) {
  const [modelFilter, setModelFilter] = useState(ALL_FILTER);
  const [pathSearch, setPathSearch] = useState('');
  const [clientIp, setClientIp] = useState('');
  const [keyword, setKeyword] = useState('');
  const [requestId, setRequestId] = useState('');
  const [composing, setComposing] = useState(false);
  const [exactRequestId, setExactRequestId] = useState(false);
  const search = exactRequestId ? requestId : keyword;
  const setSearch = exactRequestId ? setRequestId : setKeyword;
  const [selectedCaller, setSelectedCaller] = useState<Choice>();
  const [applied, setApplied] = useState({ term: '', path: '', ip: '' });
  const callerId = selectedCaller?.value;
  const [selectedSource, setSelectedSource] = useState<
    Choice & { raw: string; viaHeader?: boolean }
  >();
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
  const term = search.trim();
  const path = pathSearch.trim();
  const ip = useMemo(() => normalizeClientIp(clientIp) ?? '', [clientIp]);
  const invalidIp = !!clientIp.trim() && !ip;
  const searchPending = composing || term !== applied.term;
  const pending = searchPending || path !== applied.path || ip !== applied.ip;
  const invalidSearch =
    !!term &&
    (exactRequestId
      ? !validExactRequestId(term)
      : term.length > 256 ||
        new TextEncoder().encode(term).length > 256 ||
        /[\p{Cc}\p{Cs}]/u.test(term));
  const invalid = invalidSearch || invalidIp;
  useEffect(() => {
    if (!pending || composing || invalid) return;
    const timer = window.setTimeout(() => setApplied({ term, path, ip }), 300);
    return () => window.clearTimeout(timer);
  }, [pending, term, path, ip, composing, invalid]);
  const flush = () => {
    if (!composing && !invalid) setApplied({ term, path, ip });
  };
  const exactFilter = !!applied.term && exactRequestId;
  const query = useMemo(
    () =>
      buildUsageDetailsQuery(
        {
          requestPath: applied.path,
          clientIp: applied.ip,
          search: applied.term,
          callerId,
          exactRequestId: exactFilter,
          model: modelFilter,
          source: sourceFilter,
          sourceViaHeader: selectedSource?.viaHeader,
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
      applied.ip,
      applied.path,
      applied.term,
      callerId,
      exactFilter,
      range,
      resultFilter,
      sourceFilter,
      sourceValue,
      selectedSource?.viaHeader,
    ]
  );

  const active = !!(
    session ||
    term ||
    applied.term ||
    callerId ||
    exactRequestId ||
    clientIp ||
    applied.ip ||
    pathSearch ||
    applied.path ||
    modelFilter !== ALL_FILTER ||
    sourceFilter !== ALL_FILTER ||
    authIndexFilter !== ALL_FILTER ||
    resultFilter !== ALL_FILTER ||
    execution !== 'all'
  );
  const reset = () => {
    setPathSearch('');
    setClientIp('');
    setKeyword('');
    setRequestId('');
    setExactRequestId(false);
    setComposing(false);
    setSelectedCaller(undefined);
    setApplied({ term: '', path: '', ip: '' });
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
    pending: pending || invalid,
    invalid,
    invalidIp,
    clientIp,
    setClientIp,
    clearClientIp: () => {
      setClientIp('');
      setApplied((prev) => ({ ...prev, ip: '' }));
    },
    invalidSearch,
    flush,
    search,
    setSearch,
    setComposing,
    exactRequestId,
    setExactRequestId: (exact: boolean, clearTerm = false) => {
      setExactRequestId(exact);
      // An exact ID can be placed in a URL. Never move a private keyword to
      // that field when switching modes, even if it looks like a valid ID.
      setComposing(false);
      if (clearTerm) {
        setKeyword('');
        setRequestId('');
      }
      const nextTerm = exact ? requestId : keyword;
      setApplied((prev) => ({ ...prev, term: clearTerm ? '' : nextTerm.trim() }));
    },
    clearSearch: () => {
      setSearch('');
      setComposing(false);
      setApplied((prev) => ({ ...prev, term: '' }));
    },
    selectedCaller,
    setSelectedCaller,
    modelFilter,
    setModelFilter,
    pathSearch,
    setPathSearch,
    clearPath: () => {
      setPathSearch('');
      setApplied((prev) => ({ ...prev, path: '' }));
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
