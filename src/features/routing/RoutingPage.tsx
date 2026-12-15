import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useReducer,
  useState,
  type DragEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiClient } from '@/services/api/client';
import { IconChevronRight, IconRefreshCw, IconSettings } from '@/components/ui/icons';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { createBoardApi } from './api';
import { applyEdit, draftHistory, emptyHistory } from './draft';
import { policyPath } from './labels';
import { LayerCredentials } from './LayerCredentials';
import { BindingDialog } from './BindingDialog';
import { bindingNumber } from './bindings';
import { MoveDialog } from './MoveDialog';
import { ReviewDialog } from './ReviewDialog';
import { StrategyDialog } from './StrategyDialog';
import { RoutingFilters } from './RoutingFilters';
import {
  defaultQuery,
  filterFor,
  maxBatch,
  type Credential,
  type Edit,
  type PendingEdit,
} from './types';
import { useBoardQuery } from './useBoardQuery';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores/useStartupStatusStore';
import { useRoutingSnapshot } from './useRoutingSnapshot';
import styles from './RoutingPage.module.scss';
import { LayersHead, LayerSummary } from './LayerSummary';
import { RoutingOverview } from './RoutingOverview';
import { RoutingActions } from './RoutingActions';
import { focusLayer } from './layerFocus';

export function RoutingPage() {
  const generation = useAuthStore((s) => s.connectionGeneration);
  return <Board key={generation} generation={generation} />;
}

type Dialog =
  | { type: 'move'; rows: Credential[] }
  | { type: 'bindings'; index: string }
  | { type: 'strategy' | 'review' };
const dragType = 'application/x-cpa-credential';
function Board({ generation }: { generation: number }) {
  const { t, i18n } = useTranslation();
  const config = useConfigStore((s) => s.config);
  const configFailure = useConfigStore((s) => s.error);
  const fields = config?.raw?.['config-fields-supported'] === true;
  const available = config?.raw?.['routing-board-supported'] === true;
  const blocked = startupMutationsBlocked(useStartupStatusStore((s) => s.snapshot));
  const { raw, query, filters, request, change, setFilters, typing, invalid, search } =
    useBoardQuery();
  const [api] = useState(() => createBoardApi(apiClient.captureConnection()));
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const mismatch = useInlineServerMismatch();
  const connected = useAuthStore((s) => s.connectionStatus === 'connected') && !mismatch;
  const sameBoard = () =>
    alive.current && generation === useAuthStore.getState().connectionGeneration;
  const current = () =>
    sameBoard() &&
    !useAuthStore.getState().serverIdMismatch &&
    useAuthStore.getState().connectionStatus === 'connected';
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Keep the display name out of the query sent to diagnostics and comparison.
  const [bindingName, setBindingName] = useState('');
  const bindingLabel = raw.binding
    ? [bindingName, bindingNumber(t, raw.binding)].filter(Boolean).join(' · ')
    : '';
  const [selected, setSelected] = useState<ReadonlyMap<string, Credential>>(new Map());
  const [history, dispatch] = useReducer(draftHistory, emptyHistory);
  const [dragging, drag] = useState<Credential[]>([]);
  const [actionSnapshot, setActionSnapshot] = useState<object>();
  const [over, setOver] = useState<number>();
  const [writing, setWriting] = useState(false);
  const saving = writing && connected;
  const [failed, setFailed] = useState<string>();
  const [rowErrors, setRowErrors] = useState<ReadonlyMap<PendingEdit, string>>(new Map());
  const [cleared, setCleared] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = (next: Dialog) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog(next);
  };
  useLayoutEffect(() => {
    if (dialog || !opener.current) return;
    const previous = opener.current;
    opener.current = null;
    if (previous.isConnected && previous !== document.body && !previous.matches(':disabled')) {
      previous.focus({ preventScroll: true });
      return;
    }
    const fallback =
      (previous.hasAttribute('data-history') &&
        root.current?.querySelector<HTMLElement>('[data-history]:not(:disabled)')) ||
      root.current?.querySelector<HTMLElement>(
        'button[id^="route-priority-"][aria-expanded="true"]'
      );
    (fallback ?? root.current?.querySelector('h1'))?.focus({ preventScroll: true });
  });
  const pendingEdits = history.current;
  const edited = pendingEdits.size;
  const [priorSearch, markSearch] = useState(search);
  if (search !== priorSearch) {
    markSearch(search);
    setSelected(new Map());
    setFailed(undefined);
    setDialog(null);
  }
  if (!connected && dialog && dialog.type !== 'review') setDialog(null);
  // While reviewing, only compare the remaining edits. Load the paged board
  // once the review closes, or when a write requires an explicit recovery.
  const reviewing = dialog?.type === 'review' && !failed;
  const { view, pending, refresh, error, stale, page, identity, expandedIndexes } =
    useRoutingSnapshot(
      api,
      query,
      pendingEdits,
      request,
      typing || invalid || !available || blocked || !connected || reviewing
    );
  // A move dialog and a live drag must retire stale revisions just like a
  // cross-page selection, even when a refresh resolves mid-interaction.
  if (actionSnapshot !== identity && (dialog?.type === 'move' || dragging.length)) {
    setDialog(null);
    drag([]);
    setOver(undefined);
    if (!selected.size) setFailed('expired');
  }
  const move = (rows: Credential[]) => {
    setActionSnapshot(identity);
    open({ type: 'move', rows });
  };
  const [selectedSnapshot, setSelectedSnapshot] = useState<object>();
  if (selected.size && selectedSnapshot !== identity) {
    setCleared(selected.size);
    setSelected(new Map());
  }
  const waiting = pending || (typing && !invalid);
  const notify = useNotificationStore((s) => s.showNotification);
  const outdated = stale || raw !== query || invalid || !connected || blocked;
  const problem =
    !connected && (view || mismatch)
      ? writing || failed === 'uncertain_save'
        ? 'uncertain_save'
        : 'instance'
      : invalid
        ? 'query'
        : blocked
          ? 'starting'
          : !config && configFailure
            ? 'network'
            : config && !available
              ? 'upgrade'
              : (error ?? failed);
  const disabled = saving || !available || !connected || !!error || invalid || blocked || waiting;
  const hasHistory = !!(history.undo.length || history.redo.length);
  const clearSelection = useCallback(() => {
    setSelected(new Map());
    setCleared(0);
  }, []);
  const changeConditions = (update: Partial<typeof raw>, defer = false) => {
    change(update, defer);
    clearSelection();
  };
  const close = () => setDialog(null);
  const discard = () => {
    dispatch({ type: 'reset' });
    setRowErrors(new Map());
    setFailed(undefined);
    clearSelection();
    close();
  };
  const undo = useCallback(
    (type: 'undo' | 'redo') => {
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement.hasAttribute('data-history')
      )
        opener.current = document.activeElement;
      const target = type === 'undo' ? history.undo[history.undo.length - 1] : history.redo[0];
      dispatch({ type });
      if (target)
        setRowErrors(
          (prior) =>
            new Map([...prior].filter(([entry]) => target.get(entry.change.auth_index) === entry))
        );
      clearSelection();
      setFailed(undefined);
    },
    [clearSelection, history.undo, history.redo]
  );
  useEffect(() => {
    if ((!hasHistory && !selected.size) || dialog || saving) return;
    const keys = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          'input:not([type=checkbox]),textarea,select,[contenteditable],[role=dialog]'
        )
      )
        return;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector('[role=dialog], [role=listbox]')
      )
        return;
      if (event.key === 'Escape' && selected.size) {
        event.preventDefault();
        clearSelection();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z') {
        if (!(event.shiftKey ? history.redo.length : history.undo.length)) return;
        event.preventDefault();
        undo(event.shiftKey ? 'redo' : 'undo');
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [
    hasHistory,
    history.undo.length,
    history.redo.length,
    selected.size,
    clearSelection,
    dialog,
    saving,
    undo,
  ]);
  const select = (rows: Credential[], checked: boolean) => {
    const next = new Map(selected);
    for (const row of rows)
      if (checked) next.set(row.auth_index, row);
      else next.delete(row.auth_index);
    if (next.size > maxBatch) {
      notify(t('route_board.maximum', { count: maxBatch }), 'warning');
      return;
    }
    setCleared(0);
    setSelectedSnapshot(identity);
    setSelected(next);
  };
  const stage = (rows: Credential[], values: Edit) => {
    const next = applyEdit(pendingEdits, rows, values);
    if (next.size > maxBatch) {
      notify(t('route_board.maximum', { count: maxBatch }), 'warning');
      return;
    }
    dispatch({ type: 'edit', rows, values });
    setRowErrors(
      (prior) =>
        new Map([...prior].filter(([entry]) => next.get(entry.change.auth_index) === entry))
    );
    setFailed(undefined);
    clearSelection();
    close();
    if (values.priority !== undefined) setFilters(filterFor(values.priority));
  };
  const startDrag = (event: DragEvent, rows: Credential[]) => {
    setActionSnapshot(identity);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(dragType, 'move');
    drag(rows);
  };
  const endDrag = () => {
    drag([]);
    setOver(undefined);
  };
  const allowDrop = (event: DragEvent, target: number) => {
    if (!dragging.length || disabled || !event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (over !== target) setOver(target);
  };
  const drop = (event: DragEvent, target: number) => {
    if (!dragging.length || disabled || !event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    endDrag();
    if (dragging.some((row) => row.priority !== target)) stage(dragging, { priority: target });
  };
  const reloadConfig = () => {
    if (!current()) return;
    const store = useConfigStore.getState();
    store.clearCache('routing/strategy');
    void store.fetchConfig(undefined, true).catch(() => {
      if (current()) notify(t('route_board.reload_config'), 'warning');
    });
  };
  const save = async (tag: string) => {
    if (disabled || !edited || !current() || !tag) return;
    setWriting(true);
    setFailed(undefined);
    const {
      saved,
      error: writeError,
      failures,
      restartRequired,
    } = await api.save(pendingEdits, tag, current);
    if (!sameBoard()) return;
    setWriting(false);
    // A paused instance is still mounted. Release the dialog but never merge
    // late results (including partial successes) into this or a new login.
    if (!current() || writeError === 'instance') {
      setFailed('uncertain_save');
      return;
    }
    const errors = new Map<PendingEdit, string>();
    for (const [id, reason] of Object.entries(failures)) {
      const entry = pendingEdits.get(id);
      if (entry) errors.set(entry, reason);
    }
    setRowErrors(errors);
    if (saved.length) {
      dispatch({ type: 'saved', keys: saved });
      clearSelection();
      if (saved.some((id) => pendingEdits.get(id)?.before.kind === 'api')) reloadConfig();
      notify(
        t(restartRequired ? 'route_board.restart' : 'route_board.saved', { count: saved.length }),
        restartRequired ? 'info' : 'success'
      );
    }
    setFailed(writeError);
    if (!writeError || saved.length) close();
    refresh();
  };

  useHeaderRefresh(refresh, connected && !saving && !reviewing);
  const explain = !!raw.key_id || !!raw.model.trim() || raw.websocket || !!raw.binding;
  if (config && !available && !edited)
    return <Navigate to="/config?section=config-routing" replace />;
  return (
    <div className={styles.root} ref={root}>
      {!!edited && <ConfigDraftGuard path="/routing" />}
      <header className={styles.heading}>
        <h1 tabIndex={-1}>{t('route_board.title')}</h1>
        <div className={styles.headingActions}>
          {view && (
            <time dateTime={view.as_of} title={new Date(view.as_of).toLocaleString(i18n.language)}>
              {t('route_board.as_of', {
                time: new Date(view.as_of).toLocaleTimeString(i18n.language, { hour12: false }),
              })}
            </time>
          )}
          <button
            className={styles.iconButton}
            type="button"
            aria-label={t('route_board.refresh')}
            title={t('route_board.refresh')}
            disabled={waiting || saving || !connected || invalid || blocked}
            onClick={() => {
              setFailed(undefined);
              refresh();
            }}
          >
            <IconRefreshCw size={16} />
          </button>
          <Link className={styles.settingsLink} to="/config?section=config-routing">
            <IconSettings size={16} />
            {t('route_board.settings')}
          </Link>
        </div>
      </header>
      <RoutingFilters
        query={raw}
        bindingLabel={bindingLabel}
        view={view}
        onChange={changeConditions}
        onBind={connected ? () => open({ type: 'bindings', index: '' }) : undefined}
        onReset={() => changeConditions(defaultQuery)}
      />
      {problem && dialog?.type !== 'review' && (
        <div role="alert" className={styles.alert}>
          <span>
            {t(
              problem === 'uncertain_save'
                ? 'route_board.uncertain_save'
                : 'route_board.errors.' + problem
            )}
          </span>
          {!connected ? null : problem === 'binding' || problem === 'key' ? (
            <button
              type="button"
              className={styles.link}
              onClick={() =>
                changeConditions(problem === 'binding' ? { binding: '' } : { key_id: '' })
              }
            >
              {t('route_board.clear_scope')}
            </button>
          ) : invalid || blocked || waiting ? null : (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                setFailed(undefined);
                refresh();
              }}
            >
              {t('route_board.retry')}
            </button>
          )}
        </div>
      )}
      {!view && !problem && (
        <div className={styles.skeleton} role="status" aria-label={t('route_board.loading')}>
          {t('route_board.loading')}
          <span />
          <span />
          <span />
        </div>
      )}
      {cleared > 0 && (
        <div role="status" className={styles.notice}>
          {t('route_board.selection_reset', { count: cleared })}
        </div>
      )}
      {view && (
        <>
          <RoutingOverview
            view={view}
            explain={explain}
            edited={edited}
            waiting={waiting}
            stale={outdated}
            fields={fields}
            disabled={disabled}
            strategy={() => open({ type: 'strategy' })}
            candidates={(priority) => {
              setFilters(filterFor(priority, 'candidate'));
              focusLayer(priority);
            }}
          />
          <div className={styles.board} data-stale={outdated} aria-busy={waiting}>
            <LayersHead />
            {!view.priorities.length && (
              <div className={styles.placeholder}>
                {t('route_board.empty_board')}{' '}
                <Link to="/auth-files">{t('route_board.credentials')}</Link>
              </div>
            )}
            {view.priorities.map((layer) => {
              const opened = filters?.priority === layer.priority;
              const isTarget = over === layer.priority;
              return (
                <section
                  key={layer.priority}
                  className={styles.layer}
                  data-open={opened}
                  data-target={isTarget}
                  onDragOver={(event) => allowDrop(event, layer.priority)}
                  onDrop={(event) => drop(event, layer.priority)}
                >
                  <LayerSummary
                    layer={layer}
                    view={view}
                    expanded={opened}
                    stale={outdated}
                    onToggle={() => {
                      setFilters(opened ? null : filterFor(layer.priority));
                    }}
                  />
                  {opened && (
                    <div
                      id={'routing-layer-' + layer.priority}
                      role="region"
                      aria-busy={waiting}
                      aria-label={t('route_board.scope_name', { priority: layer.priority })}
                    >
                      <LayerCredentials
                        view={view}
                        page={typing || invalid ? undefined : page}
                        expandedIndexes={expandedIndexes}
                        filter={filters}
                        layer={layer}
                        disabled={disabled}
                        waiting={waiting}
                        draft={pendingEdits}
                        selected={selected}
                        onSelect={select}
                        onPage={setFilters}
                        onEdit={move}
                        onBind={
                          connected
                            ? (row) => open({ type: 'bindings', index: row.auth_index })
                            : undefined
                        }
                        onDrag={startDrag}
                        onDragEnd={endDrag}
                      />
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          <div className={styles.footLinks}>
            <Link to={policyPath()}>
              {t('route_board.overrides')}
              <IconChevronRight size={14} />
            </Link>
            <Link to="/config?section=config-routing-concurrency">
              {t('route_board.limit_settings')}
              <IconChevronRight size={14} />
            </Link>
            <Link to={policyPath(undefined, 'tier')}>
              {t('route_board.tier_settings')}
              <IconChevronRight size={14} />
            </Link>
          </div>
          {(selected.size > 0 || edited > 0 || hasHistory || !!dragging.length) && (
            <RoutingActions
              selected={selected.size}
              edited={edited}
              undoAvailable={history.undo.length > 0}
              redoAvailable={history.redo.length > 0}
              dragging={!!dragging.length}
              priorities={view.priorities}
              over={over}
              allowDrop={allowDrop}
              drop={drop}
              clearSelection={clearSelection}
              adjust={() => move(Array.from(selected.values()))}
              review={() => open({ type: 'review' })}
              disabled={disabled}
              saving={saving}
              waiting={waiting}
              undo={undo}
              discard={discard}
            />
          )}
          {dialog?.type === 'move' && (
            <MoveDialog
              view={view}
              rows={dialog.rows}
              expandedIndexes={expandedIndexes}
              close={close}
              disabled={disabled}
              apply={(values) => {
                if (!disabled) stage(dialog.rows, values);
              }}
            />
          )}
          {dialog?.type === 'review' && (
            <ReviewDialog
              view={view}
              draft={pendingEdits}
              api={api}
              close={close}
              query={query}
              bindingLabel={bindingLabel}
              drop={(key) => {
                dispatch({ type: 'drop', keys: [key] });
                setRowErrors(
                  (prior) =>
                    new Map([...prior].filter(([entry]) => entry.change.auth_index !== key))
                );
                clearSelection();
                setFailed(undefined);
                if (edited === 1) close();
              }}
              save={save}
              saving={saving}
              waiting={waiting}
              canCommit={!disabled}
              failures={rowErrors}
              expandedIndexes={expandedIndexes}
              error={problem}
            />
          )}
          {dialog?.type === 'bindings' && (
            <BindingDialog
              api={api}
              index={dialog.index}
              close={close}
              onChoose={(b, name) => {
                setBindingName(name);
                changeConditions({
                  provider: b.provider === 'mixed' ? '' : b.provider,
                  model: b.model || raw.model,
                  binding: b.session_id,
                });
                close();
              }}
            />
          )}
          {dialog?.type === 'strategy' && (
            <StrategyDialog
              api={api}
              view={view}
              close={close}
              disabled={disabled}
              onSaved={(restart) => {
                if (!current()) return;
                close();
                clearSelection();
                refresh();
                reloadConfig();
                notify(
                  t(restart ? 'route_board.restart' : 'route_board.strategy_saved'),
                  restart ? 'info' : 'success'
                );
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
