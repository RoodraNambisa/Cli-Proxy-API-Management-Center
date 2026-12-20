import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { fetchCodexAnalytics } from '@/services/api';
import { useAuthStore } from '@/stores';
import type { AuthFileItem, AuthFilesResponse, CodexAnalyticsViewModel } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import { resolveCodexChatgptAccountId } from '@/utils/quota/resolvers';
import { getAuthFileKey, loadInitialCredentials, storeSelectedAuth } from './codexCredentials';

export type RangePreset = '7d' | '30d' | 'custom';
const DEFAULT_RANGE_PRESET: RangePreset = '30d';
const padDatePart = (value: number): string => String(value).padStart(2, '0');

const formatDate = (date: Date): string =>
  `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;

const createRelativeRange = (days: number) => {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  return {
    startDate: formatDate(start),
    endDate: formatDate(end),
  };
};

function useAnalyticsRange(t: TFunction) {
  const defaultRange = useMemo(() => createRelativeRange(30), []);
  const [rangePreset, setRangePreset] = useState<RangePreset>(DEFAULT_RANGE_PRESET);
  const [customStartDate, setCustomStartDate] = useState(defaultRange.startDate);
  const [customEndDate, setCustomEndDate] = useState(defaultRange.endDate);
  const dateRange = useMemo(() => {
    if (rangePreset === '7d') return createRelativeRange(7);
    if (rangePreset === '30d') return createRelativeRange(30);
    return { startDate: customStartDate, endDate: customEndDate };
  }, [customEndDate, customStartDate, rangePreset]);

  const rangeError = useMemo(() => {
    if (rangePreset !== 'custom') return '';
    if (!customStartDate || !customEndDate) return t('codex_analytics.invalid_range');
    if (customStartDate > customEndDate) return t('codex_analytics.invalid_range');
    return '';
  }, [customEndDate, customStartDate, rangePreset, t]);

  return {
    rangePreset,
    setRangePreset,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
    dateRange,
    rangeError,
  };
}

export type AnalyticsRange = ReturnType<typeof useAnalyticsRange>;

export function useCodexAnalytics(linkedIndex: string, t: TFunction) {
  const current = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const range = useAnalyticsRange(t);
  const { dateRange, rangeError } = range;
  const requestIdRef = useRef(0);
  const loadingRef = useRef(false);

  const lookupRef = useRef<AbortController | null>(null);
  const [firstPage, setFirstPage] = useState<AuthFilesResponse | null>(null);
  const [allCodexDisabled, setAllCodexDisabled] = useState(false);
  const [selectedFile, setSelectedFile] = useState<AuthFileItem | null>(null);
  const selectedAuthKey = selectedFile ? getAuthFileKey(selectedFile) : '';
  const [data, setData] = useState<CodexAnalyticsViewModel | null>(null);
  const [loading, setLoading] = useState(false);
  const [filesLoading, setFilesLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState<{ authKey: string; time: Date } | null>(null);
  const connected = connectionStatus === 'connected';
  const canRequestAnalytics = connected && !rangeError && Boolean(selectedFile);
  const refreshDisabled = loading || !canRequestAnalytics;

  const loadAuthFiles = useCallback(async () => {
    lookupRef.current?.abort();
    const abort = new AbortController();
    lookupRef.current = abort;
    setFilesLoading(true);
    setError('');
    try {
      const selection = await loadInitialCredentials(linkedIndex, abort.signal);
      if (!selection || abort.signal.aborted) return;
      setAllCodexDisabled(selection.allDisabled);
      setFirstPage(selection.firstPage);
      setSelectedFile(selection.selectedFile);
      if (selection.errorKey) setError(t(selection.errorKey));
    } catch (err: unknown) {
      if (abort.signal.aborted) return;
      const message = err instanceof Error ? err.message : t('codex_analytics.load_failed');
      setError(message);
    } finally {
      if (!abort.signal.aborted) setFilesLoading(false);
    }
  }, [linkedIndex, t]);

  const loadAnalytics = useCallback(async () => {
    if (connectionStatus !== 'connected' || rangeError || !selectedFile) return;
    if (loadingRef.current) return;

    const authIndex = normalizeAuthIndex(selectedFile.auth_index ?? selectedFile.authIndex);
    if (!authIndex) {
      setError(t('codex_analytics.missing_auth_index'));
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    loadingRef.current = true;
    setLoading(true);
    setError('');

    try {
      const nextData = await fetchCodexAnalytics({
        authIndex,
        accountId: resolveCodexChatgptAccountId(selectedFile) || undefined,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      if (requestIdRef.current !== requestId) return;
      setData(nextData);
      setLastRefresh({ authKey: getAuthFileKey(selectedFile), time: new Date() });
    } catch (err: unknown) {
      if (requestIdRef.current !== requestId) return;
      const message = err instanceof Error ? err.message : t('codex_analytics.load_failed');
      setError(message);
    } finally {
      if (requestIdRef.current === requestId) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [connectionStatus, dateRange.endDate, dateRange.startDate, rangeError, selectedFile, t]);

  useHeaderRefresh(
    selectedFile ? loadAnalytics : loadAuthFiles,
    current && connected && !filesLoading && !rangeError
  );

  useEffect(() => {
    if (connected) void loadAuthFiles();
    return () => lookupRef.current?.abort();
  }, [connected, loadAuthFiles]);

  useEffect(() => {
    if (selectedAuthKey) storeSelectedAuth(selectedAuthKey);
  }, [selectedAuthKey]);

  useEffect(() => {
    if (filesLoading || !canRequestAnalytics) return;
    loadAnalytics();
  }, [
    canRequestAnalytics,
    dateRange.endDate,
    dateRange.startDate,
    filesLoading,
    loadAnalytics,
    selectedAuthKey,
  ]);

  // Keep the previous report while refreshing only if it belongs to these filters.
  const lastRefreshedAt =
    lastRefresh?.authKey === selectedAuthKey &&
    data?.startDate === dateRange.startDate &&
    data.endDate === dateRange.endDate
      ? lastRefresh.time
      : null;

  return {
    connected,
    filesLoading,
    allCodexDisabled,
    selectedFile,
    credentials: firstPage
      ? { initial: firstPage, selected: selectedFile, onSelect: setSelectedFile }
      : null,
    range,
    data,
    loading,
    error,
    lastRefreshedAt,
    refreshDisabled: refreshDisabled || filesLoading,
    loadAuthFiles,
    loadAnalytics,
  };
}
