import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useInRouterContext } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { EmptyState } from '@/components/ui/EmptyState';
import { CredentialPicker } from '@/features/credentialNames';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import {
  logsApi,
  type LogPruneKind,
  type LogStatus,
  type RequestLogItem,
  type RequestLogQuery,
} from '@/services/api/logs';
import { formatUnixTimestamp } from '@/utils/format';
import { logBytes, useLogResource } from './logData';
import { logCredentialIndex, useLogCredentialLink, useLogCredentials } from './logCredentials';
import { LogStorage } from './LogStorage';
import { useLogMessages } from './logMessages';
import { OriginalLogDialog, RequestLogDetailDialog, type OriginalLog } from './RequestLogDetail';
import styles from './RequestLogs.module.scss';

interface Props {
  active: boolean;
  requestId: string;
  status: LogStatus | null;
  revision: number;
  refreshStatus: () => void;
  onPrune: (kind: LogPruneKind) => void;
  onCapture: (requestId?: string) => void;
  onRevoked?: () => void;
}

const emptyFilters = {
  request_id: '',
  q: '',
  path: '',
  status: '',
  model: '',
  auth_index: '',
  from: '',
  to: '',
};
type Filters = typeof emptyFilters;
type Kind = RequestLogQuery['kind'];
type PagePosition = { cursor: string; start: number };
const pageSize = 50;
// Only complete local IDs (legacy short IDs or UUIDs) can be carried into a URL.
const localRequestId = /^[a-f\d]{8}(?:-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})?$/i;

function requestQuery(filters: Filters, kind: Kind): RequestLogQuery {
  const params: RequestLogQuery = { kind, limit: pageSize };
  for (const key of ['request_id', 'q', 'path', 'model', 'auth_index'] as const) {
    const value = filters[key].trim();
    if (value) params[key] = value;
  }
  if (filters.status) params.status = Number(filters.status);
  if (filters.from) params.from = new Date(filters.from).toISOString();
  if (filters.to) params.to = new Date(filters.to).toISOString();
  return params;
}

type FileProps = Props & { status: LogStatus };

function RoutedRequestFiles(props: FileProps) {
  const authIndex = useLogCredentialLink('files');
  return <RequestFiles key={authIndex} {...props} authIndex={authIndex} />;
}

function RequestFiles(props: FileProps & { authIndex?: string }) {
  const {
    status,
    m,
    reload,
    t,
    onCapture,
    validatedId,
    query,
    setCursors,
    setQuery,
    loading,
    onPrune,
    invalidRange,
    invalidStatus,
    apply,
    filters,
    field,
    setFilters,
    authIndex,
    active,
    data,
    error,
    noBody,
    list,
    setSelected,
    credentials,
    indexes,
    start,
    cursor,
    cursors,
    next,
    selected,
    onRevoked,
  } = useRequestFileSearch(props);
  return (
    <>
      <LogStorage status={status} />
      {status.directory_missing && !status.indexing ? (
        <EmptyState
          title={m('noFiles')}
          action={
            <div className={styles.actions}>
              <Button size="sm" variant="secondary" onClick={reload}>
                {t('common.refresh')}
              </Button>
              <Button size="sm" onClick={() => onCapture(validatedId)}>
                {m('capture')}
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <div className={styles.row}>
            <h2>{m('recent')}</h2>
            <div className={styles.segments} role="group" aria-label={m('kind')}>
              {(['all', 'request', 'error'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={query.kind === kind}
                  onClick={() => {
                    setCursors([]);
                    setQuery({ ...query, kind });
                  }}
                >
                  {m(kind)}
                </button>
              ))}
            </div>
            <div className={styles.actions}>
              <Button size="sm" variant="secondary" onClick={reload} loading={loading}>
                {t('common.refresh')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!status.available}
                onClick={() => onPrune(query.kind === 'error' ? 'error' : 'request')}
              >
                {m('prune')}
              </Button>
            </div>
          </div>
          <form
            className={styles.filters}
            onSubmit={(event) => {
              event.preventDefault();
              if (!invalidRange && !invalidStatus) apply(filters, query.kind);
            }}
          >
            <div className={styles.row}>
              {field('request_id', t('logs.request_id_label'))}
              {field('q', m('keyword'))}
              <Button size="sm" type="submit" disabled={invalidRange || invalidStatus}>
                {m('find')}
              </Button>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                onClick={() => {
                  setFilters(emptyFilters);
                  apply(emptyFilters, 'all');
                }}
              >
                {t('logs.clear_filters')}
              </Button>
            </div>
            <details open={!!authIndex}>
              <summary>
                {t('console_overview.filters')}{' '}
                {['model', 'path', 'status', 'auth_index', 'from', 'to'].filter(
                  (key) => filters[key as keyof Filters]
                ).length || ''}
              </summary>
              <div className={styles.fields}>
                {field('path', t('logs.live_filter_path'))}
                {field('status', t('logs.live_filter_status'))}
                {field('model', t('logs.trace_model'))}
                <CredentialPicker
                  label={t('logs.live_filter_auth')}
                  placeholder={t('logs.credential_search')}
                  value={filters.auth_index}
                  disabled={!active || !status.available}
                  onChange={(auth_index) => setFilters((current) => ({ ...current, auth_index }))}
                />
                {field('from', m('from'), 'datetime-local')}
                {field('to', m('to'), 'datetime-local')}
              </div>
            </details>
            {invalidRange && (
              <div role="alert" className="error-box">
                {m('dateError')}
              </div>
            )}
          </form>
          {(status.indexing || data?.indexing) && (
            <div role="status" className={styles.muted}>
              {m('indexing')}
            </div>
          )}
          {(data?.partial || data?.items.some((entry) => !entry.indexed)) && (
            <div role="status" className={styles.muted}>
              {m('partial')}
            </div>
          )}
          {status.available &&
            (loading ? (
              <span role="status" className="hint">
                {t('common.loading')}
              </span>
            ) : error ? (
              <div role="alert" className="error-box">
                {m(error === 'missing' ? 'failed' : error)}{' '}
                <Button size="sm" variant="secondary" onClick={reload}>
                  {m('retry')}
                </Button>
              </div>
            ) : (
              data && (
                <>
                  {!data.items.length ? (
                    <EmptyState
                      title={m('noFiles')}
                      description={noBody ? m('noBody') : undefined}
                      action={
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onCapture(validatedId)}
                        >
                          {m('capture')}
                        </Button>
                      }
                    />
                  ) : (
                    <ul ref={list} className={styles.files} aria-label={m('recent')}>
                      {data.items.map((item, position) => (
                        <li key={item.id}>
                          <button type="button" onClick={() => setSelected(item)}>
                            <time dateTime={item.timestamp}>
                              {formatUnixTimestamp(item.timestamp)}
                            </time>
                            <span
                              className={
                                item.kind === 'error' || (item.status ?? 0) >= 400
                                  ? styles.failure
                                  : undefined
                              }
                            >
                              {m(item.kind)} {item.status}
                            </span>
                            <span>
                              <strong>{item.request_id || '—'}</strong>
                              <small>
                                {[
                                  item.path,
                                  item.model,
                                  credentials.get(indexes[position] ?? ''),
                                  !item.indexed && m('unindexed'),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            </span>
                            <span>{logBytes(item.bytes)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <FilePagination
                    start={start}
                    count={data.items.length}
                    total={data.total}
                    previous={cursor ? () => setCursors(cursors.slice(0, -1)) : undefined}
                    next={
                      next && !cursors.some((page) => page.cursor === next)
                        ? () =>
                            setCursors([
                              ...cursors,
                              { cursor: next, start: start + data.items.length },
                            ])
                        : undefined
                    }
                  />
                </>
              )
            ))}
        </>
      )}
      {active && selected && status.available && (
        <RequestLogDetailDialog
          key={selected.id}
          item={selected}
          credentials={credentials}
          onClose={() => setSelected(undefined)}
          onRevoked={onRevoked}
        />
      )}
    </>
  );
}

function useRequestFileSearch({
  active,
  requestId,
  authIndex = '',
  status,
  revision,
  refreshStatus,
  onPrune,
  onCapture,
  onRevoked,
}: FileProps & { authIndex?: string }) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const [filters, setFilters] = useState({
    ...emptyFilters,
    request_id: requestId,
    auth_index: authIndex,
  });
  const [query, setQuery] = useState(() => requestQuery(filters, 'all'));
  const [pagination, setPagination] = useState({ revision, cursors: [] as PagePosition[] });
  const cursors = pagination.revision === revision ? pagination.cursors : [];
  const setCursors = (values: PagePosition[]) => setPagination({ revision, cursors: values });
  const { cursor, start = 0 } = cursors[cursors.length - 1] ?? {};
  const [selected, setSelected] = useState<RequestLogItem>();
  const list = useRef<HTMLUListElement>(null);
  const read = useCallback(
    async (signal: AbortSignal) => {
      const page = await logsApi.requests(cursor ? { ...query, cursor } : query, signal);
      if (!Array.isArray(page?.items) && !(page?.total === 0 && page.items == null)) {
        throw new Error('Invalid file list');
      }
      return { ...page, items: (page.items ?? []).slice(0, pageSize) };
    },
    [cursor, query]
  );
  const { data, loading, error, refresh } = useLogResource(
    active && status.available,
    read,
    revision
  );
  const indexes = useMemo(
    () =>
      active && status.available && data
        ? data.items.map((item) => logCredentialIndex(item.auth_index))
        : [],
    [active, status.available, data]
  );
  const credentials = useLogCredentials(indexes);
  const reload = () => {
    setSelected(undefined);
    refreshStatus();
    if (cursors.length) setCursors([]);
    else refresh();
  };
  useHeaderRefresh(reload, active);
  if (selected && (!active || !status.available)) setSelected(undefined);
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
  }, [cursor, query]);

  const invalidRange = Boolean(
    (filters.from && !Number.isFinite(Date.parse(filters.from))) ||
    (filters.to && !Number.isFinite(Date.parse(filters.to))) ||
    (filters.from && filters.to && filters.from > filters.to)
  );
  const invalidStatus = Boolean(filters.status && !/^[1-5]\d{2}$/.test(filters.status));
  const apply = (values: Filters, kind: Kind) => {
    setQuery(requestQuery(values, kind));
    setCursors([]);
    setSelected(undefined);
  };
  const field = (name: keyof Filters, label: string, type = 'text') => (
    <Input
      type={type}
      label={label}
      value={filters[name]}
      autoComplete="off"
      spellCheck={false}
      maxLength={name === 'status' ? 3 : 256}
      inputMode={name === 'status' ? 'numeric' : undefined}
      error={name === 'status' && invalidStatus ? t('console_overview.invalid_status') : undefined}
      onChange={(event) => setFilters({ ...filters, [name]: event.target.value })}
    />
  );
  const next = data?.next_cursor;
  const validatedId =
    query.request_id && localRequestId.test(query.request_id) ? query.request_id : undefined;
  const noBody =
    validatedId &&
    query.kind === 'all' &&
    Object.keys(query).every((key) => ['kind', 'limit', 'request_id'].includes(key)) &&
    !cursor &&
    !next &&
    data?.total === 0 &&
    !data.partial &&
    data.indexing === false &&
    status.indexing === false;

  return {
    status,
    m,
    reload,
    t,
    onCapture,
    validatedId,
    query,
    setCursors,
    setQuery,
    loading,
    onPrune,
    invalidRange,
    invalidStatus,
    apply,
    filters,
    field,
    setFilters,
    authIndex,
    active,
    data,
    error,
    noBody,
    list,
    setSelected,
    credentials,
    indexes,
    start,
    cursor,
    cursors,
    next,
    selected,
    onRevoked,
  };
}

function FilePagination({
  start,
  count,
  total,
  previous,
  next,
}: {
  start: number;
  count: number;
  total: number;
  previous?: () => void;
  next?: () => void;
}) {
  const m = useLogMessages();
  return (
    <div className={styles.row}>
      <span>
        {count ? start + 1 + '–' + (start + count) : '0'} / {total}
      </span>
      <div className={styles.actions}>
        <Button size="sm" variant="secondary" disabled={!previous} onClick={previous}>
          {m('previous')}
        </Button>
        <Button size="sm" variant="secondary" disabled={!next} onClick={next}>
          {m('next')}
        </Button>
      </div>
    </div>
  );
}

function LegacyFiles({ active, requestId, refreshStatus, onRevoked }: Props) {
  const m = useLogMessages();
  const { t } = useTranslation();
  const [id, setId] = useState(requestId);
  const [offset, setOffset] = useState(0);
  const [original, setOriginal] = useState<OriginalLog>();
  const { data, error, loading, refresh } = useLogResource(active, logsApi.fetchErrorLogs);
  const reload = () => {
    setOffset(0);
    refreshStatus();
    refresh();
  };
  useHeaderRefresh(reload, active);
  if (original && !active) setOriginal(undefined);
  const search = id.trim().toLowerCase();
  const files = Array.isArray(data?.files) ? data.files : [];
  const matching = search
    ? files.filter((item) => item.name.toLowerCase().includes(search))
    : files;
  const start = offset < matching.length ? offset : 0;
  const visible = matching.slice(start, start + pageSize);
  const valid = /^[\w-]{1,128}$/.test(id.trim());
  return (
    <>
      <span className={styles.muted}>{m('legacy')}</span>
      <form
        className={styles.row}
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) setOriginal({ requestId: id.trim() });
        }}
      >
        <Input
          label={t('logs.request_id_label')}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('console_overview.search_errors')}
          value={id}
          onChange={(event) => {
            setOffset(0);
            setId(event.target.value);
          }}
        />
        <Button type="submit" size="sm" disabled={!valid}>
          {m('original')}
        </Button>
        <Button size="sm" variant="secondary" type="button" onClick={reload} loading={loading}>
          {t('common.refresh')}
        </Button>
      </form>
      <h2>{m('error')}</h2>
      {error ? (
        <div role="alert" className="error-box">
          {error === 'missing' ? t('logs.error_logs_load_error') : m(error)}
        </div>
      ) : (
        !loading &&
        (!matching.length ? (
          <EmptyState title={t('logs.error_logs_empty')} />
        ) : (
          <>
            <ul className={styles.files} aria-label={m('error')}>
              {visible.map((item) => (
                <li key={item.name}>
                  <button type="button" onClick={() => setOriginal({ filename: item.name })}>
                    <span>{item.modified ? formatUnixTimestamp(item.modified) : ''}</span>
                    <span>{logBytes(item.size ?? NaN)}</span>
                    <strong>{item.name}</strong>
                    <span>{m('original')}</span>
                  </button>
                </li>
              ))}
            </ul>
            {matching.length > pageSize && (
              <FilePagination
                start={start}
                count={visible.length}
                total={matching.length}
                previous={start > 0 ? () => setOffset(start - pageSize) : undefined}
                next={
                  start + pageSize < matching.length ? () => setOffset(start + pageSize) : undefined
                }
              />
            )}
          </>
        ))
      )}
      {active && original && (
        <OriginalLogDialog
          target={original}
          onClose={() => setOriginal(undefined)}
          onRevoked={onRevoked}
        />
      )}
    </>
  );
}

export function RequestLogs(props: Props) {
  const routed = useInRouterContext();
  return (
    <div className={styles.panel}>
      {!props.status ? (
        <LegacyFiles {...props} />
      ) : routed ? (
        <RoutedRequestFiles {...props} status={props.status} />
      ) : (
        <RequestFiles {...props} status={props.status} />
      )}
    </div>
  );
}
