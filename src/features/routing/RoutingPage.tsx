import { memo, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores';
import { IconChevronRight, IconRefreshCw, IconSettings } from '@/components/ui/icons';
import { ConfigDraftGuard } from '@/features/config/ConfigDraftGuard';
import { policyPath } from './labels';
import { LayerCredentials } from './LayerCredentials';
import { BindingDialog } from './BindingDialog';
import { MoveDialog } from './MoveDialog';
import { ReviewDialog } from './ReviewDialog';
import { StrategyDialog } from './StrategyDialog';
import { RoutingFilters } from './RoutingFilters';
import {
  defaultQuery,
  filterFor,
  type Query,
  type Preview,
  type PageFilter,
  type RoutingLayer,
} from '@/domain/routing/types';
import { useRoutingBoard } from './useRoutingBoard';
import type { useRoutingInteractions } from './useRoutingInteractions';
import styles from './RoutingPage.module.scss';
import { LayersHead, LayerSummary } from './LayerSummary';
import { RoutingOverview } from './RoutingOverview';
import { RoutingActions } from './RoutingActions';
import { focusLayer } from './layerFocus';

export function RoutingPage() {
  const generation = useAuthStore((s) => s.connectionGeneration);
  return <Board key={generation} generation={generation} />;
}

function BoardHeading({
  asOf,
  disabled,
  refresh,
}: {
  asOf?: string;
  disabled: boolean;
  refresh: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <header className={styles.heading}>
      <h1 tabIndex={-1}>{t('route_board.title')}</h1>
      <div className={styles.headingActions}>
        {asOf !== undefined && (
          <time dateTime={asOf} title={new Date(asOf).toLocaleString(i18n.language)}>
            {t('route_board.as_of', {
              time: new Date(asOf).toLocaleTimeString(i18n.language, { hour12: false }),
            })}
          </time>
        )}
        <button
          className={styles.iconButton}
          type="button"
          aria-label={t('route_board.refresh')}
          title={t('route_board.refresh')}
          disabled={disabled}
          onClick={refresh}
        >
          <IconRefreshCw size={16} />
        </button>
        <Link className={styles.settingsLink} to="/config?section=config-routing">
          <IconSettings size={16} />
          {t('route_board.settings')}
        </Link>
      </div>
    </header>
  );
}

function BoardNotices({
  problem,
  loading,
  cleared,
  connected,
  retry,
  changeConditions,
}: {
  problem?: string;
  loading: boolean;
  cleared: number;
  connected: boolean;
  retry?: () => void;
  changeConditions: (update: Partial<Query>) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {problem && (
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
          ) : !retry ? null : (
            <button type="button" className={styles.link} onClick={retry}>
              {t('route_board.retry')}
            </button>
          )}
        </div>
      )}
      {loading && (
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
    </>
  );
}

const CredentialRows = memo(LayerCredentials);

type LayersProps = {
  view: Preview;
  filters: PageFilter | null;
  setFilters: (filters: PageFilter | null) => void;
  waiting: boolean;
  outdated: boolean;
  drag: Pick<ReturnType<typeof useRoutingInteractions>, 'over' | 'allowDrop' | 'drop'>;
  children: (layer: RoutingLayer, filter: PageFilter) => ReactNode;
};

function BoardLayers({
  view,
  filters,
  setFilters,
  waiting,
  outdated,
  drag,
  children,
}: LayersProps) {
  const { t } = useTranslation();
  const { over, allowDrop, drop } = drag;
  const priority = filters?.priority;
  // Highlighting a drag target doesn't change the summaries or the page of rows.
  const summaries = useMemo(
    () =>
      view.priorities.map((layer) => {
        const opened = priority === layer.priority;
        return (
          <LayerSummary
            key={layer.priority}
            layer={layer}
            view={view}
            expanded={opened}
            stale={outdated}
            onToggle={() => {
              setFilters(opened ? null : filterFor(layer.priority));
            }}
          />
        );
      }),
    [view, priority, outdated, setFilters]
  );

  return (
    <>
      <div className={styles.board} data-stale={outdated} aria-busy={waiting}>
        <LayersHead />
        {!view.priorities.length && (
          <div className={styles.placeholder}>
            {t('route_board.empty_board')}{' '}
            <Link to="/auth-files">{t('route_board.credentials')}</Link>
          </div>
        )}
        {view.priorities.map((layer, index) => {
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
              {summaries[index]}
              {opened && (
                <div
                  id={'routing-layer-' + layer.priority}
                  role="region"
                  aria-busy={waiting}
                  aria-label={t('route_board.scope_name', { priority: layer.priority })}
                >
                  {children(layer, filters)}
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
    </>
  );
}

function Board({ generation }: { generation: number }) {
  const {
    api,
    dialogs,
    edits,
    interactions,
    view,
    page,
    expandedIndexes,
    raw,
    query,
    filters,
    setFilters,
    bindingLabel,
    chooseBinding,
    changeConditions,
    save,
    strategySaved,
    retry,
    redirect,
    status,
  } = useRoutingBoard(generation);
  const { root, open, close, dialog, bindRow } = dialogs;
  const { history, selected, cleared, clearSelection, stage, discard, undo, rowErrors, dropEdit } =
    edits;
  const { selectRows, move, startDrag, endDrag, over, dragging, allowDrop, drop } = interactions;
  const { connected, fields, waiting, saving, outdated, problem, disabled, explain } = status;
  const pendingEdits = history.current;
  const edited = pendingEdits.size;
  const hasHistory = !!(history.undo.length || history.redo.length);
  if (redirect) return <Navigate to="/config?section=config-routing" replace />;
  return (
    <div className={styles.root} ref={root}>
      {!!edited && <ConfigDraftGuard path="/routing" />}
      <BoardHeading asOf={view?.as_of} disabled={status.refreshDisabled} refresh={retry} />
      <RoutingFilters
        query={raw}
        bindingLabel={bindingLabel}
        view={view}
        onChange={changeConditions}
        onBind={connected ? () => open({ type: 'bindings', index: '' }) : undefined}
        onReset={() => changeConditions(defaultQuery)}
      />
      <BoardNotices
        problem={dialog?.type === 'review' ? undefined : problem}
        loading={!view && !problem}
        cleared={cleared}
        connected={connected}
        retry={status.retryDisabled ? undefined : retry}
        changeConditions={changeConditions}
      />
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
          <BoardLayers
            view={view}
            filters={filters}
            setFilters={setFilters}
            waiting={waiting}
            outdated={outdated}
            drag={interactions}
          >
            {(layer, filter) => (
              <CredentialRows
                view={view}
                page={page}
                expandedIndexes={expandedIndexes}
                filter={filter}
                layer={layer}
                disabled={disabled}
                waiting={waiting}
                draft={pendingEdits}
                selected={selected}
                onSelect={selectRows}
                onPage={setFilters}
                onEdit={move}
                onBind={bindRow}
                onDrag={startDrag}
                onDragEnd={endDrag}
              />
            )}
          </BoardLayers>
          {(selected.size > 0 || edited > 0 || hasHistory || dragging) && (
            <RoutingActions
              selected={selected.size}
              edited={edited}
              undoAvailable={history.undo.length > 0}
              redoAvailable={history.redo.length > 0}
              dragging={dragging}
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
              drop={dropEdit}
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
            <BindingDialog api={api} index={dialog.index} close={close} onChoose={chooseBinding} />
          )}
          {dialog?.type === 'strategy' && (
            <StrategyDialog
              api={api}
              view={view}
              close={close}
              disabled={disabled}
              onSaved={strategySaved}
            />
          )}
        </>
      )}
    </div>
  );
}
