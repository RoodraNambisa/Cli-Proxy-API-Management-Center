import { useCallback, useEffect, useRef, useReducer, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiClient } from '@/services/api/client';
import { IconChevronRight, IconRefreshCw, IconSettings } from '@/components/ui/icons';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { createBoardApi } from './api';
import { applyEdit, draftHistory, emptyHistory } from './draft';
import { policyPath } from './labels';
import { LayerCredentials } from './LayerCredentials';
import { BindingDialog } from './BindingDialog';
import { MoveDialog } from './MoveDialog';
import { ReviewDialog } from './ReviewDialog';
import { StrategyDialog } from './StrategyDialog';
import { RoutingFilters } from './RoutingFilters';
import { defaultQuery, filterFor, maxBatch, type Credential, type Edit } from './types';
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
  const current = () =>
    alive.current &&
    generation === useAuthStore.getState().connectionGeneration &&
    !useAuthStore.getState().serverIdMismatch;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [selected, setSelected] = useState<ReadonlyMap<string, Credential>>(new Map());
  const [history, dispatch] = useReducer(draftHistory, emptyHistory);
  const [dragging, drag] = useState<Credential[]>([]);
  const [over, setOver] = useState<number>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const pendingEdits = history.current;
  const edited = pendingEdits.size;
  const [priorSearch, markSearch] = useState(search);
  if (search !== priorSearch) {
    markSearch(search);
    setSelected(new Map());
    setFailed(undefined);
    setDialog(null);
  }
  const { view, pending, refresh, error, stale, page } = useRoutingSnapshot(
    api,
    query,
    pendingEdits,
    request,
    typing || invalid || !available || blocked
  );
  const [selectedSnapshot, setSelectedSnapshot] = useState('');
  const selectionStamp = view?.snapshot || view?.as_of || '';
  if (selected.size && selectedSnapshot !== selectionStamp) setSelected(new Map());
  const waiting = pending || (typing && !invalid);
  const notify = useNotificationStore((s) => s.showNotification);
  const connected = useAuthStore((s) => s.connectionStatus === 'connected' && !s.serverIdMismatch);
  const problem = invalid
    ? 'query'
    : blocked
      ? 'starting'
      : !config && configFailure
        ? 'network'
        : config && !available
          ? 'upgrade'
          : !connected && view
            ? 'instance'
            : (error ?? failed);
  const disabled = saving || !available || !connected || !!error || invalid || blocked || waiting;
  const hasHistory = !!(history.undo.length || history.redo.length);
  const clearSelection = useCallback(() => setSelected(new Map()), []);
  const changeConditions = (update: Partial<typeof raw>, defer = false) => {
    change(update, defer);
    clearSelection();
  };
  const close = () => setDialog(null);
  const discard = () => {
    dispatch({ type: 'reset' });
    setFailed(undefined);
    clearSelection();
    close();
  };
  const undo = useCallback(
    (type: 'undo' | 'redo') => {
      dispatch({ type });
      clearSelection();
      setFailed(undefined);
    },
    [clearSelection]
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
    setSelectedSnapshot(selectionStamp);
    setSelected(next);
  };
  const stage = (rows: Credential[], values: Edit) => {
    const next = applyEdit(pendingEdits, rows, values);
    if (next.size > maxBatch) {
      notify(t('route_board.maximum', { count: maxBatch }), 'warning');
      return;
    }
    dispatch({ type: 'edit', rows, values });
    setFailed(undefined);
    clearSelection();
    close();
    if (values.priority !== undefined) setFilters(filterFor(values.priority));
  };
  const startDrag = (event: DragEvent, rows: Credential[]) => {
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
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const save = async (tag?: string) => {
    if (disabled || !edited) return;
    setSaving(true);
    setFailed(undefined);
    const {
      saved,
      error: writeError,
      failures,
      restartRequired,
    } = await api.save(pendingEdits, tag, current);
    if (!current()) return;
    setRowErrors(failures);
    setSaving(false);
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

  useHeaderRefresh(refresh, !saving);
  const explain = !!raw.key_id || !!raw.model.trim() || raw.websocket || !!raw.binding;
  if (config && !available && !edited)
    return <Navigate to="/config?section=config-routing" replace />;
  return (
    <div className={styles.root}>
      {!!edited && <ConfigDraftGuard path="/routing" />}
      <header className={styles.heading}>
        <h1>{t('route_board.title')}</h1>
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
            disabled={waiting || saving}
            onClick={() => {
              setFailed(undefined);
              clearSelection();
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
        view={view}
        onChange={changeConditions}
        onBind={() => setDialog({ type: 'bindings', index: '' })}
        onReset={() => changeConditions(defaultQuery)}
      />
      {problem && (
        <div role="alert" className={styles.alert}>
          <span>{t('route_board.errors.' + problem)}</span>
          {problem === 'binding' || problem === 'key' ? (
            <button
              type="button"
              className={styles.link}
              onClick={() =>
                changeConditions(problem === 'binding' ? { binding: '' } : { key_id: '' })
              }
            >
              {t('route_board.clear_scope')}
            </button>
          ) : (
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
          <span />
          <span />
          <span />
        </div>
      )}
      {view && (
        <>
          <RoutingOverview
            view={view}
            explain={explain}
            edited={edited}
            waiting={waiting}
            stale={stale}
            fields={fields}
            disabled={disabled}
            strategy={() => setDialog({ type: 'strategy' })}
            candidates={(priority) => {
              setFilters(filterFor(priority, 'candidate'));
              focusLayer(priority);
            }}
          />
          <div className={styles.board} data-stale={stale}>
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
                        page={page}
                        filter={filters}
                        layer={layer}
                        disabled={disabled}
                        waiting={waiting}
                        draft={pendingEdits}
                        selected={selected}
                        onSelect={select}
                        onPage={setFilters}
                        onEdit={(rows) => setDialog({ type: 'move', rows })}
                        onBind={(row) => setDialog({ type: 'bindings', index: row.auth_index })}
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
              adjust={() => setDialog({ type: 'move', rows: Array.from(selected.values()) })}
              review={() => setDialog({ type: 'review' })}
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
              drop={(key) => {
                dispatch({ type: 'drop', keys: [key] });
                clearSelection();
                setFailed(undefined);
                if (edited === 1) close();
              }}
              save={save}
              saving={saving}
              waiting={waiting}
              canCommit={!disabled}
              failures={rowErrors}
              error={!connected ? 'instance' : problem}
            />
          )}
          {dialog?.type === 'bindings' && (
            <BindingDialog
              api={api}
              index={dialog.index}
              close={close}
              onChoose={(b) => {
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
