import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconChevronDown, IconSearch, IconX } from '@/components/ui/icons';
import { upstreamFilters } from '@/types/usage';
import type { UsageExecutionFilter } from '@/types';
import { ALL_FILTER, FAILED_FILTER, SUCCESS_FILTER } from './requestDetailsQuery';
import { columnLabel } from './columns';
import { FilterSelect } from './FilterSelect';
import { useCallerOptions, useFilterOptions } from './useFilterOptions';
import type { RequestEventsDetailsCardProps, useEventRows } from './rows';
import type { useDetailFilters } from './useDetailFilters';
import styles from './Details.module.scss';

interface Props extends ReturnType<typeof useEventRows> {
  filters: ReturnType<typeof useDetailFilters>;
  data: RequestEventsDetailsCardProps;
  pathSupported: boolean;
  loaded: boolean;
  filtersSupported: boolean;
  websocketFiltersSupported: boolean;
  upstreamFiltersSupported: boolean;
  searchSupported: boolean;
  sourceHeaderSupported?: boolean;
  requestIdSupported: boolean;
  callerFilterSupported: boolean;
}

const quick = ['all', 'persistent', 'retried', 'issues'] as const;
const extra = ['updates', 'switched', 'changed', 'compatibility', 'echoed', 'unreported'] as const;
const websocket = ['websocket', 'ws_recovery'] as const;

function AppliedFilter({
  title,
  onRemove,
  compact = false,
}: {
  title: string;
  onRemove: () => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={compact ? styles.compactTag : styles.tag}
      onClick={onRemove}
      title={title}
      aria-label={t('detail_desk.remove_filter', { label: title })}
    >
      <span>{title}</span>
      <IconX size={13} />
    </button>
  );
}

function DetailSearch({ filters, searchSupported, requestIdSupported, loaded }: Props) {
  const { t } = useTranslation();
  const { search, exactRequestId } = filters;
  const title = t(exactRequestId ? 'detail_desk.exact_request' : 'detail_desk.search');
  const unavailable = loaded && !(exactRequestId ? requestIdSupported : searchSupported);
  return (
    <div className={`${styles.field} ${styles.search}`}>
      <span>{title}</span>
      <div className={styles.searchInput}>
        <IconSearch size={16} aria-hidden="true" />
        <Input
          aria-label={title}
          value={search}
          spellCheck={false}
          autoComplete="off"
          placeholder={
            unavailable
              ? t('detail_desk.search_upgrade')
              : t(exactRequestId ? 'detail_desk.exact_hint' : 'detail_desk.search_hint')
          }
          disabled={unavailable && !search}
          onChange={(ev) => filters.setSearch(ev.target.value)}
          onCompositionStart={() => filters.setComposing(true)}
          onCompositionEnd={(ev) => {
            filters.setComposing(false);
            filters.setSearch(ev.currentTarget.value);
          }}
          onKeyDown={(ev) => {
            if (ev.nativeEvent.isComposing) return;
            if (ev.key === 'Enter') filters.flush();
            if (ev.key === 'Escape' && search) {
              ev.preventDefault();
              ev.stopPropagation();
              filters.clearSearch();
            }
          }}
          rightElement={
            search ? (
              <button
                type="button"
                className={styles.resetTerm}
                aria-label={t('detail_desk.clear_search')}
                onClick={filters.clearSearch}
              >
                <IconX size={14} />
              </button>
            ) : null
          }
        />
      </div>
      {filters.invalidSearch && (
        <small role="alert">
          {t(exactRequestId ? 'detail_desk.invalid_exact' : 'detail_desk.invalid_search')}
        </small>
      )}
    </div>
  );
}

function ClientIpFilter({ filters, loaded }: Pick<Props, 'filters' | 'loaded'>) {
  const { t } = useTranslation();
  const label = t(columnLabel('client_ip'));
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <Input
        aria-label={label}
        disabled={!loaded && !filters.clientIp}
        aria-invalid={filters.invalidIp}
        placeholder={t('detail_desk.ip_hint')}
        autoComplete="off"
        spellCheck={false}
        value={filters.clientIp}
        onChange={(ev) => filters.setClientIp(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.nativeEvent.isComposing) return;
          if (ev.key === 'Enter') filters.flush();
          if (ev.key === 'Escape' && filters.clientIp) {
            ev.preventDefault();
            ev.stopPropagation();
            filters.clearClientIp();
          }
        }}
        rightElement={
          filters.clientIp ? (
            <button
              type="button"
              className={styles.resetTerm}
              aria-label={t('detail_desk.remove_filter', { label })}
              onClick={filters.clearClientIp}
            >
              <IconX size={14} />
            </button>
          ) : null
        }
      />
      {filters.invalidIp && <small role="alert">{t('detail_desk.invalid_ip')}</small>}
    </div>
  );
}

function callerSelection(label: string) {
  const split = label.lastIndexOf(' · ••••');
  if (split < 1) return label;
  return (
    <span className={styles.callerLabel}>
      <span>{label.slice(0, split)}</span>
      <span>{label.slice(split)}</span>
    </span>
  );
}

function CallerFilter({ filters, data, callerFilterSupported }: Props) {
  const { t } = useTranslation();
  const caller = useCallerOptions(data.range, filters.selectedCaller);
  const title = t('detail_desk.caller');
  if (!callerFilterSupported && !filters.selectedCaller) return null;
  return (
    <div className={`${styles.field} ${styles.narrowExtra}`}>
      <span>{title}</span>
      <FilterSelect
        label={title}
        value={filters.selectedCaller?.value ?? ALL_FILTER}
        options={caller.options}
        renderSelection={callerSelection}
        onChange={(id) =>
          filters.setSelectedCaller(
            id === ALL_FILTER ? undefined : caller.options.find((o) => o.value === id)
          )
        }
        query={caller.search}
        onQueryChange={caller.setSearch}
        onOpenChange={caller.setOpen}
        loading={caller.loading}
        placeholder={t('detail_desk.caller_search')}
        emptyLabel={t(caller.failed ? 'detail_desk.caller_error' : 'detail_desk.no_options')}
      />
    </div>
  );
}

type QuickFiltersProps = Pick<Props, 'filters' | 'filtersSupported'> & {
  expanded: boolean;
  toggle: () => void;
  panelId: string;
  setExact: (value: boolean) => void;
};

function QuickFilters({
  filters,
  filtersSupported,
  expanded,
  toggle,
  panelId,
  setExact,
}: QuickFiltersProps) {
  const { t } = useTranslation();
  const {
    execution,
    selectedAuth,
    selectedSource,
    selectedCaller,
    session,
    pathSearch,
    exactRequestId,
  } = filters;
  const sourceLabel = t('usage_stats.request_events_filter_source');
  const authLabel = t('usage_stats.request_events_filter_auth_index');
  const callerLabel = t('detail_desk.caller');
  const pathLabel = t('usage_stats.request_path_filter');
  const shortcuts: readonly UsageExecutionFilter[] = filtersSupported ? quick : [];
  const activeExtra = execution !== 'all' && !shortcuts.includes(execution);
  return (
    <div className={styles.quick}>
      {shortcuts.length > 0 && (
        <div className={styles.shortcuts} role="group" aria-label={t('detail_desk.quick')}>
          {shortcuts.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={execution === item}
              onClick={() => filters.setExecution(item)}
            >
              {t('detail_desk.filter_' + item)}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className={styles.moreFilter}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={toggle}
      >
        {t('detail_desk.more')}
        <IconChevronDown size={14} />
      </button>
      {activeExtra && (
        <AppliedFilter
          title={t('detail_desk.filter_' + execution)}
          onRemove={() => filters.setExecution('all')}
        />
      )}
      {exactRequestId && (
        <AppliedFilter title={t('detail_desk.exact_request')} onRemove={() => setExact(false)} />
      )}
      {!expanded && filters.clientIp.trim() && (
        <AppliedFilter
          title={
            filters.invalidIp
              ? t('detail_desk.invalid_ip')
              : t(columnLabel('client_ip')) + ' · ' + filters.clientIp.trim()
          }
          onRemove={filters.clearClientIp}
        />
      )}
      {!expanded && selectedSource && (
        <AppliedFilter
          title={sourceLabel + ' · ' + selectedSource.label}
          onRemove={() => filters.setSelectedSource(undefined)}
        />
      )}
      {!expanded && pathSearch.trim() && (
        <AppliedFilter
          compact
          title={pathLabel + ' · ' + pathSearch.trim()}
          onRemove={filters.clearPath}
        />
      )}
      {!expanded && selectedCaller && (
        <AppliedFilter
          compact
          title={callerLabel + ' · ' + selectedCaller.label}
          onRemove={() => filters.setSelectedCaller(undefined)}
        />
      )}
      {!expanded && selectedAuth && (
        <AppliedFilter
          compact
          title={authLabel + ' · ' + selectedAuth.label}
          onRemove={() => filters.setSelectedAuth(undefined)}
        />
      )}
      {session && (
        <button
          type="button"
          className={styles.session}
          aria-label={t('detail_desk.stop_session')}
          title={t('detail_desk.stop_session')}
          onClick={() => filters.setSession(undefined)}
        >
          <span>{t('detail_desk.this_session')}</span>
          <IconX size={14} />
        </button>
      )}
    </div>
  );
}

export function RequestFilters(props: Props) {
  const { t } = useTranslation();
  const {
    filters,
    pathSupported,
    loaded,
    filtersSupported,
    websocketFiltersSupported,
    callerFilterSupported,
    requestIdSupported,
    sourceHeaderSupported,
  } = props;
  const { execution, selectedCaller, pathSearch, exactRequestId } = filters;
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const {
    modelOptions,
    authIndexOptions,
    authLoading,
    sourceOptions,
    sourceValues,
    sourceFilter,
    sourceFacetsLoading,
  } = useFilterOptions(props, expanded);
  const authLabel = t('usage_stats.request_events_filter_auth_index');
  const sourceLabel = t('usage_stats.request_events_filter_source');
  const modelLabel = t('usage_stats.request_events_filter_model');
  const pathLabel = t('usage_stats.request_path_filter');
  const resultLabel = t('usage_stats.request_events_filter_result');
  const noOptions = t('detail_desk.no_options');
  const more: UsageExecutionFilter[] = [
    ...(filtersSupported ? extra : []),
    ...(websocketFiltersSupported ? websocket : []),
    ...(props.upstreamFiltersSupported ? upstreamFilters : []),
  ];
  const setExact = (next: boolean) => {
    filters.setExactRequestId(next, !next && loaded && !props.searchSupported);
  };
  const resultOptions = [
    { value: ALL_FILTER, label: t('usage_stats.filter_all') },
    { value: SUCCESS_FILTER, label: t('stats.success') },
    { value: FAILED_FILTER, label: t('stats.failure') },
  ];
  const choose = (value: UsageExecutionFilter) => {
    filters.setExecution(value);
    if (more.includes(value)) setExpanded(false);
  };
  return (
    <>
      <div
        className={styles.filters}
        data-expanded={expanded}
        data-caller={callerFilterSupported || !!selectedCaller}
      >
        <DetailSearch {...props} />
        <div className={styles.field}>
          <span>{modelLabel}</span>
          <Select
            value={filters.modelFilter}
            options={modelOptions}
            ariaLabel={modelLabel}
            onChange={filters.setModelFilter}
            fullWidth
          />
        </div>
        <div className={`${styles.field} ${styles.narrowExtra}`}>
          <span>{pathLabel}</span>
          <Input
            aria-label={pathLabel}
            placeholder={t('usage_stats.request_path_placeholder')}
            value={pathSearch}
            disabled={!pathSupported}
            onChange={(e) => filters.setPathSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) filters.flush();
            }}
          />
          {!pathSupported && pathSearch.trim() && (
            <button type="button" onClick={filters.clearPath}>
              {t('usage_stats.clear_filters')} · {pathLabel}
            </button>
          )}
          {loaded && !pathSupported && <small>{t('usage_stats.request_path_unsupported')}</small>}
        </div>
        <CallerFilter {...props} />
        <div className={`${styles.field} ${styles.narrowExtra}`}>
          <span>{authLabel}</span>
          <FilterSelect
            label={authLabel}
            value={filters.authIndexFilter}
            options={authIndexOptions}
            query={filters.authSearch}
            onQueryChange={filters.setAuthSearch}
            loading={authLoading}
            placeholder={t('usage_stats.request_events_credential_search')}
            emptyLabel={noOptions}
            onChange={(id) =>
              filters.setSelectedAuth(
                id === ALL_FILTER ? undefined : authIndexOptions.find((o) => o.value === id)
              )
            }
          />
        </div>
        <div className={styles.field}>
          <span>{resultLabel}</span>
          <Select
            value={filters.resultFilter}
            options={resultOptions}
            onChange={filters.setResultFilter}
            ariaLabel={resultLabel}
            fullWidth
          />
        </div>
      </div>
      <QuickFilters
        filters={filters}
        filtersSupported={filtersSupported}
        expanded={expanded}
        toggle={() => setExpanded(!expanded)}
        panelId={panelId}
        setExact={setExact}
      />
      {expanded && (
        <div id={panelId} className={styles.advanced}>
          <div className={styles.field}>
            <span>{sourceLabel}</span>
            <FilterSelect
              label={sourceLabel}
              disabled={sourceHeaderSupported === undefined}
              value={sourceFilter}
              options={sourceOptions}
              placeholder={t('usage_stats.request_events_source_search')}
              emptyLabel={noOptions}
              loading={sourceFacetsLoading}
              query={filters.sourceSearch}
              onQueryChange={filters.setSourceSearch}
              onChange={(key) => {
                if (sourceHeaderSupported === undefined) return;
                const raw = sourceValues.get(key);
                const item = sourceOptions.find((o) => o.value === key);
                filters.setSelectedSource(
                  raw && item ? { ...item, raw, viaHeader: sourceHeaderSupported } : undefined
                );
              }}
            />
          </div>
          <ClientIpFilter filters={filters} loaded={loaded} />
          {more.length > 0 && (
            <div className={styles.field}>
              <span>{t('detail_desk.behavior')}</span>
              <Select
                value={more.includes(execution) ? execution : ALL_FILTER}
                options={[
                  { value: ALL_FILTER, label: t('usage_stats.filter_all') },
                  ...more.map((value) => ({ value, label: t('detail_desk.filter_' + value) })),
                ]}
                onChange={(key) => choose(more.find((v) => v === key) ?? 'all')}
                ariaLabel={t('detail_desk.behavior')}
                fullWidth
              />
            </div>
          )}
          {(requestIdSupported || exactRequestId) && (
            <label className={styles.exact}>
              <input
                type="checkbox"
                checked={exactRequestId}
                onChange={(e) => setExact(e.target.checked)}
              />
              {t('detail_desk.only_request')}
            </label>
          )}
        </div>
      )}
    </>
  );
}
