import { memo, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { IconChevronRight } from '@/components/ui/icons';
import { formatDurationMs } from '@/utils/usage';
import { formatExecutionValue } from '@/utils/usage/execution';
import { formatMediaAmount, mediaCostLabel, mediaKindLabel } from '@/utils/usage/media';
import { formatTps } from '@/utils/usage/throughput';
import { columnLabel, type Column } from './columns';
import {
  completedStatus,
  formatDateTime,
  formatEffort,
  outcomeTone,
  protocolLabel,
  renewalLabel,
  retryCounts,
  shown,
  summary,
  tier,
  transportLabel,
  workMode,
  workStatus,
} from './presentation';
import type { RequestEventRow } from './rows';
import styles from './Details.module.scss';

const blank = '—';
const numeric = new Set<Column>([
  'latency',
  'tps',
  'ttft_ms',
  'first_packet_ms',
  'attempts',
  'retries',
  'credential_switches',
  'input_tokens',
  'output_tokens',
  'reasoning_tokens',
  'cached_tokens',
  'cache_creation_tokens',
  'total_tokens',
  'media_cost',
]);
const mono = new Set<Column>([
  'session_id',
  'parent_session_id',
  'request_id',
  'upstream_request_id',
  'client_request_id',
  'auth_index',
]);
const classFor = (key: Column) =>
  numeric.has(key) ? styles.num : mono.has(key) ? styles.mono : undefined;

interface Props {
  rows: RequestEventRow[];
  columns: readonly Column[];
  selected?: RequestEventRow;
  onSelect: (row: RequestEventRow, opener: HTMLTableRowElement) => void;
  showContext: boolean;
  onError: (row: RequestEventRow, trigger: HTMLButtonElement) => void;
}

// Preserve full values for accessibility and copying. Only clip the visible line.
function text(value: string | undefined) {
  return value ? (
    <span title={value} className={styles.clip}>
      {value}
    </span>
  ) : (
    blank
  );
}
function result(row: RequestEventRow, t: TFunction, onError: Props['onError'], withCode: boolean) {
  const d = row.diagnostics;
  const label = (
    <span className={styles.outcome} data-tone={outcomeTone(row)}>
      {completedStatus(row, t)}
      {withCode && d.status_code ? ' · ' + d.status_code : ''}
    </span>
  );
  return row.failed || d.image_aggregation ? (
    <button
      type="button"
      className={styles.errorTrigger}
      title={d.error_message || d.error_code}
      aria-label={t('usage_stats.error_details.view') + ' · ' + row.timestampLabel}
      onClick={(e) => {
        e.stopPropagation();
        onError(row, e.currentTarget);
      }}
    >
      {label}
    </button>
  ) : (
    label
  );
}
function cell(
  key: Column,
  r: RequestEventRow,
  t: TFunction,
  lang: string,
  onError: Props['onError'],
  columns: readonly Column[],
  showContext: boolean
): ReactNode {
  const e = r.evidence;
  switch (key) {
    case 'timestamp':
      return (
        <time title={r.timestampLabel} dateTime={r.timestamp}>
          {r.timeLabel}
          {r.dateLabel && <small>{r.dateLabel}</small>}
        </time>
      );
    case 'request_path':
      return (
        <>
          {r.requestPath ? text(r.requestPath) : t('usage_stats.request_path_unknown')}
          {r.requestMethod && <small>{r.requestMethod}</small>}
        </>
      );
    case 'model':
      return (
        <>
          <b>{text(r.model)}</b>
          {showContext &&
            r.execution.response_model &&
            r.execution.response_model !== r.model &&
            !columns.includes('response_model') && (
              <small>{text(r.execution.response_model)}</small>
            )}
        </>
      );
    case 'source':
      return (
        <>
          {text(r.source)}
          {r.sourceType && <small>{text(r.sourceType)}</small>}
        </>
      );
    case 'auth_index':
      return text(r.authIndex);
    case 'stream':
      return r.stream === undefined
        ? '--'
        : t(r.stream ? 'usage_stats.response_streaming' : 'usage_stats.response_non_streaming');
    case 'generate':
      return r.generate === undefined
        ? '--'
        : t(
            r.generate ? 'usage_stats.generation_requested' : 'usage_stats.generation_not_requested'
          );
    case 'client_transport':
    case 'upstream_transport':
    case 'ws_transfer':
    case 'ws_connection':
    case 'ws_recovery':
      return text(transportLabel(r, key, t));
    case 'reasoning': {
      const value = summary(r, t);
      if (value.title === blank && !value.note) return blank;
      return (
        <>
          <b>{value.title}</b>
          {value.note && <small>{value.note}</small>}
        </>
      );
    }
    case 'tier_summary':
      return text(tier(r));
    case 'result':
      return (
        <>
          {result(r, t, onError, showContext && !columns.includes('status_code'))}
          {showContext && e?.attempts && e.attempts > 1 ? (
            <small>{t('detail_desk.trace_retries', { n: e.attempts - 1 })}</small>
          ) : null}
        </>
      );
    case 'persistent_protocol':
      return protocolLabel(r, t) || blank;
    case 'client_work_mode':
      return workMode(r, 'client', t) || blank;
    case 'outbound_work_mode':
      return workMode(r, 'outbound', t) || blank;
    case 'response_work_mode':
      return workMode(r, 'response', t) || blank;
    case 'renewal_status':
      return renewalLabel(r, t) || blank;
    case 'confirmation':
      return workStatus(r, t) || blank;
    case 'deadline_at':
      return e?.deadline_at ? formatDateTime(e.deadline_at, lang) : blank;
    case 'effort_source':
      return e?.effort_source ? t('detail_desk.origin_' + e.effort_source) : blank;
    case 'transform':
      return e?.transform ? t('detail_desk.transform_' + e.transform) : blank;
    case 'client_effort':
    case 'client_update':
    case 'outbound_effort':
    case 'outbound_update':
      return formatEffort(e?.[key], t);
    case 'response_effort':
      return e?.response_effort === 'persistent'
        ? 'persistent'
        : formatEffort(e?.response_effort, t);
    case 'previous_effort':
      return formatEffort(r.previousEffort, t);
    case 'attempt_chain':
      if (!r.attempts) return blank;
      return text(
        r.attempts
          .map((step, i) => {
            const name = r.attemptNames?.[i] || t('detail_desk.unknown');
            return (step.number > (r.attempts?.[i - 1]?.number ?? 0) + 1 ? '… → ' : '') + name;
          })
          .join(' → ')
      );
    case 'attempts':
    case 'retries':
      return retryCounts(r)?.[key] ?? blank;
    case 'credential_switches':
      return retryCounts(r)?.switches ?? blank;
    case 'status':
      return e?.status ? t('detail_desk.status_' + e.status) : blank;
    case 'incomplete_reason':
      return e?.incomplete_reason ? t('detail_desk.reason_' + e.incomplete_reason) : blank;
    case 'status_code':
      return r.diagnostics.status_code ?? blank;
    case 'failure_stage': {
      const stage = r.diagnostics.failure_stage;
      return stage
        ? text(t('usage_stats.failure_stages.' + stage, { defaultValue: stage }))
        : blank;
    }
    case 'error_code':
    case 'request_id':
    case 'upstream_request_id':
      return text(r.diagnostics[key]);
    case 'latency':
      return (
        <>
          {formatDurationMs(r.latencyMs)}
          {r.ttftMs !== null && (
            <small>
              {t('detail_desk.first')} {formatDurationMs(r.ttftMs)}
            </small>
          )}
        </>
      );
    case 'tps':
      if (r.record.tps === undefined) return blank;
      return <span title={t('throughput.unit')}>{formatTps(r.record.tps, lang)}</span>;
    case 'ttft_ms':
      return formatDurationMs(r.ttftMs);
    case 'first_packet_ms':
      return formatDurationMs(r.firstPacketMs);
    case 'input_tokens':
      return shown(r.inputTokens);
    case 'output_tokens':
      return shown(r.outputTokens);
    case 'reasoning_tokens':
      return shown(r.reasoningTokens);
    case 'cached_tokens':
      return shown(r.cachedTokens);
    case 'cache_creation_tokens':
      return shown(r.cacheCreationTokens);
    case 'media_usage': {
      const usage = r.record.media_usage;
      return usage ? (
        <>
          {text(mediaKindLabel(usage.kind, t))}
          <small>{t('usage_stats.media_billing.source_' + usage.status)}</small>
        </>
      ) : (
        blank
      );
    }
    case 'media_cost': {
      const cost = r.record.media_cost;
      return cost ? (
        <>
          {formatMediaAmount(cost, lang)}
          <small>{mediaCostLabel(cost, t)}</small>
        </>
      ) : (
        blank
      );
    }
    case 'total_tokens':
      return (
        <>
          {shown(r.totalTokens)}
          {r.inputTokens > 0 && r.cachedTokens > 0 && r.cachedTokens <= r.inputTokens && (
            <small>
              {t('detail_desk.cached')} {Math.round((r.cachedTokens / r.inputTokens) * 100)}%
            </small>
          )}
        </>
      );
    default:
      return text(formatExecutionValue(key, r.execution[key], t));
  }
}

type RowProps = Omit<Props, 'rows' | 'selected'> & { row: RequestEventRow; active: boolean };
function sameList(a?: readonly string[], b?: readonly string[]) {
  return a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));
}

// Records are immutable within a page. Only labels and locale-dependent
// timestamps can change without replacing a record.
function sameDataRow(prev: RowProps, next: RowProps) {
  if (
    prev.active !== next.active ||
    prev.showContext !== next.showContext ||
    prev.onSelect !== next.onSelect ||
    prev.onError !== next.onError ||
    !sameList(prev.columns, next.columns)
  )
    return false;
  const a = prev.row,
    b = next.row;
  return (
    a === b ||
    (a.record === b.record &&
      a.timestampLabel === b.timestampLabel &&
      a.timeLabel === b.timeLabel &&
      a.dateLabel === b.dateLabel &&
      a.source === b.source &&
      a.sourceType === b.sourceType &&
      sameList(a.attemptNames, b.attemptNames))
  );
}

const DataRow = memo(function DataRow({
  row,
  columns,
  active,
  onSelect,
  onError,
  showContext,
}: RowProps) {
  const { t, i18n } = useTranslation();
  const el = useRef<HTMLTableRowElement>(null);
  const inspect = () => {
    if (el.current) onSelect(row, el.current);
  };
  const hasDetails =
    !!row.evidence ||
    !!row.persistent ||
    !!row.diagnostics.request_id ||
    !!row.record.media_usage ||
    !!row.record.media_cost ||
    Object.keys(row.execution).length > 0 ||
    Object.keys(row.media).length > 0;
  const name = hasDetails
    ? t('usage_stats.execution_details')
    : t('detail_desk.row_details', { model: row.model });
  return (
    <tr
      ref={el}
      data-active={active}
      onClick={(ev) => {
        const selection = window.getSelection();
        if (selection?.type === 'Range' && ev.currentTarget.contains(selection.anchorNode)) return;
        if (!(ev.target as HTMLElement).closest('a,button')) inspect();
      }}
    >
      {columns.map((key) => (
        <td key={key} data-field={key} className={classFor(key)}>
          {cell(key, row, t, i18n.language, onError, columns, showContext)}
        </td>
      ))}
      <td className={styles.action}>
        <button
          type="button"
          aria-expanded={active}
          aria-label={name}
          title={name}
          onClick={inspect}
        >
          <IconChevronRight size={16} />
        </button>
      </td>
    </tr>
  );
}, sameDataRow);

export const RequestTable = memo(function RequestTable({
  rows,
  columns,
  selected,
  showContext,
  onSelect,
  onError,
}: Props) {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  const firstRow = rows[0]?.id;
  const activeRow = selected?.id;
  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [firstRow]);
  useLayoutEffect(() => {
    const scroll = viewport.current;
    if (!activeRow || !scroll) return;
    const active = scroll.querySelector<HTMLTableRowElement>('tr[data-active="true"]');
    if (!active) return;
    const box = active.getBoundingClientRect(),
      list = scroll.getBoundingClientRect();
    const top = list.top + (scroll.querySelector('thead')?.getBoundingClientRect().height ?? 0);
    if (box.top < top) scroll.scrollTop += box.top - top;
    else if (box.bottom > list.bottom) scroll.scrollTop += box.bottom - list.bottom;
  }, [activeRow]);
  return (
    <div
      ref={viewport}
      className={styles.viewport}
      tabIndex={0}
      role="region"
      aria-label={t('usage_stats.request_events_title')}
    >
      <table className={styles.table} aria-label={t('usage_stats.request_events_title')}>
        <thead>
          <tr>
            {columns.map((key) => (
              <th
                key={key}
                scope="col"
                data-field={key}
                className={classFor(key)}
                title={key === 'tps' ? t('throughput.hint') : undefined}
              >
                {t(columnLabel(key))}
              </th>
            ))}
            <th scope="col" className={styles.action} aria-label={t('detail_desk.inspect')} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <DataRow
              key={row.id}
              row={row}
              showContext={showContext}
              columns={columns}
              active={selected === row}
              onSelect={onSelect}
              onError={onError}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
});
