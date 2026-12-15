import {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  IconChevronDown,
  IconChevronUp,
  IconDownload,
  IconRefreshCw,
  IconSlidersHorizontal,
  IconTrash2,
} from '@/components/ui/icons';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useConfigStore, useNotificationStore } from '@/stores';
import { authFilesApi } from '@/services/api/authFiles';
import { logsApi, type LogStatus } from '@/services/api/logs';
import { normalizeAuthIndex } from '@/utils/usage';
import { downloadBlob } from '@/utils/download';
import { MANAGEMENT_API_PREFIX } from '@/utils/constants';
import { isIssue, resolveStatusGroup, type ParsedLogLine } from '@/pages/hooks/logTypes';
import { useLogFilters, emptyLiveFilters, liveFields } from '@/pages/hooks/useLogFilters';
import { useLiveLogs } from '@/pages/hooks/useLiveLogs';
import { useFileLogs } from '@/pages/hooks/useFileLogs';
import { useLogBuffer } from '@/pages/hooks/useLogBuffer';
import { useLogScroller } from '@/pages/hooks/useLogScroller';
import { matchesLiveFilters, useLiveQuery } from './liveFilters';
import { useLogCredentialLink } from './logCredentials';
import { LogSearch } from './LogSearch';
import { LogFilterPanel } from './LogFilterPanel';
import { LogRow } from './LogRow';
import { LogTraceDialog } from './LogTraceDialog';
import { OriginalLogDialog } from './RequestLogDetail';
import { useLogMessages } from './logMessages';
import styles from '@/pages/LogsPage.module.scss';

interface Props {
  active: boolean;
  status: LogStatus | null;
  service: string;
  requestId: string;
  onFiles: (id: string) => void;
  onPrune: () => void;
  refreshStatus: () => void;
}

const NAME_PAGE_SIZE = 100;

function rememberName(names: Map<string, string>, index: string, name: string) {
  // Ambiguous indexes must not attribute a request to an arbitrary file.
  names.set(index, names.has(index) && names.get(index) !== name ? '' : name);
}

async function readCredentialNames(signal: AbortSignal) {
  const { files, pagination } = await authFilesApi.listPaged(
    { page: 1, pageSize: NAME_PAGE_SIZE },
    undefined,
    signal
  );
  const names = new Map<string, string>();
  // Some old servers silently ignore pagination. Never walk or cache an unpaged list.
  const size = pagination?.page_size;
  if (
    signal.aborted ||
    pagination?.enabled !== true ||
    pagination.page !== 1 ||
    !size ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > NAME_PAGE_SIZE ||
    files.length > size
  )
    return names;
  for (const file of files) {
    const index = normalizeAuthIndex(file.authIndex ?? file.auth_index);
    if (index && typeof file.name === 'string' && file.name.trim())
      rememberName(names, index, file.name);
  }
  return names;
}

export function RuntimeLogs(props: Props) {
  const authIndex = useLogCredentialLink('run');
  return <RuntimeViewer key={authIndex} {...props} authIndex={authIndex} />;
}

function RuntimeViewer({
  active,
  authIndex,
  status,
  service,
  requestId,
  onFiles,
  onPrune,
  refreshStatus,
}: Props & { authIndex: string }) {
  const m = useLogMessages();
  const { t } = useTranslation();
  const { showNotification, showConfirmation } = useNotificationStore();
  // A legacy server has no status endpoint. Keep only its two source flags while
  // a header refresh temporarily clears the configuration for this connection.
  const legacySettings = useConfigStore(
    useShallow(({ config }) =>
      !status && config
        ? {
            file: config.loggingToFile !== false,
            live: config.remoteManagement?.liveLogs?.enabled !== false,
          }
        : null
    )
  );
  const [legacy, setLegacy] = useState(legacySettings);
  if (legacySettings && legacySettings !== legacy) setLegacy(legacySettings);
  const fileWriting = status?.file_logging_enabled ?? legacy?.file ?? true;
  const fileAvailable = fileWriting || (status?.groups?.main?.count ?? 0) > 0;
  const liveAvailable = status?.live_logs_enabled ?? legacy?.live ?? true;
  const [oldPreference] = useLocalStorage('logsPage.liveEnabled', false);
  const [preferLive, setPreferLive] = useLocalStorage(
    'logsPage.source.' + service,
    status ? true : oldPreference
  );
  const liveEnabled = liveAvailable && (!fileAvailable || preferLive);
  const [paused, setPaused] = useState(false);
  const [polling, setPolling] = useState(false);
  const [fallbackPolling, setFallbackPolling] = useState<boolean>();
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [expanded, setExpanded] = useLocalStorage('logsPage.structuredFiltersExpanded', false);
  const [hideManagement, setHideManagement] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const search = useDeferredValue(searchQuery).trim().toLowerCase();
  const [liveFilters, setLiveFilters] = useState({ ...emptyLiveFilters, requestId, authIndex });
  const [trace, setTrace] = useState<ParsedLogLine>();
  const [originalId, setOriginalId] = useState<string>();
  const [fileNames, setFileNames] = useState<Map<string, string>>();
  const nameLookup = useRef<AbortController | null>(null);
  const panelId = useId();

  const buffer = useLogBuffer(active && liveEnabled && !paused);
  const resetBuffer = buffer.reset;
  const reset = useCallback(
    (reason?: 'revoke') => {
      resetBuffer();
      setTrace(undefined);
      setOriginalId(undefined);
      if (reason === 'revoke') {
        nameLookup.current?.abort();
        setFileNames(undefined);
      }
    },
    [resetBuffer]
  );
  const { query, local, apply } = useLiveQuery(liveFilters, search, hideManagement);
  const live = useLiveLogs({
    enabled: liveEnabled,
    active,
    paused,
    connected: true,
    scopeKey: service,
    status,
    query,
    onLine: buffer.onLine,
    onReset: reset,
  });
  const usingLive = liveEnabled && !live.usingFallback;
  const filePolling = live.usingFallback ? (fallbackPolling ?? fileWriting) : polling;
  const file = useFileLogs({
    enabled: fileAvailable && !usingLive,
    active,
    polling: filePolling,
    onFile: buffer.onFile,
    reset,
  });
  const source = usingLive ? 'live' : fileAvailable ? 'file' : 'none';
  const previousSource = useRef({ source, fallback: live.usingFallback });
  const clearFile = file.clear;
  useLayoutEffect(() => {
    const previous = previousSource.current;
    previousSource.current = { source, fallback: live.usingFallback };
    // A successful fallback retry already reset on open and may have received new events.
    if (previous.source !== source && !(previous.fallback && source === 'live')) clearFile(true);
  }, [source, live.usingFallback, clearFile]);
  const fileDisabled = !fileAvailable || file.unavailable;
  const denied = usingLive ? live.denied : file.denied;
  const closeDetails = !active || denied;
  if (denied && fileNames) setFileNames(undefined);
  if (closeDetails && trace) setTrace(undefined);
  if (closeDetails && originalId) setOriginalId(undefined);
  const refresh = async () => {
    refreshStatus();
    if (usingLive && !paused) live.retry();
    else if (!usingLive) await file.refresh();
  };
  useHeaderRefresh(refresh, active);

  const canClearLegacy = active && !usingLive && !status && !fileDisabled;
  const clearController = useRef<AbortController | null>(null);
  const pendingClear = useRef<(() => Promise<void>) | null>(null);
  useLayoutEffect(() => {
    if (!canClearLegacy) return;
    const controller = new AbortController();
    clearController.current = controller;
    return () => {
      controller.abort();
      const store = useNotificationStore.getState();
      if (pendingClear.current && store.confirmation.options?.onConfirm === pendingClear.current)
        store.hideConfirmation();
      pendingClear.current = null;
    };
  }, [canClearLegacy]);

  const clearLegacy = () => {
    const signal = clearController.current?.signal;
    if (!canClearLegacy || !signal || signal.aborted) return;
    const onConfirm = async () => {
      if (
        signal.aborted ||
        pendingClear.current !== onConfirm ||
        useNotificationStore.getState().confirmation.options?.onConfirm !== onConfirm
      )
        return;
      pendingClear.current = null;
      try {
        await logsApi.clearLogs(signal);
        if (signal.aborted) return;
        file.clear(true);
        showNotification(t('logs.clear_success'), 'success');
      } catch {
        if (!signal.aborted) showNotification(t('notification.delete_failed'), 'error');
      }
    };
    pendingClear.current = onConfirm;
    showConfirmation({
      title: m('clearFile'),
      message: m('clearWarning'),
      variant: 'danger',
      confirmText: m('confirm'),
      onConfirm,
    });
  };

  // During debounce and retries the retained rows can belong to the previous query.
  // Scope both the view and the full download without discarding the paused buffer.
  const pendingQuery = usingLive && !paused && (local !== query || live.state !== 'connected');
  const cached = useMemo(
    () =>
      pendingQuery ? buffer.lines.filter((line) => matchesLiveFilters(line, local)) : buffer.lines,
    [buffer.lines, pendingQuery, local]
  );
  const credentialNames = useMemo(() => {
    if (
      !usingLive ||
      !cached.some((line) => line.authIndex && !line.authName && !fileNames?.has(line.authIndex))
    )
      return fileNames;
    // Only structured live events can supply a name for another row. File text may
    // span different credential generations or contain an untrusted message.
    const recorded = new Map(fileNames);
    for (const line of cached) {
      if (line.authIndex && line.authName && !fileNames?.has(line.authIndex))
        rememberName(recorded, line.authIndex, line.authName);
    }
    return recorded;
  }, [usingLive, cached, fileNames]);
  const matched = useMemo(
    () =>
      cached.filter((line) => {
        if (local.requestId && line.requestId !== local.requestId) return false;
        if ((!usingLive || paused) && !matchesLiveFilters(line, local)) return false;
        if (hideManagement && (line.path || line.raw).includes(MANAGEMENT_API_PREFIX)) return false;
        if (!search || line.raw.toLowerCase().includes(search)) return true;
        return (
          !line.authName &&
          line.authIndex &&
          credentialNames?.get(line.authIndex)?.toLowerCase().includes(search)
        );
      }),
    [cached, usingLive, paused, local, hideManagement, search, credentialNames]
  );
  const filters = useLogFilters({ parsedLines: matched, expanded });
  const filterCount =
    filters.methodFilters.length +
    filters.pathFilters.length +
    filters.statusFilters.length +
    liveFields.filter((key) => liveFilters[key].trim()).length;
  const clearFilters = () => {
    filters.clearStructuredFilters();
    setLiveFilters(emptyLiveFilters);
    setIssuesOnly(false);
  };
  const { methodFilterSet, statusFilterSet, pathFilterSet, hasStructuredFilters } = filters;
  const lines = useMemo(() => {
    if (!hasStructuredFilters) return matched;
    return matched.filter((line) => {
      if (methodFilterSet.size && (!line.method || !methodFilterSet.has(line.method))) return false;
      const group = resolveStatusGroup(line.statusCode);
      if (statusFilterSet.size && (!group || !statusFilterSet.has(group))) return false;
      return !pathFilterSet.size || (line.path && pathFilterSet.has(line.path));
    });
  }, [matched, methodFilterSet, statusFilterSet, pathFilterSet, hasStructuredFilters]);
  const issues = useMemo(() => lines.filter(isIssue), [lines]);
  const results = issuesOnly ? issues : lines;
  const { logViewerRef, handleLogScroll, visibleLines, first, padding } = useLogScroller(
    results,
    showRaw,
    active
  );
  // Older events only have an index. Load list metadata once, only for a visible
  // unresolved row, and keep the lookup local to the current runtime workspace.
  const needsNames =
    active &&
    !denied &&
    !showRaw &&
    !fileNames &&
    visibleLines.some(
      (line) => line.authIndex && !line.authName && !credentialNames?.has(line.authIndex)
    );
  useEffect(() => {
    if (!needsNames) return;
    const controller = new AbortController();
    nameLookup.current = controller;
    const { signal } = controller;
    void readCredentialNames(signal)
      .catch(() => new Map<string, string>())
      .then((names) => {
        if (!signal.aborted) setFileNames(names);
      });
    return () => {
      controller.abort();
      nameLookup.current = null;
    };
  }, [needsNames]);

  const request = useCallback(
    (id: string) => {
      setTrace(undefined);
      if (status) onFiles(id);
      else setOriginalId(id);
    },
    [status, onFiles]
  );
  const download = (filtered: boolean) => {
    const text = (filtered ? results : cached).map((line) => line.raw).join('\n');
    downloadBlob({
      filename: filtered ? 'filtered-logs.txt' : 'logs.txt',
      blob: new Blob([text], { type: 'text/plain' }),
    });
    showNotification(t('logs.download_success'), 'success');
  };
  const selectSource = (enable: boolean) => {
    if (enable === liveEnabled) {
      if (enable && live.usingFallback) live.retry();
      return;
    }
    setPreferLive(enable);
    if (!enable && live.usingFallback) {
      setPolling(filePolling);
      return;
    }
    setPaused(false);
    setPolling(false);
    setFallbackPolling(undefined);
  };
  const noSource = !usingLive && fileDisabled;
  const fileOff = noSource && liveAvailable && !live.usingFallback && !denied;

  return (
    <>
      <div className={styles.controls}>
        <div className={styles.toolbar}>
          <LogSearch
            label={t('logs.search_placeholder')}
            value={searchQuery}
            onChange={setSearchQuery}
          />
          <button
            type="button"
            className={styles.filterButton}
            aria-pressed={issuesOnly}
            onClick={() => setIssuesOnly(!issuesOnly)}
          >
            {m('issues')} <span>{issues.length}</span>
          </button>
          <button
            type="button"
            className={styles.filterButton}
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls={panelId}
            title={t(expanded ? 'logs.filter_panel_collapse' : 'logs.filter_panel_expand')}
          >
            <IconSlidersHorizontal size={15} />
            {t('console_overview.filters')}
            {filterCount > 0 && <span>{filterCount}</span>}
            {expanded ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </button>
          <div className={styles.actions}>
            <button
              type="button"
              onClick={refresh}
              disabled={file.loading || (usingLive && paused)}
              title={t('logs.refresh_button')}
              aria-label={t('logs.refresh_button')}
            >
              <IconRefreshCw size={16} />
            </button>
            {results.length < cached.length && (
              <button
                type="button"
                disabled={!results.length}
                onClick={() => download(true)}
                title={m('filtered')}
                aria-label={m('filtered')}
              >
                <IconDownload size={16} />
                {results.length}
              </button>
            )}
            <button
              type="button"
              disabled={!cached.length}
              onClick={() => download(false)}
              title={t('console_overview.download_buffer', { count: cached.length })}
              aria-label={t('console_overview.download_buffer', { count: cached.length })}
            >
              <IconDownload size={16} />
              {results.length < cached.length && t('console_overview.download_all')}
            </button>
            <button
              type="button"
              onClick={() => (usingLive ? live.clearDisplay() : file.clear())}
              title={t('logs.clear_display_button')}
              aria-label={t('logs.clear_display_button')}
            >
              <IconTrash2 size={16} />
            </button>
          </div>
        </div>
        <div className={styles.sources}>
          <div className={styles.tabBar} role="group" aria-label={m('source')}>
            <button
              type="button"
              onClick={() => selectSource(true)}
              disabled={!liveAvailable}
              aria-pressed={usingLive}
            >
              {m('live')}
            </button>
            <button
              type="button"
              onClick={() => selectSource(false)}
              disabled={!fileAvailable}
              aria-pressed={!usingLive && !fileDisabled}
            >
              {m('file')}
            </button>
          </div>
          {!!liveFilters.requestId && !expanded && (
            <button
              type="button"
              className={styles.filterChip}
              title={t('logs.clear_filters')}
              onClick={() => setLiveFilters({ ...liveFilters, requestId: '' })}
            >
              {t('logs.request_id_label')} {liveFilters.requestId} ×
            </button>
          )}
          {liveEnabled && (
            <span role="status" className={styles.liveStatus} data-state={live.state}>
              {t(
                live.state === 'error'
                  ? 'console_overview.live_failed'
                  : 'logs.live_state_' + live.state
              )}
            </span>
          )}
          {usingLive ? (
            <ToggleSwitch
              checked={!paused}
              label={m('follow')}
              onChange={(follow) => {
                if (follow) apply();
                setPaused(!follow);
              }}
            />
          ) : (
            !fileDisabled && (
              <ToggleSwitch
                checked={filePolling}
                onChange={live.usingFallback ? setFallbackPolling : setPolling}
                label={t('logs.auto_refresh')}
              />
            )
          )}
          {liveEnabled && (live.lastError || live.state === 'error' || live.usingFallback) && (
            <Button variant="ghost" size="sm" disabled={paused} onClick={live.retry}>
              {t('logs.live_reconnect')}
            </Button>
          )}
          <div className={styles.viewOptions}>
            {!!cached.length && (
              <span className={styles.resultCount}>
                {results.length} / {cached.length} {t('logs.lines')}
              </span>
            )}
            <ToggleSwitch
              checked={showRaw}
              onChange={setShowRaw}
              label={<span title={t('logs.show_raw_logs_hint')}>{t('logs.show_raw_logs')}</span>}
            />
            {!usingLive && !denied && (status ? status.available : canClearLegacy) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={!status && file.loading}
                onClick={status ? onPrune : clearLegacy}
              >
                {m(status ? 'prune' : 'clearFile')}
              </Button>
            )}
          </div>
        </div>
        <div id={panelId} hidden={!expanded}>
          {expanded && (
            <LogFilterPanel
              filters={filters}
              liveFilters={liveFilters}
              live={usingLive}
              disabled={!active || denied}
              onLiveChange={setLiveFilters}
              hideManagement={hideManagement}
              setHideManagement={setHideManagement}
              clear={clearFilters}
              canClear={filterCount > 0 || issuesOnly}
            />
          )}
        </div>
        {!usingLive && file.error && (
          <div role="alert" className="error-box">
            {file.error}
          </div>
        )}
        {fileOff && (
          <span className={styles.liveHint} role="status">
            {t('logs.file_logging_disabled_hint')}
          </span>
        )}
        {liveEnabled && live.gapCount > 0 && (
          <span className={styles.liveGap} role="status">
            {t('logs.live_gap', { count: live.gapCount })}
          </span>
        )}
        {live.usingFallback && !file.denied ? (
          <span className={styles.liveHint} role="status">
            {t(
              fileDisabled
                ? 'logs.live_and_file_unavailable_hint'
                : filePolling
                  ? 'logs.live_fallback_hint'
                  : 'console_overview.polling_stopped'
            )}
          </span>
        ) : (
          usingLive &&
          (live.lastError || live.denied) && (
            <span className={styles.liveHint} role="status">
              {live.denied ? m('denied') : live.lastError}
            </span>
          )
        )}
        {buffer.clipped && (
          <span className={styles.liveGap} role="status">
            {m('clipped')}
          </span>
        )}
        {!usingLive && file.gap && (
          <span className={styles.liveGap} role="status">
            {m(file.gap === 'reset' ? 'fileGap' : 'fileSkipped')}
          </span>
        )}
        {!usingLive && !fileDisabled && file.legacy && filePolling && (
          <span className={styles.liveHint}>{m('legacyPoll')}</span>
        )}
      </div>
      {file.loading && !cached.length ? (
        <span className="hint" role="status">
          {t('logs.loading')}
        </span>
      ) : results.length ? (
        <div
          ref={logViewerRef}
          className={styles.logPanel}
          onScroll={handleLogScroll}
          tabIndex={0}
          role="region"
          aria-label={t('logs.log_content')}
        >
          <div className={styles.logList} style={padding}>
            {showRaw ? (
              <pre className={styles.rawLog} spellCheck={false}>
                {visibleLines.map((line) => line.raw).join('\n')}
              </pre>
            ) : (
              visibleLines.map((line, index) => (
                <LogRow
                  key={line.serial}
                  line={line}
                  resolvedName={line.authIndex ? credentialNames?.get(line.authIndex) : undefined}
                  index={first + index}
                  onRequest={request}
                  onTrace={setTrace}
                />
              ))
            )}
          </div>
        </div>
      ) : cached.length ? (
        <EmptyState
          title={t('logs.search_empty_title')}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                clearFilters();
                if (!search && !issuesOnly && !filterCount) setHideManagement(false);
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
        (!file.error || usingLive) && (
          <EmptyState
            title={t('logs.empty_title')}
            description={
              noSource && !fileOff
                ? m('noSource')
                : usingLive
                  ? t(paused ? 'logs.live_state_paused' : 'logs.live_empty_desc')
                  : undefined
            }
            action={
              noSource ? (
                <Button size="sm" variant="secondary" onClick={() => onFiles('')}>
                  {m('viewFiles')}
                </Button>
              ) : undefined
            }
          />
        )
      )}
      {active && trace && (
        <LogTraceDialog
          line={trace}
          resolvedName={trace.authIndex ? credentialNames?.get(trace.authIndex) : undefined}
          onClose={() => setTrace(undefined)}
          onFiles={request}
        />
      )}
      {active && originalId && (
        <OriginalLogDialog
          target={{ requestId: originalId }}
          onClose={() => setOriginalId(undefined)}
        />
      )}
    </>
  );
}
