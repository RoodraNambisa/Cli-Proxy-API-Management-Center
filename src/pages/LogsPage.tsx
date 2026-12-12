import {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { matchesLiveFilters, useLiveQuery } from '@/features/logViewer/liveFilters';
import { LogSearch } from '@/features/logViewer/LogSearch';
import { LogFilterPanel } from '@/features/logViewer/LogFilterPanel';
import { Modal } from '@/components/ui/Modal';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  IconChevronDown,
  IconChevronUp,
  IconDownload,
  IconCopy,
  IconRefreshCw,
  IconSlidersHorizontal,
  IconTrash2,
} from '@/components/ui/icons';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { logsApi, type ErrorLogFile } from '@/services/api/logs';
import type { LiveLogEvent } from '@/services/api/liveLogs';
import { copyToClipboard } from '@/utils/clipboard';
import { downloadBlob } from '@/utils/download';
import { MANAGEMENT_API_PREFIX } from '@/utils/constants';
import { formatUnixTimestamp } from '@/utils/format';
import { resolveStatusGroup, type LogState, type ParsedLogLine } from './hooks/logTypes';
import { parseLogLine, parseLiveLogEvent } from './hooks/logParsing';
import { useLogCredentialNames } from './hooks/useLogCredentialNames';
import { useLogFilters, emptyLiveFilters, liveFields } from './hooks/useLogFilters';
import { useLiveLogs } from './hooks/useLiveLogs';
import { isNearBottom, useLogScroller } from './hooks/useLogScroller';
import { isTraceableRequestPath, useTraceResolver } from './hooks/useTraceResolver';
import styles from './LogsPage.module.scss';

const isIssue = (line: ParsedLogLine) =>
  line.level === 'warn' ||
  line.level === 'error' ||
  line.level === 'fatal' ||
  line.level === 'panic' ||
  (line.statusCode ?? 0) >= 400;

function subscribeToVisibility(callback: () => void) {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
}

// Render the latest 100 lines initially and expand when scrolling upward.
const INITIAL_DISPLAY_LINES = 100;
const MAX_BUFFER_LINES = 10000;
const LONG_PRESS_MS = 650;
const LONG_PRESS_MOVE_THRESHOLD = 10;

const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (typeof err !== 'object' || err === null) return '';
  if (!('message' in err)) return '';

  const message = (err as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
};

type TabType = 'logs' | 'errors';

export function LogsPage() {
  const { t } = useTranslation();
  const { showNotification, showConfirmation } = useNotificationStore();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const managementAccessPath = useAuthStore((state) => state.managementAccessPath);
  const managementKey = useAuthStore((state) => state.managementKey);
  const generation = useAuthStore((state) => state.connectionGeneration);
  const traceScopeKey = JSON.stringify([apiBase, managementAccessPath, managementKey, generation]);
  const credentialNames = useLogCredentialNames(traceScopeKey, connectionStatus === 'connected');
  const config = useConfigStore((state) => state.config);
  const requestLogEnabled = config?.requestLog ?? false;

  const current = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const visible = useSyncExternalStore(subscribeToVisibility, () => !document.hidden);
  const [activeTab, setActiveTab] = useState<TabType>('logs');
  const logsActive = current && visible && activeTab === 'logs';
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [fallbackPolling, setFallbackPolling] = useState(true);
  const [logState, setLogState] = useState<LogState>({ buffer: [], visibleFrom: 0 });
  const [liveEnabled, setLiveEnabled] = useLocalStorage('logsPage.liveEnabled', false);
  const [loading, setLoading] = useState(!liveEnabled);
  const [error, setError] = useState('');
  const [fileLogsUnavailable, setFileLogsUnavailable] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const [liveFilters, setLiveFilters] = useState(emptyLiveFilters);
  const [errorQuery, setErrorQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [hideManagementLogs, setHideManagementLogs] = useState(true);
  const [showRawLogs, setShowRawLogs] = useState(false);
  const [structuredFiltersExpanded, setStructuredFiltersExpanded] = useLocalStorage(
    'logsPage.structuredFiltersExpanded',
    false
  );
  const [errorLogs, setErrorLogs] = useState<ErrorLogFile[]>([]);
  const [loadingErrors, setLoadingErrors] = useState(false);
  const [errorLogsError, setErrorLogsError] = useState('');
  const [requestLogId, setRequestLogId] = useState<string | null>(null);
  const [requestLogDownloading, setRequestLogDownloading] = useState(false);

  const trace = useTraceResolver({
    traceScopeKey,
    connectionStatus,
    config,
    requestLogDownloading,
  });

  const logScrollerRef = useRef<ReturnType<typeof useLogScroller> | null>(null);
  const longPressRef = useRef<{
    timer: number | null;
    startX: number;
    startY: number;
    fired: boolean;
  } | null>(null);
  const actionsRef = useRef<AbortController | null>(null);
  const errorRequestRef = useRef<AbortController | null>(null);
  const loadedSourceRef = useRef('');
  const fileRequestRef = useRef<{ controller: AbortController; incremental: boolean } | null>(null);
  const pendingFullReloadRef = useRef(false);
  const limitUnsupported = useRef(false);
  const lastRead = useRef<Date | null>(null);
  const logSourceRef = useRef('');

  // Retain the latest timestamp for incremental file loading.
  const latestTimestampRef = useRef<number>(0);

  const disableControls = connectionStatus !== 'connected';

  const appendLiveLine = useCallback((event: LiveLogEvent) => {
    const line = parseLiveLogEvent(event);
    const scrollerInstance = logScrollerRef.current;
    const stickToBottom = isNearBottom(scrollerInstance?.logViewerRef.current ?? null);
    if (stickToBottom) scrollerInstance?.requestScrollToBottom();
    setLogState((previous) => {
      const combined = [...previous.buffer, line];
      const dropCount = Math.max(combined.length - MAX_BUFFER_LINES, 0);
      const buffer = dropCount > 0 ? combined.slice(dropCount) : combined;
      const previousRendered = previous.buffer.length - previous.visibleFrom;
      const visibleFrom = stickToBottom
        ? Math.max(buffer.length - Math.max(previousRendered, INITIAL_DISPLAY_LINES), 0)
        : Math.max(previous.visibleFrom - dropCount, 0);
      return { buffer, visibleFrom };
    });
  }, []);

  const resetLiveLines = useCallback(() => {
    setLogState({ buffer: [], visibleFrom: 0 });
    latestTimestampRef.current = 0;
  }, []);

  const {
    query: liveQuery,
    local: localQuery,
    apply: applyLiveFilters,
  } = useLiveQuery(liveFilters, deferredSearchQuery, hideManagementLogs);
  const live = useLiveLogs({
    enabled: liveEnabled,
    active: logsActive,
    paused: livePaused,
    connected: connectionStatus === 'connected',
    scopeKey: traceScopeKey,
    query: liveQuery,
    onLine: appendLiveLine,
    onReset: resetLiveLines,
  });
  const liveFallback = live.usingFallback;
  const usingLiveLogs = liveEnabled && !liveFallback;
  const filePolling = liveFallback ? fallbackPolling : autoRefresh;
  const fileLogsDisabled = config?.loggingToFile === false || fileLogsUnavailable;
  const clearDisplayOnly = usingLiveLogs || fileLogsDisabled;
  const logSourceKey = `${traceScopeKey}\u0000${usingLiveLogs}\u0000${fileLogsDisabled}`;

  const cancelFileRead = useCallback(() => {
    const request = fileRequestRef.current;
    if (request && !request.incremental) loadedSourceRef.current = '';
    request?.controller.abort();
    fileRequestRef.current = null;
    pendingFullReloadRef.current = false;
  }, []);

  const loadLogs = async (incremental = false) => {
    if (!logsActive || connectionStatus !== 'connected' || usingLiveLogs || fileLogsDisabled) {
      setLoading(false);
      return;
    }

    if (fileRequestRef.current) {
      if (!incremental) {
        pendingFullReloadRef.current = true;
      }
      return;
    }

    const controller = new AbortController();
    fileRequestRef.current = { controller, incremental };
    const { signal } = controller;
    const isCurrentLoad = () => !signal.aborted && logSourceRef.current === logSourceKey;
    if (!incremental) setLoading(true);

    try {
      const scrollerInstance = logScrollerRef.current;
      const stickToBottom =
        !incremental || isNearBottom(scrollerInstance?.logViewerRef.current ?? null);
      if (stickToBottom) {
        scrollerInstance?.requestScrollToBottom();
      }

      const after = incremental ? latestTimestampRef.current : 0;
      const cursor = after > 0 ? { after } : {};
      const params = limitUnsupported.current ? cursor : { ...cursor, limit: MAX_BUFFER_LINES };
      const data = await logsApi.fetchLogs(params, signal).catch((err: unknown) => {
        const status = (err as { status?: number })?.status;
        if (
          !isCurrentLoad() ||
          limitUnsupported.current ||
          (status !== 400 && status !== 422) ||
          !/limit/i.test(getErrorMessage(err))
        )
          throw err;
        // Older file readers may reject the limit parameter. Retry only this read without it.
        limitUnsupported.current = true;
        return logsApi.fetchLogs(cursor, signal);
      });
      if (!isCurrentLoad()) return;
      setError('');
      lastRead.current = new Date();
      const timestamp = Number(data['latest-timestamp']);
      latestTimestampRef.current = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0;
      const newLines = Array.isArray(data.lines)
        ? data.lines.slice(-MAX_BUFFER_LINES).map(parseLogLine)
        : [];

      // Without an 'after' cursor a legacy server returns a complete snapshot on every poll.
      if (after > 0 && newLines.length > 0) {
        // Bound the buffered history during incremental updates.
        setLogState((prev) => {
          const prevRenderedCount = prev.buffer.length - prev.visibleFrom;
          const combined = [...prev.buffer, ...newLines];
          const dropCount = Math.max(combined.length - MAX_BUFFER_LINES, 0);
          const buffer = dropCount > 0 ? combined.slice(dropCount) : combined;
          let visibleFrom = Math.max(prev.visibleFrom - dropCount, 0);

          // Keep the rendered window bounded while following new entries.
          if (stickToBottom) {
            visibleFrom = Math.max(
              buffer.length - Math.max(prevRenderedCount, INITIAL_DISPLAY_LINES),
              0
            );
          }

          return { buffer, visibleFrom };
        });
      } else if (!after) {
        // Initially show only the latest lines after a full reload.
        const buffer = newLines;
        const visibleFrom = Math.max(buffer.length - INITIAL_DISPLAY_LINES, 0);
        setLogState({ buffer, visibleFrom });
      }
    } catch (err: unknown) {
      if (!isCurrentLoad()) return;
      if (getErrorMessage(err).toLowerCase().includes('logging to file disabled')) {
        setFileLogsUnavailable(true);
        setAutoRefresh(false);
        setError('');
        return;
      }
      const reason = getErrorMessage(err) || t('logs.load_error');
      setError(
        incremental && lastRead.current
          ? t('console_overview.log_poll_failed', {
              time: lastRead.current.toLocaleTimeString(),
              reason,
            })
          : reason
      );
    } finally {
      if (!incremental && isCurrentLoad()) {
        setLoading(false);
      }
      if (isCurrentLoad()) fileRequestRef.current = null;
      if (pendingFullReloadRef.current && isCurrentLoad()) {
        pendingFullReloadRef.current = false;
        void loadLogs(false);
      }
    }
  };

  const refreshLogs = () => (usingLiveLogs ? live.retry() : loadLogs(false));

  const clearLogs = async () => {
    if (clearDisplayOnly) {
      cancelFileRead();
      live.clearDisplay();
      setError('');
      setLoading(false);
      showNotification(t('logs.clear_display_success'), 'success');
      return;
    }
    const signal = actionsRef.current?.signal;
    if (!signal || signal.aborted) return;
    showConfirmation({
      title: t('logs.clear_button'),
      message: t('logs.clear_confirm'),
      variant: 'danger',
      confirmText: t('common.confirm'),
      onConfirm: async () => {
        if (signal.aborted || logSourceRef.current !== logSourceKey) return;
        try {
          await logsApi.clearLogs(signal);
          if (signal.aborted || logSourceRef.current !== logSourceKey) return;
          cancelFileRead();
          loadedSourceRef.current = logSourceKey;
          lastRead.current = null;
          setError('');
          setLogState({ buffer: [], visibleFrom: 0 });
          latestTimestampRef.current = 0;
          setLoading(false);
          showNotification(t('logs.clear_success'), 'success');
        } catch (err: unknown) {
          if (signal.aborted || logSourceRef.current !== logSourceKey) return;
          const message = getErrorMessage(err);
          if (message.toLowerCase().includes('logging to file disabled')) {
            cancelFileRead();
            setFileLogsUnavailable(true);
            live.clearDisplay();
            setError('');
            setLoading(false);
            showNotification(t('logs.clear_display_success'), 'success');
            return;
          }
          showNotification(
            `${t('notification.delete_failed')}${message ? `: ${message}` : ''}`,
            'error'
          );
        }
      },
    });
  };

  const downloadLogs = () => {
    const text = logState.buffer.map((line) => line.raw).join('\n');
    downloadBlob({ filename: 'logs.txt', blob: new Blob([text], { type: 'text/plain' }) });
    showNotification(t('logs.download_success'), 'success');
  };

  const loadErrorLogs = async () => {
    if (connectionStatus !== 'connected') {
      setLoadingErrors(false);
      return;
    }

    if (requestLogEnabled) {
      setErrorLogs([]);
      setLoadingErrors(false);
      setErrorLogsError('');
      return;
    }
    errorRequestRef.current?.abort();
    const request = new AbortController();
    errorRequestRef.current = request;
    setLoadingErrors(true);
    setErrorLogsError('');
    try {
      const res = await logsApi.fetchErrorLogs(request.signal);
      if (request.signal.aborted) return;
      setErrorLogs(Array.isArray(res.files) ? res.files : []);
    } catch (err: unknown) {
      if (request.signal.aborted) return;
      setErrorLogs([]);
      const message = getErrorMessage(err);
      setErrorLogsError(
        message ? `${t('logs.error_logs_load_error')}: ${message}` : t('logs.error_logs_load_error')
      );
    } finally {
      if (!request.signal.aborted) setLoadingErrors(false);
    }
  };

  useHeaderRefresh(activeTab === 'errors' ? loadErrorLogs : refreshLogs, current && visible);

  const downloadErrorLog = async (name: string) => {
    const signal = actionsRef.current?.signal;
    if (!signal || signal.aborted) return;
    try {
      const response = await logsApi.downloadErrorLog(name, signal);
      if (signal.aborted) return;
      downloadBlob({ filename: name, blob: new Blob([response.data], { type: 'text/plain' }) });
      showNotification(t('logs.error_log_download_success'), 'success');
    } catch (err: unknown) {
      if (signal.aborted) return;
      const message = getErrorMessage(err);
      showNotification(
        `${t('notification.download_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    }
  };

  useEffect(() => {
    setRequestLogDownloading(false);
    setRequestLogId(null);
    if (!current || connectionStatus !== 'connected') return;
    const actions = new AbortController();
    actionsRef.current = actions;
    return () => {
      actions.abort();
      actionsRef.current = null;
    };
  }, [current, connectionStatus, traceScopeKey]);

  useEffect(() => {
    logSourceRef.current = logSourceKey;
    loadedSourceRef.current = '';
    lastRead.current = null;
    return () => {
      cancelFileRead();
      logSourceRef.current = '';
    };
  }, [logSourceKey, connectionStatus, cancelFileRead]);

  useEffect(() => {
    if (!logsActive) cancelFileRead();
  }, [logsActive, cancelFileRead]);

  useEffect(() => {
    setLogState({ buffer: [], visibleFrom: 0 });
    setErrorLogs([]);
    setErrorLogsError('');
    limitUnsupported.current = false;
  }, [traceScopeKey]);

  useEffect(() => {
    setFileLogsUnavailable(false);
    setError('');
  }, [config?.loggingToFile, traceScopeKey]);

  useEffect(() => {
    if (!logsActive || connectionStatus !== 'connected') return;
    if (loadedSourceRef.current === logSourceKey) return;
    loadedSourceRef.current = logSourceKey;
    setError('');
    latestTimestampRef.current = 0;
    if (!usingLiveLogs) void loadLogs(false);
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionStatus, logsActive, logSourceKey, usingLiveLogs]);

  useEffect(() => {
    if (!current || !visible || activeTab !== 'errors' || connectionStatus !== 'connected') return;
    void loadErrorLogs();
    return () => errorRequestRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, current, visible, connectionStatus, requestLogEnabled, traceScopeKey]);

  useEffect(() => {
    if (
      !logsActive ||
      !filePolling ||
      usingLiveLogs ||
      fileLogsDisabled ||
      connectionStatus !== 'connected'
    )
      return;
    const id = window.setInterval(() => {
      void loadLogs(true);
    }, 8000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logsActive, filePolling, connectionStatus, usingLiveLogs, fileLogsDisabled, logSourceKey]);

  const search = deferredSearchQuery.trim().toLowerCase();
  const parsedSearchLines = useMemo(() => {
    const localLive = usingLiveLogs && livePaused;
    if (!hideManagementLogs && !search && !localLive) return logState.buffer;
    return logState.buffer.filter((line) => {
      if (localLive && !matchesLiveFilters(line, localQuery)) return false;
      if (hideManagementLogs && (line.path || line.raw).includes(MANAGEMENT_API_PREFIX))
        return false;
      if (!search) return true;
      const name = line.authIndex ? credentialNames.get(line.authIndex) : '';
      return line.raw.toLowerCase().includes(search) || name?.toLowerCase().includes(search);
    });
  }, [
    logState.buffer,
    hideManagementLogs,
    search,
    credentialNames,
    usingLiveLogs,
    livePaused,
    localQuery,
  ]);

  const filters = useLogFilters({
    parsedLines: parsedSearchLines,
    expanded: structuredFiltersExpanded,
  });
  const structuredFiltersPanelId = useId();
  const filterCount =
    filters.methodFilters.length +
    filters.statusFilters.length +
    filters.pathFilters.length +
    (usingLiveLogs ? liveFields.filter((key) => liveFilters[key].trim()).length : 0);
  const clearFilters = () => {
    filters.clearStructuredFilters();
    if (liveEnabled) setLiveFilters(emptyLiveFilters);
    setIssuesOnly(false);
  };

  // Filter the full buffer before taking a render window, so older matches remain findable.
  const matchingLines = useMemo(() => {
    if (!filters.hasStructuredFilters) return parsedSearchLines;
    return parsedSearchLines.filter((line) => {
      if (
        filters.methodFilterSet.size &&
        (!line.method || !filters.methodFilterSet.has(line.method))
      )
        return false;
      const statusGroup = resolveStatusGroup(line.statusCode);
      if (
        filters.statusFilterSet.size &&
        (!statusGroup || !filters.statusFilterSet.has(statusGroup))
      )
        return false;
      return !filters.pathFilterSet.size || (line.path && filters.pathFilterSet.has(line.path));
    });
  }, [
    filters.hasStructuredFilters,
    filters.methodFilterSet,
    filters.pathFilterSet,
    filters.statusFilterSet,
    parsedSearchLines,
  ]);
  const issues = useMemo(() => matchingLines.filter(isIssue), [matchingLines]);
  const results = issuesOnly ? issues : matchingLines;
  // Keep filtered raw text in one selectable block for multiline copy.
  const rawMatches = showRawLogs && (search || issuesOnly || filters.hasStructuredFilters);
  const visibleFrom = rawMatches
    ? 0
    : Math.max(results.length - (logState.buffer.length - logState.visibleFrom), 0);
  const parsedVisibleLines = useMemo(() => results.slice(visibleFrom), [results, visibleFrom]);
  const rawVisibleText = useMemo(
    () => (showRawLogs ? parsedVisibleLines.map((line) => line.raw).join('\n') : ''),
    [parsedVisibleLines, showRawLogs]
  );

  const scroller = useLogScroller({
    logState,
    setLogState,
    loading,
    canLoadMore: visibleFrom > 0,
    filteredLineCount: parsedVisibleLines.length,
    hasStructuredFilters: filters.hasStructuredFilters,
    showRawLogs,
  });
  logScrollerRef.current = scroller;

  const errorSearch = errorQuery.trim().toLowerCase();
  const matchingErrors = errorLogs.filter((item) => item.name.toLowerCase().includes(errorSearch));

  const copyLogLine = async (raw: string) => {
    const ok = await copyToClipboard(raw);
    if (ok) {
      showNotification(t('logs.copy_success', { defaultValue: 'Copied to clipboard' }), 'success');
    } else {
      showNotification(t('logs.copy_failed', { defaultValue: 'Copy failed' }), 'error');
    }
  };

  const clearLongPressTimer = () => {
    if (longPressRef.current?.timer) {
      window.clearTimeout(longPressRef.current.timer);
      longPressRef.current.timer = null;
    }
  };

  const startLongPress = (event: ReactPointerEvent<HTMLDivElement>, id?: string) => {
    if (!requestLogEnabled) return;
    if (!id) return;
    if (requestLogId) return;
    clearLongPressTimer();
    longPressRef.current = {
      timer: window.setTimeout(() => {
        setRequestLogId(id);
        if (longPressRef.current) {
          longPressRef.current.fired = true;
          longPressRef.current.timer = null;
        }
      }, LONG_PRESS_MS),
      startX: event.clientX,
      startY: event.clientY,
      fired: false,
    };
  };

  const cancelLongPress = () => {
    clearLongPressTimer();
    longPressRef.current = null;
  };

  const handleLongPressMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = longPressRef.current;
    if (!current || current.timer === null || current.fired) return;
    const deltaX = Math.abs(event.clientX - current.startX);
    const deltaY = Math.abs(event.clientY - current.startY);
    if (deltaX > LONG_PRESS_MOVE_THRESHOLD || deltaY > LONG_PRESS_MOVE_THRESHOLD) {
      cancelLongPress();
    }
  };

  const closeRequestLogModal = () => {
    if (requestLogDownloading) return;
    setRequestLogId(null);
  };

  const downloadRequestLog = async (id: string) => {
    const signal = actionsRef.current?.signal;
    if (!signal || signal.aborted) return;
    setRequestLogDownloading(true);
    try {
      const response = await logsApi.downloadRequestLogById(id, signal);
      if (signal.aborted) return;
      downloadBlob({
        filename: `request-${id}.log`,
        blob: new Blob([response.data], { type: 'text/plain' }),
      });
      showNotification(t('logs.request_log_download_success'), 'success');
      setRequestLogId(null);
    } catch (err: unknown) {
      if (signal.aborted) return;
      const message = getErrorMessage(err);
      showNotification(
        `${t('notification.download_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    } finally {
      if (!signal.aborted) setRequestLogDownloading(false);
    }
  };

  useEffect(() => {
    return () => {
      if (longPressRef.current?.timer) {
        window.clearTimeout(longPressRef.current.timer);
        longPressRef.current.timer = null;
      }
    };
  }, []);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.pageTitle}>{t('logs.title')}</h1>
        <div className={styles.tabBar} role="group" aria-label={t('logs.title')}>
          <button
            type="button"
            aria-pressed={activeTab === 'logs'}
            onClick={() => setActiveTab('logs')}
          >
            {t('logs.log_content')}
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'errors'}
            onClick={() => setActiveTab('errors')}
          >
            {t('logs.error_logs_modal_title')}
          </button>
        </div>
      </header>

      <div className={styles.content}>
        {activeTab === 'logs' && (
          <>
            <div className={styles.controls}>
              <div className={styles.toolbar}>
                <LogSearch
                  value={searchQuery}
                  onChange={setSearchQuery}
                  label={t('logs.search_placeholder')}
                />
                <button
                  type="button"
                  className={styles.filterButton}
                  aria-pressed={issuesOnly}
                  onClick={() => setIssuesOnly((value) => !value)}
                >
                  {t('console_overview.issues')} <span>{issues.length}</span>
                </button>
                <button
                  type="button"
                  className={styles.filterButton}
                  onClick={() => setStructuredFiltersExpanded((prev) => !prev)}
                  aria-expanded={structuredFiltersExpanded}
                  aria-controls={structuredFiltersPanelId}
                  title={t(
                    structuredFiltersExpanded
                      ? 'logs.filter_panel_collapse'
                      : 'logs.filter_panel_expand'
                  )}
                >
                  <IconSlidersHorizontal size={15} />
                  {t('console_overview.filters')}
                  {filterCount > 0 && <span>{filterCount}</span>}
                  {structuredFiltersExpanded ? (
                    <IconChevronUp size={14} />
                  ) : (
                    <IconChevronDown size={14} />
                  )}
                </button>
                <div className={styles.actions}>
                  <button
                    type="button"
                    onClick={refreshLogs}
                    disabled={
                      disableControls ||
                      loading ||
                      (!usingLiveLogs && fileLogsDisabled) ||
                      (usingLiveLogs && livePaused)
                    }
                    title={t('logs.refresh_button')}
                    aria-label={t('logs.refresh_button')}
                  >
                    <IconRefreshCw size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={downloadLogs}
                    disabled={!logState.buffer.length}
                    title={t('console_overview.download_buffer', { count: logState.buffer.length })}
                    aria-label={t('console_overview.download_buffer', {
                      count: logState.buffer.length,
                    })}
                  >
                    <IconDownload size={16} />
                    {results.length < logState.buffer.length && t('console_overview.download_all')}
                  </button>
                  <button
                    type="button"
                    onClick={clearLogs}
                    disabled={disableControls}
                    className={clearDisplayOnly ? undefined : styles.destructive}
                    title={t(clearDisplayOnly ? 'logs.clear_display_button' : 'logs.clear_button')}
                    aria-label={t(
                      clearDisplayOnly ? 'logs.clear_display_button' : 'logs.clear_button'
                    )}
                  >
                    <IconTrash2 size={16} />
                  </button>
                </div>
              </div>

              <div className={styles.sources}>
                <ToggleSwitch
                  checked={liveEnabled}
                  onChange={(enabled) => {
                    setLiveEnabled(enabled);
                    setLivePaused(false);
                    if (enabled) {
                      setAutoRefresh(false);
                      setFallbackPolling(true);
                      setLoading(false);
                      resetLiveLines();
                    }
                  }}
                  disabled={disableControls}
                  label={t('logs.live_connection')}
                />
                {liveEnabled && (
                  <span role="status" className={styles.liveStatus} data-state={live.state}>
                    {t(
                      live.state === 'error'
                        ? 'console_overview.live_failed'
                        : `logs.live_state_${live.state}`
                    )}
                  </span>
                )}
                {usingLiveLogs ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (livePaused) applyLiveFilters();
                      setLivePaused(!livePaused);
                    }}
                  >
                    {t(livePaused ? 'logs.live_resume' : 'logs.live_pause')}
                  </Button>
                ) : (
                  <ToggleSwitch
                    checked={filePolling && !fileLogsDisabled}
                    onChange={liveFallback ? setFallbackPolling : setAutoRefresh}
                    disabled={disableControls || fileLogsDisabled}
                    label={t('logs.auto_refresh')}
                  />
                )}
                {liveEnabled && (live.lastError || liveFallback) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={live.retry}
                    disabled={livePaused || disableControls}
                  >
                    {t('logs.live_reconnect')}
                  </Button>
                )}
                <div className={styles.viewOptions}>
                  {!loading && logState.buffer.length > 0 && (
                    <span
                      className={styles.resultCount}
                      title={t('logs.filtered_lines', {
                        count: logState.buffer.length - results.length,
                      })}
                    >
                      {results.length} / {logState.buffer.length} {t('logs.lines')}
                    </span>
                  )}
                  <ToggleSwitch
                    checked={showRawLogs}
                    onChange={setShowRawLogs}
                    label={
                      <span title={t('logs.show_raw_logs_hint')}>{t('logs.show_raw_logs')}</span>
                    }
                  />
                </div>
              </div>
              <div id={structuredFiltersPanelId} hidden={!structuredFiltersExpanded}>
                {structuredFiltersExpanded && (
                  <LogFilterPanel
                    filters={filters}
                    liveFilters={usingLiveLogs ? liveFilters : undefined}
                    onLiveChange={setLiveFilters}
                    hideManagement={hideManagementLogs}
                    setHideManagement={setHideManagementLogs}
                    clear={clearFilters}
                    canClear={filterCount > 0 || issuesOnly}
                  />
                )}
              </div>
              {!usingLiveLogs && error && (
                <div role="alert" className="error-box">
                  {error}
                </div>
              )}
              {liveEnabled && live.gapCount > 0 && (
                <span className={styles.liveGap} role="status">
                  {t('logs.live_gap', { count: live.gapCount })}
                </span>
              )}
              {liveFallback ? (
                <span className={styles.liveHint} role="status">
                  {t(
                    fileLogsDisabled
                      ? 'logs.live_and_file_unavailable_hint'
                      : fallbackPolling
                        ? 'logs.live_fallback_hint'
                        : 'console_overview.polling_stopped'
                  )}
                </span>
              ) : usingLiveLogs && live.lastError ? (
                <span className={styles.liveHint} role="status">
                  {live.lastError}
                </span>
              ) : (
                fileLogsDisabled &&
                !usingLiveLogs && (
                  <span className={styles.liveHint} role="status">
                    {t('logs.file_logging_disabled_hint')}
                  </span>
                )
              )}
            </div>

            {loading ? (
              <div className="hint" role="status">
                {t('logs.loading')}
              </div>
            ) : parsedVisibleLines.length > 0 ? (
              <div
                ref={scroller.logViewerRef}
                className={styles.logPanel}
                onScroll={scroller.handleLogScroll}
                tabIndex={0}
                role="region"
                aria-label={t('logs.log_content')}
              >
                {scroller.canLoadMore && (
                  <div className={styles.loadMoreBanner}>
                    <span>{t('logs.load_more_hint')}</span>
                    <span>{t('logs.loaded_lines', { count: parsedVisibleLines.length })}</span>
                    <span>{t('logs.hidden_lines', { count: visibleFrom })}</span>
                  </div>
                )}
                {showRawLogs ? (
                  <pre className={styles.rawLog} spellCheck={false}>
                    {rawVisibleText}
                  </pre>
                ) : (
                  <div className={styles.logList}>
                    {parsedVisibleLines.map((line, index) => {
                      const credentialName =
                        line.authName ||
                        (line.authIndex ? credentialNames.get(line.authIndex) : '');
                      const canTraceRequest = isTraceableRequestPath(line.path);
                      const error =
                        line.level === 'error' ||
                        line.level === 'fatal' ||
                        line.level === 'panic' ||
                        (line.statusCode ?? 0) >= 500;
                      return (
                        <div
                          key={`${visibleFrom + index}-${line.raw}`}
                          className={`${styles.logRow} ${error ? styles.rowError : isIssue(line) ? styles.rowWarn : ''}`}
                          onDoubleClick={() => {
                            void copyLogLine(line.raw);
                          }}
                          onPointerDown={(event) => {
                            if (!(event.target as Element).closest('button, details'))
                              startLongPress(event, line.requestId);
                          }}
                          onPointerUp={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onPointerMove={handleLongPressMove}
                          title={t('logs.double_click_copy_hint', {
                            defaultValue: 'Double-click to copy',
                          })}
                        >
                          <div className={styles.timestamp} title={line.timestamp}>
                            {line.timestamp ? formatUnixTimestamp(line.timestamp) : ''}
                          </div>
                          <div className={styles.rowMain}>
                            {line.level && (
                              <span
                                className={[
                                  styles.badge,
                                  line.level === 'info' ? styles.levelInfo : '',
                                  line.level === 'warn' ? styles.levelWarn : '',
                                  line.level === 'error' ||
                                  line.level === 'fatal' ||
                                  line.level === 'panic'
                                    ? styles.levelError
                                    : '',
                                  line.level === 'debug' ? styles.levelDebug : '',
                                  line.level === 'trace' ? styles.levelTrace : '',
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                              >
                                {line.level.toUpperCase()}
                              </span>
                            )}

                            {typeof line.statusCode === 'number' && (
                              <span
                                className={[
                                  styles.badge,
                                  styles.statusBadge,
                                  line.statusCode >= 200 && line.statusCode < 300
                                    ? styles.statusSuccess
                                    : line.statusCode >= 300 && line.statusCode < 400
                                      ? styles.statusInfo
                                      : line.statusCode >= 400 && line.statusCode < 500
                                        ? styles.statusWarn
                                        : styles.statusError,
                                ].join(' ')}
                              >
                                {line.statusCode}
                              </span>
                            )}

                            {line.method && (
                              <span className={[styles.badge, styles.methodBadge].join(' ')}>
                                {line.method}
                              </span>
                            )}

                            {line.path && (
                              <span className={styles.path} title={line.path}>
                                {line.path}
                              </span>
                            )}

                            {line.latency && <span className={styles.pill}>{line.latency}</span>}
                            {line.ip && <span className={styles.pill}>{line.ip}</span>}

                            {line.source && (
                              <span className={styles.source} title={line.source}>
                                {line.source}
                              </span>
                            )}

                            {line.requestId && requestLogEnabled ? (
                              <button
                                type="button"
                                className={styles.requestDownload}
                                title={t('logs.request_log_download_title')}
                                aria-label={`${t('logs.request_log_download_title')} ${line.requestId}`}
                                onClick={() => setRequestLogId(line.requestId ?? null)}
                              >
                                {t('logs.request_id_label')}: {line.requestId}
                              </button>
                            ) : (
                              line.requestId && (
                                <span
                                  className={[styles.badge, styles.requestIdBadge].join(' ')}
                                  title={line.requestId}
                                >
                                  {t('logs.request_id_label')}: {line.requestId}
                                </span>
                              )
                            )}

                            {line.authIndex && (
                              <span
                                className={`${styles.pill} ${styles.credentialName}`}
                                title={`${credentialName || t('logs.credential_unknown')}\n${line.authIndex}`}
                              >
                                {t('logs.credential_label')}: {credentialName || line.authIndex}
                              </span>
                            )}
                            {line.provider && <span className={styles.badge}>{line.provider}</span>}
                            {line.code && <span className={styles.pill}>{line.code}</span>}
                            {line.stage && <span className={styles.pill}>{line.stage}</span>}
                            {line.upstreamRequestId && (
                              <span className={styles.pill}>
                                {t('logs.upstream_request_id_label')}: {line.upstreamRequestId}
                              </span>
                            )}

                            {line.message && <span className={styles.message}>{line.message}</span>}
                            {line.responseBody && (
                              <details className={styles.responseDetails}>
                                <summary>{t('logs.response_body_label')}</summary>
                                <pre>{line.responseBody}</pre>
                              </details>
                            )}

                            {canTraceRequest && (
                              <button
                                type="button"
                                className={styles.traceButton}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  cancelLongPress();
                                  trace.openTraceModal(line);
                                }}
                                title={t('logs.trace_button')}
                              >
                                {t('logs.trace_button')}
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            className={styles.copyButton}
                            aria-label={t('console_overview.copy_line')}
                            title={t('console_overview.copy_line')}
                            onClick={() => void copyLogLine(line.raw)}
                            onDoubleClick={(event) => event.stopPropagation()}
                          >
                            <IconCopy size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : logState.buffer.length > 0 ? (
              <EmptyState
                title={t('logs.search_empty_title')}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery('');
                      clearFilters();
                      if (!search && !issuesOnly && !filterCount) setHideManagementLogs(false);
                    }}
                  >
                    {t(
                      !search && !issuesOnly && !filterCount
                        ? 'console_overview.show_management'
                        : 'logs.clear_filters'
                    )}
                  </Button>
                }
              />
            ) : (
              !error && (
                <EmptyState
                  title={t('logs.empty_title')}
                  description={
                    usingLiveLogs
                      ? t(livePaused ? 'logs.live_state_paused' : 'logs.live_empty_desc')
                      : undefined
                  }
                />
              )
            )}
          </>
        )}

        {activeTab === 'errors' && (
          <>
            <div className={styles.toolbar}>
              <LogSearch
                value={errorQuery}
                onChange={setErrorQuery}
                label={t('console_overview.search_errors')}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={loadErrorLogs}
                loading={loadingErrors}
                disabled={disableControls}
              >
                {t('common.refresh')}
              </Button>
            </div>
            {requestLogEnabled && (
              <div className={styles.liveGap}>{t('logs.error_logs_request_log_enabled')}</div>
            )}
            {errorLogsError && (
              <div className="error-box" role="alert">
                {errorLogsError}
              </div>
            )}
            {loadingErrors ? (
              <div className="hint" role="status">
                {t('common.loading')}
              </div>
            ) : (
              !errorLogsError &&
              (matchingErrors.length === 0 ? (
                <EmptyState
                  title={t(errorSearch ? 'logs.search_empty_title' : 'logs.error_logs_empty')}
                  description={
                    requestLogEnabled || errorSearch ? undefined : t('logs.error_logs_description')
                  }
                />
              ) : (
                <ul className={styles.errorPanel} aria-label={t('logs.error_logs_modal_title')}>
                  {matchingErrors.map((item) => (
                    <li key={item.name}>
                      <div>
                        <strong>{item.name}</strong>
                        <span>
                          {item.modified ? formatUnixTimestamp(item.modified) : ''}
                          {typeof item.size === 'number' && `  ${(item.size / 1024).toFixed(1)} KB`}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => downloadErrorLog(item.name)}
                        aria-label={`${t('logs.error_logs_download')} ${item.name}`}
                        disabled={disableControls}
                      >
                        {t('logs.error_logs_download')}
                      </Button>
                    </li>
                  ))}
                </ul>
              ))
            )}
          </>
        )}
      </div>

      <Modal
        open={Boolean(trace.traceLogLine)}
        onClose={trace.closeTraceModal}
        title={t('logs.trace_title')}
        footer={
          <>
            {trace.traceLogLine?.requestId && (
              <Button
                variant="secondary"
                onClick={() => {
                  if (trace.traceLogLine?.requestId) {
                    void downloadRequestLog(trace.traceLogLine.requestId);
                  }
                }}
                loading={requestLogDownloading}
              >
                {t('logs.trace_download_request_log')}
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={trace.closeTraceModal}
              disabled={requestLogDownloading}
            >
              {t('common.close')}
            </Button>
          </>
        }
      >
        {trace.traceLogLine && (
          <div className={styles.tracePanel}>
            <div className={styles.traceNotice}>{t('logs.trace_notice')}</div>

            <h3 className={styles.traceSectionTitle}>{t('logs.trace_log_info')}</h3>
            <div className={styles.traceInfoGrid}>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_request_id')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.requestId || '-'}</span>
              </div>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_method')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.method || '-'}</span>
              </div>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_path')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.path || '-'}</span>
              </div>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_status_code')}</span>
                <span className={styles.traceInfoValue}>
                  {typeof trace.traceLogLine.statusCode === 'number'
                    ? trace.traceLogLine.statusCode
                    : '-'}
                </span>
              </div>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_latency')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.latency || '-'}</span>
              </div>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_ip')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.ip || '-'}</span>
              </div>
              <div className={styles.traceInfoItem}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_timestamp')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.timestamp || '-'}</span>
              </div>
              <div className={`${styles.traceInfoItem} ${styles.traceInfoItemWide}`}>
                <span className={styles.traceInfoLabel}>{t('logs.trace_message')}</span>
                <span className={styles.traceInfoValue}>{trace.traceLogLine.message || '-'}</span>
              </div>
            </div>

            <div className={styles.traceCandidatesHeader}>
              <h3 className={styles.traceSectionTitle}>{t('logs.trace_candidates_title')}</h3>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void trace.refreshTraceUsageDetails().catch(() => {});
                }}
                loading={trace.traceLoading}
                disabled={requestLogDownloading}
              >
                {t('common.refresh')}
              </Button>
            </div>
            {trace.traceLoading ? (
              <div className="hint">{t('logs.trace_loading')}</div>
            ) : trace.traceError ? (
              <div className="error-box">{trace.traceError}</div>
            ) : trace.traceCandidates.length === 0 ? (
              <div className="hint">{t('logs.trace_no_match')}</div>
            ) : (
              <div className={styles.traceCandidates}>
                {trace.traceCandidates.map((candidate) => {
                  const sourceInfo = trace.resolveTraceSourceInfo(
                    String(candidate.detail.source ?? ''),
                    candidate.detail.auth_index
                  );
                  return (
                    <div
                      key={`${candidate.detail.__endpoint}-${candidate.detail.__modelName}-${candidate.detail.timestamp}-${candidate.detail.source}`}
                      className={styles.traceCandidate}
                    >
                      <div className={styles.traceCandidateHeader}>
                        {candidate.modelMatched && (
                          <span className={styles.traceModelBadge}>
                            {t('logs.trace_model_matched')}
                          </span>
                        )}
                        {candidate.timeDeltaMs !== null && (
                          <span className={styles.traceDelta}>
                            {t('logs.trace_delta_seconds', {
                              seconds: (candidate.timeDeltaMs / 1000).toFixed(2),
                            })}
                          </span>
                        )}
                      </div>
                      <div className={styles.traceCandidateGrid}>
                        <div className={styles.traceInfoItem}>
                          <span className={styles.traceInfoLabel}>{t('logs.trace_endpoint')}</span>
                          <span className={styles.traceInfoValue}>
                            {candidate.detail.__endpoint}
                          </span>
                        </div>
                        <div className={styles.traceInfoItem}>
                          <span className={styles.traceInfoLabel}>{t('logs.trace_model')}</span>
                          <span className={styles.traceInfoValue}>
                            {candidate.detail.__modelName || '-'}
                          </span>
                        </div>
                        <div className={styles.traceInfoItem}>
                          <span className={styles.traceInfoLabel}>{t('logs.trace_source')}</span>
                          <span
                            className={styles.traceInfoValue}
                            title={String(candidate.detail.source || '-')}
                          >
                            <span>{sourceInfo.displayName}</span>
                            {sourceInfo.type && (
                              <span className={styles.traceSourceType}>{sourceInfo.type}</span>
                            )}
                          </span>
                        </div>
                        <div className={styles.traceInfoItem}>
                          <span className={styles.traceInfoLabel}>
                            {t('logs.trace_auth_index')}
                          </span>
                          <span className={styles.traceInfoValue}>
                            {candidate.detail.auth_index ?? '-'}
                          </span>
                        </div>
                        <div className={styles.traceInfoItem}>
                          <span className={styles.traceInfoLabel}>{t('logs.trace_timestamp')}</span>
                          <span className={styles.traceInfoValue}>
                            {candidate.detail.timestamp || '-'}
                          </span>
                        </div>
                        <div className={styles.traceInfoItem}>
                          <span className={styles.traceInfoLabel}>{t('logs.trace_result')}</span>
                          <span className={styles.traceInfoValue}>
                            {candidate.detail.failed ? t('stats.failure') : t('stats.success')}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(requestLogId)}
        onClose={closeRequestLogModal}
        title={t('logs.request_log_download_title')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={closeRequestLogModal}
              disabled={requestLogDownloading}
            >
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                if (requestLogId) {
                  void downloadRequestLog(requestLogId);
                }
              }}
              loading={requestLogDownloading}
              disabled={!requestLogId}
            >
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        {requestLogId ? t('logs.request_log_download_confirm', { id: requestLogId }) : null}
      </Modal>
    </div>
  );
}
