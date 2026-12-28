import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UsageDetail } from '@/utils/usage';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { IconChevronLeft, IconChevronRight, IconRefreshCw } from '@/components/ui/icons';
import { UsageErrorDetails } from '@/components/usage/UsageErrorDetails';
import { useAuthStore } from '@/stores/useAuthStore';
import { useDetailPage } from './useDetailPage';
import { useDetailFilters } from './useDetailFilters';
import { RequestFilters } from './RequestFilters';
import { RequestTable } from './RequestTable';
import { RequestInspector } from './RequestInspector';
import { ColumnChooser } from './ColumnChooser';
import { initialColumns, isColumn, visibleColumns } from './columns';
import { useColumnPreferences } from './useColumnPreferences';
import { exportEventCsv, exportEventJson } from './export';
import { useEventRows, type RequestEventsDetailsCardProps, type RequestEventRow } from './rows';
import styles from './Details.module.scss';

export function RequestEventsDetailsCard(props: RequestEventsDetailsCardProps) {
  const connection = useAuthStore((s) => s.connectionGeneration);
  return <RequestHistory key={connection} {...props} />;
}

function useRequestSelection(
  open: boolean,
  first: UsageDetail | undefined,
  rows: RequestEventRow[]
) {
  // Retain the inspector across label refreshes and short-page appends only.
  const [selection, setSelection] = useState<{ id: string; error: boolean; first: typeof first }>();
  const selected =
    selection && selection.first === first
      ? rows.find((row) => row.id === selection.id)
      : undefined;
  const inspector = selected && !selection?.error ? selected : undefined;
  const errorRow = selected && selection?.error ? selected : undefined;
  const [inline, setInline] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const root = frame.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setInline(entry.contentRect.width >= 1270));
    ro.observe(root);
    return () => ro.disconnect();
  }, [open]);
  const close = useCallback(() => {
    setSelection(undefined);
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
  }, []);
  const select = useCallback(
    (row: RequestEventRow, el: HTMLTableRowElement) => {
      opener.current = el.querySelector('button[aria-expanded]');
      setSelection((prev) =>
        prev?.first === first && prev?.id === row.id && !prev.error
          ? undefined
          : { id: row.id, error: false, first }
      );
    },
    [first]
  );
  const showError = useCallback(
    (row: RequestEventRow, el?: HTMLButtonElement) => {
      if (el) opener.current = el;
      setSelection({ id: row.id, error: true, first });
    },
    [first]
  );
  const position = selected ? rows.indexOf(selected) : -1;
  const move = useCallback(
    (delta: number) => {
      const index = position + delta;
      if (position < 0 || index < 0 || index >= rows.length) return;
      opener.current =
        frame.current?.querySelectorAll<HTMLButtonElement>('tbody > tr button[aria-expanded]')[
          index
        ] ?? null;
      setSelection({ id: rows[index].id, error: false, first });
    },
    [first, position, rows]
  );

  return { frame, inline, inspector, errorRow, close, select, showError, position, move };
}

function EmptyHistory({
  history,
  filters,
  disabled,
}: {
  history: ReturnType<typeof useDetailPage>;
  filters: ReturnType<typeof useDetailFilters>;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const { page, loading, offset } = history;
  if (history.error || filters.invalid) return null;
  if (loading || !page || filters.pending)
    return <div className={styles.hint}>{t('common.loading')}</div>;
  return (
    <>
      <EmptyState
        title={t(
          filters.active
            ? 'usage_stats.request_events_no_result_title'
            : 'usage_stats.request_events_empty_title'
        )}
        description={t(
          filters.active
            ? 'usage_stats.request_events_no_result_desc'
            : 'usage_stats.request_events_empty_desc'
        )}
      />
      {offset > 0 && (
        <div className={styles.pages}>
          <Button variant="secondary" size="sm" disabled={disabled} onClick={history.previous}>
            <IconChevronLeft size={14} />
            {t('detail_desk.previous')}
          </Button>
        </div>
      )}
    </>
  );
}

function HistoryButtons({
  ready,
  filters,
  history,
  rows,
}: {
  ready: boolean;
  filters: ReturnType<typeof useDetailFilters>;
  history: ReturnType<typeof useDetailPage>;
  rows: ReturnType<typeof useEventRows>['rows'];
}) {
  const { t } = useTranslation();
  const { loading } = history;
  // A one-shot choice, independent of saved columns and scoped to this page.
  const exportTarget = useRef<HTMLInputElement>(null);
  const exportIp = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (exportTarget.current) exportTarget.current.checked = false;
    if (exportIp.current) exportIp.current.checked = false;
  }, [history.page?.details]);
  const exportPage = (download: typeof exportEventCsv) => {
    const includeTarget = exportTarget.current?.checked === true;
    const includeClientIp = exportIp.current?.checked === true;
    if (exportTarget.current) exportTarget.current.checked = false;
    if (exportIp.current) exportIp.current.checked = false;
    download(rows, { includeClientIp, includeTarget });
  };
  const refresh = () => {
    if (filters.pending) filters.flush();
    history.refresh();
  };
  return (
    <>
      <Button variant="ghost" size="sm" onClick={filters.reset} disabled={!filters.active}>
        {t('usage_stats.clear_filters')}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={refresh}
        disabled={loading || history.filtersUnavailable || filters.invalid}
      >
        <IconRefreshCw size={14} />
        {t('usage_stats.refresh')}
      </Button>
      {ready &&
        rows.some(
          (row) => row.record.upstream_target || row.attempts?.some((step) => step.upstream_target)
        ) && (
          <label className={styles.exportIp}>
            <input ref={exportTarget} type="checkbox" autoComplete="off" />
            {t('detail_desk.export_target')}
          </label>
        )}
      {ready && rows.some((row) => row.record.client_ip) && (
        <label className={styles.exportIp}>
          <input ref={exportIp} type="checkbox" autoComplete="off" />
          {t('detail_desk.export_ip')}
        </label>
      )}
      <Button
        variant="secondary"
        size="sm"
        title={t('detail_desk.export_page')}
        onClick={() => exportPage(exportEventCsv)}
        disabled={!ready}
      >
        {t('usage_stats.export_csv')}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        title={t('detail_desk.export_page')}
        onClick={() => exportPage(exportEventJson)}
        disabled={!ready}
      >
        {t('usage_stats.export_json')}
      </Button>
    </>
  );
}

function RequestHistory(props: RequestEventsDetailsCardProps) {
  const { t } = useTranslation();
  const { active, availabilityStatus: status, availabilityError, range, onRefresh } = props;
  const [requested, setRequested] = useState(false);
  const opened = active ?? requested;
  const available = status === 'ready' || status === 'empty';
  const filters = useDetailFilters(range);
  const history = useDetailPage({
    query: filters.query,
    active: available && opened,
    pending: filters.pending,
    onRefresh,
  });
  const { page, loading, filtersSupported, unsupported } = history;
  const open = opened && available && !unsupported;
  const data = useEventRows(
    props,
    page?.details,
    open,
    page?.attemptAuthLabels,
    filters.selectedAuth
  );
  const rows = useMemo(() => (filters.pending ? [] : data.rows), [filters.pending, data.rows]);
  const preferences = useColumnPreferences();
  const [preview, setPreview] = useState<readonly string[]>();
  // A preview and its save share one visible column set. Keep row memoization
  // when only the preference revision changes.
  const selectionKey = (preview ?? preferences.saved)?.filter(isColumn).join(',') ?? '';
  const columns = useMemo(
    () =>
      visibleColumns(
        selectionKey ? selectionKey.split(',') : undefined,
        initialColumns(filtersSupported, rows)
      ),
    [selectionKey, filtersSupported, rows]
  );
  const { frame, inline, inspector, errorRow, close, select, showError, position, move } =
    useRequestSelection(open, page?.details[0], rows);
  const disabled = loading || filters.pending;
  const viewReady = open && !disabled && !!rows.length;
  if (active === false) return null;
  const title = t('usage_stats.request_events_title');
  const hint =
    status === 'disabled'
      ? t('usage_stats.state_disabled')
      : status === 'unsupported'
        ? t('usage_stats.state_unsupported')
        : status === 'error'
          ? availabilityError || t('usage_stats.loading_error')
          : t('common.loading');
  return (
    <Card
      title={title}
      className={styles.card}
      extra={
        <div className={styles.actions}>
          {open ? (
            <>
              <ColumnChooser
                key={errorRow || (inspector && !inline) ? 'covered' : 'available'}
                columns={columns}
                preferences={preferences}
                preview={setPreview}
              />
              <HistoryButtons ready={viewReady} filters={filters} history={history} rows={rows} />
            </>
          ) : (
            available &&
            !unsupported && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRequested(true)}
                disabled={props.loading}
              >
                {t('usage_stats.request_events_load')}
              </Button>
            )
          )}
        </div>
      }
    >
      {!available ? (
        <div className={styles.hint}>{hint}</div>
      ) : unsupported ? (
        <div className={styles.hint}>{t('usage_stats.state_unsupported')}</div>
      ) : !opened ? (
        <EmptyState
          title={t('usage_stats.request_events_lazy_title')}
          description={t('usage_stats.request_events_lazy_desc')}
        />
      ) : (
        <div ref={frame}>
          <RequestFilters
            data={props}
            filters={filters}
            {...data}
            pathSupported={history.pathSupported}
            loaded={history.capabilitiesKnown}
            sourceHeaderSupported={history.sourceHeaderSupported}
            filtersSupported={filtersSupported}
            upstreamFiltersSupported={history.upstreamFiltersSupported}
            websocketFiltersSupported={history.websocketFiltersSupported}
            callerFilterSupported={history.callerFilterSupported}
            requestIdSupported={history.requestIdSupported}
            searchSupported={history.searchSupported}
          />
          {preferences.notice && (
            <div role="alert" className={styles.alert}>
              {t(preferences.notice)}
            </div>
          )}
          {history.error && (
            <div role="alert" className={styles.alert}>
              {history.missingSearchFilter ? t('detail_desk.search_not_applied') : history.error}
            </div>
          )}
          {rows.length ? (
            <div className={styles.layout} data-split={!!inspector && inline}>
              <div className={styles.left}>
                <RequestTable
                  columns={columns}
                  showContext={!selectionKey}
                  selected={inspector}
                  rows={rows}
                  onSelect={select}
                  onError={showError}
                />
                <HistoryFooter history={history} count={rows.length} disabled={disabled} />
              </div>
              {inspector && (
                <RequestInspector
                  row={inspector}
                  position={position}
                  count={rows.length}
                  inline={inline}
                  onClose={close}
                  onMove={move}
                  session={filters.session}
                  onSession={
                    filtersSupported
                      ? (id) => {
                          close();
                          filters.setSession(id || undefined);
                        }
                      : undefined
                  }
                  onDiagnostics={() => showError(inspector)}
                />
              )}
            </div>
          ) : (
            <EmptyHistory history={history} filters={filters} disabled={disabled} />
          )}
          {errorRow && <UsageErrorDetails detail={errorRow.diagnostics} onClose={close} />}
        </div>
      )}
    </Card>
  );
}

function HistoryFooter({
  history,
  count,
  disabled,
}: {
  history: ReturnType<typeof useDetailPage>;
  count: number;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const { offset, page } = history;
  return (
    <div className={styles.footer}>
      <span aria-live="polite">
        {t(page?.totalMatched == null ? 'detail_desk.page_range' : 'detail_desk.page_count', {
          from: offset + 1,
          to: offset + count,
          total: page?.totalMatched,
        })}
      </span>
      <details className={styles.notes}>
        <summary>{t('usage_workspace.field_notes')}</summary>
        <div>
          <p>{t('usage_stats.request_path_hint')}</p>
          <p>{t('usage_stats.response_timing_hint')}</p>
          <p>
            {t('throughput.tps')} ({t('throughput.unit')}) · {t('throughput.hint')}
          </p>
          <p>{t('detail_desk.evidence_hint')}</p>
          <p>{t('detail_desk.export_page')}</p>
        </div>
      </details>
      {(offset > 0 || page?.hasMore) && (
        <div className={styles.pages}>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || offset === 0}
            onClick={history.previous}
          >
            <IconChevronLeft size={14} />
            {t('detail_desk.previous')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled || !page?.hasMore}
            onClick={history.next}
          >
            {t('usage_stats.request_events_load_more')}
            <IconChevronRight size={14} />
          </Button>
        </div>
      )}
    </div>
  );
}
