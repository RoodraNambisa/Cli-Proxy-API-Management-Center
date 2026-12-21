import { memo, useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconChevronDown, IconChevronUp, IconSlidersHorizontal } from '@/components/ui/icons';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import type { LogStatus } from '@/services/api/logs';
import type { ParsedLogLine } from '@/features/logViewer/runtime/logTypes';
import type { BufferedLine } from '@/features/logViewer/runtime/useLogBuffer';
import { emptyLiveFilters } from '@/features/logViewer/runtime/useLogFilters';
import { useLogScroller } from '@/features/logViewer/runtime/useLogScroller';
import { useLogCredentialLink } from './logCredentials';
import { LogSearch } from './LogSearch';
import { LogFilterPanel } from './LogFilterPanel';
import { LogRow } from './LogRow';
import { LogTraceDialog } from './LogTraceDialog';
import { OriginalLogDialog } from './RequestLogDetail';
import { useLogMessages } from './logMessages';
import {
  RuntimeLogActions,
  RuntimeSourceControls,
  RuntimeLogNotices,
  RuntimeViewOptions,
} from './RuntimeLogControls';
import { useRuntimeLogQuery, useRuntimeLogRows, useRuntimeNames } from './useRuntimeLogRows';
import { useRuntimeLogCleanup, useRuntimeLogSource } from './useRuntimeLogSource';
import styles from '@/styles/views/LogsPage.module.scss';

interface Props {
  active: boolean;
  status: LogStatus | null;
  service: string;
  requestId: string;
  onFiles: (id: string) => void;
  onPrune: () => void;
  refreshStatus: () => void;
}

export function RuntimeLogs(props: Props) {
  const authIndex = useLogCredentialLink('run');
  return <RuntimeViewer key={authIndex} {...props} authIndex={authIndex} />;
}

type ViewportProps = {
  results: BufferedLine[];
  active: boolean;
  showRaw: boolean;
  credentialNames?: ReadonlyMap<string, string>;
  loadNames?: () => () => void;
  onRequest: (id: string) => void;
  onTrace: (line: ParsedLogLine) => void;
};

// Scrolling updates the mounted window without rerendering the filters or subscriptions.
const RuntimeLogViewport = memo(function RuntimeLogViewport({
  results,
  active,
  showRaw,
  credentialNames,
  loadNames,
  onRequest,
  onTrace,
}: ViewportProps) {
  const { t } = useTranslation();
  const { logViewerRef, handleLogScroll, visibleLines, first, padding } = useLogScroller(
    results,
    showRaw,
    active
  );

  // Older events only have an index. Load list metadata once, only for a visible
  // unresolved row, and keep the lookup local to the current runtime workspace.
  const needsNames =
    active &&
    !showRaw &&
    !!loadNames &&
    visibleLines.some(
      (line) => line.authIndex && !line.authName && !credentialNames?.has(line.authIndex)
    );
  useEffect(() => {
    if (needsNames) return loadNames?.();
  }, [loadNames, needsNames]);

  if (!results.length) return null;
  return (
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
              onRequest={onRequest}
              onTrace={onTrace}
            />
          ))
        )}
      </div>
    </div>
  );
});

function RuntimeEmptyState({
  loading,
  hasCached,
  showManagement,
  clear,
  description,
  onFiles,
}: {
  loading: boolean;
  hasCached: boolean;
  showManagement: boolean;
  clear: () => void;
  description?: string;
  onFiles?: () => void;
}) {
  const { t } = useTranslation();
  const m = useLogMessages();
  if (loading && !hasCached)
    return (
      <span className="hint" role="status">
        {t('logs.loading')}
      </span>
    );
  if (hasCached)
    return (
      <EmptyState
        title={t('logs.search_empty_title')}
        action={
          <Button variant="secondary" size="sm" onClick={clear}>
            {t(showManagement ? 'console_overview.show_management' : 'logs.clear_filters')}
          </Button>
        }
      />
    );
  return (
    <EmptyState
      title={t('logs.empty_title')}
      description={description}
      action={
        onFiles ? (
          <Button size="sm" variant="secondary" onClick={onFiles}>
            {m('viewFiles')}
          </Button>
        ) : undefined
      }
    />
  );
}

function RuntimeViewer(props: Props & { authIndex: string }) {
  const { active, status, requestId, authIndex, onFiles } = props;
  const m = useLogMessages();
  const { t } = useTranslation();
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [expanded, setExpanded] = useLocalStorage('logsPage.structuredFiltersExpanded', false);
  const searchState = useRuntimeLogQuery(requestId, authIndex);
  const { liveFilters, setLiveFilters, setSearchQuery, setHideManagement } = searchState;
  const [trace, setTrace] = useState<ParsedLogLine>();
  const [originalId, setOriginalId] = useState<string>();
  const { fileNames, setFileNames, revokeNames, loadNames } = useRuntimeNames();
  const panelId = useId();

  const resetDetails = useCallback(
    (reason?: 'revoke') => {
      setTrace(undefined);
      setOriginalId(undefined);
      if (reason === 'revoke') revokeNames();
    },
    [revokeNames]
  );
  const source = useRuntimeLogSource(props, searchState.query, resetDetails);
  const { buffer, live, file, mode, denied } = source;
  const { usingLive, paused } = mode;
  const closeDetails = !active || denied;
  if (denied && fileNames) setFileNames(undefined);
  if (closeDetails && trace) setTrace(undefined);
  if (closeDetails && originalId) setOriginalId(undefined);
  const cleanup = useRuntimeLogCleanup(props, mode, file, denied);
  const { cached, credentialNames, filters, filterCount, lines, issues } = useRuntimeLogRows(
    buffer.lines,
    { usingLive, paused, connected: live.state === 'connected' },
    searchState,
    fileNames,
    expanded
  );
  const results = issuesOnly ? issues : lines;
  const clearFilters = () => {
    filters.clearStructuredFilters();
    setLiveFilters(emptyLiveFilters);
    setIssuesOnly(false);
  };
  const request = useCallback(
    (id: string) => {
      setTrace(undefined);
      if (status) onFiles(id);
      else setOriginalId(id);
    },
    [status, onFiles]
  );
  const showManagement = !searchState.search && !issuesOnly && !filterCount;

  return (
    <>
      <div className={styles.controls}>
        <div className={styles.toolbar}>
          <LogSearch
            label={t('logs.search_placeholder')}
            value={searchState.searchQuery}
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
          <RuntimeLogActions
            cached={cached}
            results={results}
            refresh={source.refresh}
            refreshDisabled={file.loading || (usingLive && paused)}
            clearDisplay={() => (usingLive ? live.clearDisplay() : file.clear())}
          />
        </div>
        <div className={styles.sources}>
          <RuntimeSourceControls
            mode={mode}
            live={live}
            selectSource={source.selectSource}
            onPolling={source.setFilePolling}
            onFollow={(follow) => {
              if (follow) searchState.apply();
              source.setPaused(!follow);
            }}
          >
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
          </RuntimeSourceControls>
          <RuntimeViewOptions
            count={results.length}
            total={cached.length}
            showRaw={showRaw}
            setShowRaw={setShowRaw}
            cleanup={cleanup}
          />
        </div>
        <div id={panelId} hidden={!expanded}>
          {expanded && (
            <LogFilterPanel
              filters={filters}
              liveFilters={liveFilters}
              live={usingLive}
              disabled={!active || denied}
              onLiveChange={setLiveFilters}
              hideManagement={searchState.hideManagement}
              setHideManagement={setHideManagement}
              clear={clearFilters}
              canClear={filterCount > 0 || issuesOnly}
            />
          )}
        </div>
        <RuntimeLogNotices
          mode={mode}
          live={live}
          file={file}
          fileOff={source.fileOff}
          clipped={buffer.clipped}
        />
      </div>
      <RuntimeLogViewport
        results={results}
        active={active}
        showRaw={showRaw}
        credentialNames={credentialNames}
        loadNames={!denied && !fileNames ? loadNames : undefined}
        onRequest={request}
        onTrace={setTrace}
      />
      {!results.length && (cached.length > 0 || file.loading || !file.error || usingLive) && (
        <RuntimeEmptyState
          loading={file.loading}
          hasCached={cached.length > 0}
          showManagement={showManagement}
          clear={() => {
            setSearchQuery('');
            clearFilters();
            if (showManagement) setHideManagement(false);
          }}
          description={
            source.noSource && !source.fileOff
              ? m('noSource')
              : usingLive
                ? t(paused ? 'logs.live_state_paused' : 'logs.live_empty_desc')
                : undefined
          }
          onFiles={source.noSource ? () => onFiles('') : undefined}
        />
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
