import type { TFunction } from 'i18next';
import { Fragment, useEffect, useRef, useId, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { Select } from '@/components/ui/Select';
import { IconEdit, IconSearch } from '@/components/ui/icons';
import {
  credentialName,
  credentialSuffix,
  credentialTitle,
  relativeTime,
  rowState,
  tierText,
} from './labels';
import type {
  Credential,
  CredentialPage,
  Draft,
  PageFilter,
  Preview,
  RoutingLayer,
  Scope,
} from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';
import { Pager } from '@/components/ui/Pager';
import { fitsQuery } from '@/domain/routing/contract';
import { CredentialDetails, CapacityNote } from './LayerDetails';

export function Limits({ used, limit }: { used: number; limit: number }) {
  return (
    <span className={styles.limit}>
      {used.toLocaleString()}
      <span> / {limit ? limit.toLocaleString() : '∞'}</span>
    </span>
  );
}

type Props = {
  view: Preview;
  layer: RoutingLayer;
  page?: CredentialPage;
  filter: PageFilter;
  draft: Draft;
  expandedIndexes?: ReadonlyMap<string, string>;
  selected: ReadonlyMap<string, Credential>;
  disabled: boolean;
  waiting: boolean;
  onPage: (next: PageFilter) => void;
  onSelect: (rows: Credential[], checked: boolean) => void;
  onEdit: (rows: Credential[]) => void;
  onBind?: (row: Credential) => void;
  onDrag: (event: DragEvent, rows: Credential[]) => void;
  onDragEnd: () => void;
};
export function LayerCredentials({
  view,
  layer,
  page,
  filter,
  draft,
  expandedIndexes,
  selected,
  disabled,
  waiting,
  onPage,
  onSelect,
  onEdit,
  onBind,
  onDrag,
  onDragEnd,
}: Props) {
  const { t, i18n } = useTranslation();
  const [details, setDetails] = useState<Credential>();
  const id = useId();
  const controls = useRef<HTMLDivElement>(null);
  const goToPage = (next: number) => {
    if (filter.page === next) return;
    setDetails(undefined);
    const bar = controls.current;
    bar?.focus({ preventScroll: true });
    bar?.scrollIntoView?.({ block: 'nearest' });
    onPage({ ...filter, page: next });
  };
  const { reasons, availableScopes } = layerScopes(t, layer, filter.state);
  const rows = page?.items ?? [];
  const asOf = Date.parse(view.as_of);
  const editable = rows.filter((c) => !!c.revision);
  const selectedHere = editable.filter((c) => selected.has(c.auth_index)).length;
  const all = selectedHere > 0 && selectedHere === editable.length;
  const setScope = (state: string) => onPage({ ...filter, state: state as Scope, page: 1 });
  useEffect(() => {
    if (page && page.page > 1 && page.total <= (page.page - 1) * page.page_size)
      onPage({ ...filter, page: Math.max(1, Math.ceil(page.total / page.page_size)) });
  }, [filter, onPage, page]);
  return (
    <div className={styles.drill}>
      <CapacityNote view={view} layer={layer} />
      {layer.total > 0 && (
        <>
          <div
            className={styles.rowFilters}
            ref={controls}
            tabIndex={-1}
            role="group"
            aria-label={t('route_board.scope_name', { priority: layer.priority })}
          >
            <label className={styles.search}>
              <IconSearch size={16} />
              <input
                type="search"
                maxLength={128}
                value={filter.search}
                aria-invalid={!fitsQuery(filter.search.trim(), 256) || undefined}
                placeholder={t('route_board.search')}
                aria-label={t('route_board.search')}
                onChange={(e) => onPage({ ...filter, page: 1, search: e.target.value })}
              />
            </label>
            <div className={styles.stateSelect}>
              <Select
                ariaLabel={t('route_board.status')}
                fullWidth
                options={availableScopes}
                value={filter.state}
                onChange={setScope}
              />
            </div>
            {reasons.length > 0 && (
              <div className={styles.reasonFilters}>
                {reasons.slice(0, 3).map(([reason, n]) => (
                  <button
                    key={reason}
                    type="button"
                    aria-pressed={filter.state === reason}
                    onClick={() => setScope(filter.state === reason ? '' : reason)}
                  >
                    {t('route_board.reason.' + reason)} <strong>{n}</strong>
                  </button>
                ))}
              </div>
            )}
            {page && (
              <Pager className={styles.pager} page={page.page} size={page.page_size} total={page.total} onPage={goToPage} />
            )}
          </div>
          {!view.snapshot && (
            <div className={styles.muted} role="note">
              {t('route_board.page_only')}
            </div>
          )}
          <div aria-busy={waiting} className={styles.ledger}>
            <div className={styles.rowHead}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  aria-label={t('route_board.select_page')}
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = selectedHere > 0 && !all;
                  }}
                  disabled={disabled || !editable.length}
                  onChange={(e) => onSelect(editable, e.target.checked)}
                />
              </label>
              {['credential', 'weight', 'tier', 'active', 'rpm', 'status', 'edit'].map((k) => (
                <span key={k}>{t('route_board.' + k)}</span>
              ))}
            </div>
            {!page && (
              <div className={styles.placeholder} role="status">
                {t(waiting ? 'route_board.loading' : 'route_board.refresh_page')}
              </div>
            )}
            {page && rows.length === 0 && (
              <div className={styles.placeholder}>
                {t('route_board.no_results')}{' '}
                <button
                  className={styles.link}
                  type="button"
                  onClick={() => onPage({ ...filter, page: 1, state: '', search: '' })}
                >
                  {t('route_board.reset')}
                </button>
              </div>
            )}
            {rows.map((row, offset) => {
              const key = row.auth_index;
              const displayId = id + '-' + offset;
              const name = credentialName(row, expandedIndexes);
              const titleText = credentialTitle(row);
              const suffix = credentialSuffix(row, expandedIndexes);
              const active = details === row;
              const checked = selected.has(key);
              const edited = draft.has(key);
              const canEdit = !!row.revision && !disabled;
              const title = t('route_board.adjust_name', { name });
              return (
                <Fragment key={displayId}>
                  <div
                    className={styles.credentialRow}
                    data-picked={checked || active}
                    data-edited={edited}
                  >
                    <SelectionCheckbox
                      checked={checked}
                      onChange={(v) => onSelect([row], v)}
                      ariaLabel={t('route_board.select', { name })}
                      disabled={!canEdit}
                    />
                    <div className={styles.identity}>
                      {canEdit && (
                        <span
                          aria-hidden
                          className={styles.grip}
                          title={t('route_board.drag')}
                          draggable
                          onDragStart={(e) =>
                            onDrag(e, checked ? Array.from(selected.values()) : [row])
                          }
                          onDragEnd={onDragEnd}
                        >
                          <svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor">
                            {[3, 9, 15].map((y) => (
                              <g key={y}>
                                <circle cx="3" cy={y} r="1.25" />
                                <circle cx="9" cy={y} r="1.25" />
                              </g>
                            ))}
                          </svg>
                        </span>
                      )}
                      <button
                        className={styles.name}
                        type="button"
                        aria-controls={active ? displayId : undefined}
                        aria-expanded={active}
                        onClick={() => setDetails(active ? undefined : row)}
                      >
                        <span title={titleText}>{titleText}</span>
                        <small>
                          {[
                            suffix,
                            row.provider === titleText ? '' : row.provider,
                            row.kind === 'api' ? 'API' : '',
                            row.websocket ? 'WS' : '',
                            row.fill_position ? '#' + row.fill_position : '',
                            row.sessions ? t('route_board.bindings', { count: row.sessions }) : '',
                            edited ? t('route_board.changed') : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </button>
                    </div>
                    <CredentialMetrics
                      row={row}
                      view={view}
                      now={asOf}
                      language={i18n.language}
                      t={t}
                    />
                    <button
                      type="button"
                      title={canEdit ? title : t('route_board.read_only')}
                      aria-label={title}
                      disabled={!canEdit}
                      className={styles.iconButton}
                      onClick={() => onEdit([row])}
                    >
                      <IconEdit size={15} />
                    </button>
                  </div>
                  {active && (
                    <div id={displayId}>
                      <CredentialDetails row={row} view={view} onBind={onBind} />
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
          {page && page.total > page.page_size && (
            <div className={styles.pageBottom}>
              <Pager page={page.page} size={page.page_size} total={page.total} onPage={goToPage} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CredentialMetrics({
  row,
  view,
  now,
  language,
  t,
}: {
  row: Credential;
  view: Preview;
  now: number;
  language: string;
  t: TFunction;
}) {
  const tier = tierText(t, row.service_tier, row.tier_source, view.client_tier);
  const shortTime = relativeTime(t, row.retry_at_ms, now);
  return (
    <>
      <span className={styles.weight} data-head={t('route_board.weight')}>
        {row.weight}
      </span>
      <span className={styles.pair}>
        {tier.value}
        {tier.source && row.tier_source !== 'priority' && <small>{tier.source}</small>}
      </span>
      <span className={styles.metric} data-head={t('route_board.active')}>
        <Limits used={row.active} limit={row.concurrency_limit} />
      </span>
      <span className={styles.metric} data-head="RPM">
        {row.rpm_60s.toLocaleString(language)}
        {row.request_limit > 0 && (
          <small>
            {t('route_board.remaining', {
              count: Math.max(0, row.request_limit - row.window_used),
            })}
          </small>
        )}
      </span>
      <span
        className={styles.outcome}
        data-state={row.candidate ? 'first' : row.reason ? 'blocked' : 'idle'}
      >
        {rowState(t, row, view)}
        {shortTime && <small>{shortTime}</small>}
      </span>
    </>
  );
}

function layerScopes(t: TFunction, layer: RoutingLayer, state: Scope) {
  const reasons = Object.entries(layer.reasons).sort((a, b) => b[1] - a[1]);
  const availableScopes: { label: string; value: string }[] = [
    { value: '', label: t('route_board.all') + '  ' + layer.total },
    { value: 'available', label: t('route_board.available') + '  ' + layer.available },
    { value: 'candidate', label: t('route_board.candidate') + '  ' + layer.candidates },
    { value: 'blocked', label: t('route_board.blocked') + '  ' + (layer.total - layer.available) },
    ...reasons.map(([reason, count]) => ({
      value: reason,
      label: t('route_board.reason.' + reason) + '  ' + count,
    })),
  ];
  if (!availableScopes.some((o) => o.value === state))
    availableScopes.push({
      value: state,
      label: t('route_board.reason.' + state) + '  0',
    });
  return { reasons, availableScopes };
}
