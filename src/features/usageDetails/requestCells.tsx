import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { formatDurationMs } from '@/utils/usage';
import { formatExecutionValue, type UsageExecution } from '@/utils/usage/execution';
import { formatMediaAmount, mediaCostLabel, mediaKindLabel } from '@/utils/usage/media';
import { formatTps } from '@/utils/usage/throughput';
import { CopyableValue } from './CopyableValue';
import { columnLabel, type Column, type transportColumns } from './columns';
import {
  completedStatus,
  formatDateTime,
  formatEffort,
  incompleteReason,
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

export interface CellContext {
  t: TFunction;
  lang: string;
  columns: readonly Column[];
  showContext: boolean;
  onError: (row: RequestEventRow, trigger: HTMLButtonElement) => void;
}

type Cell = (row: RequestEventRow, ctx: CellContext) => ReactNode;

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
function result(
  row: RequestEventRow,
  t: TFunction,
  onError: CellContext['onError'],
  withCode: boolean
) {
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

const executionCell =
  (key: keyof UsageExecution): Cell =>
  (row, { t }) =>
    text(formatExecutionValue(key, row.execution[key], t));
const transportCell =
  (key: (typeof transportColumns)[number]): Cell =>
  (row, { t }) =>
    text(transportLabel(row, key, t));
const effortCell =
  (key: 'client_effort' | 'client_update' | 'outbound_effort' | 'outbound_update'): Cell =>
  (row, { t }) =>
    formatEffort(row.evidence?.[key], t);

// Resolve the renderer once per column, outside the row loop. The complete
// map makes adding a persisted column without a renderer a type error.
const cells: Record<Column, Cell> = {
  timestamp: (r) => (
    <time title={r.timestampLabel} dateTime={r.timestamp}>
      {r.timeLabel}
      {r.dateLabel && <small>{r.dateLabel}</small>}
    </time>
  ),
  client_ip: (r, { t }) =>
    r.record.client_ip ? (
      <CopyableValue singleLine name={t(columnLabel('client_ip'))} value={r.record.client_ip} />
    ) : (
      blank
    ),
  request_path: (r, { t }) => (
    <>
      {r.requestPath ? text(r.requestPath) : t('usage_stats.request_path_unknown')}
      {r.requestMethod && <small>{r.requestMethod}</small>}
    </>
  ),
  model: (r, { showContext, columns }) => (
    <>
      <b>{text(r.model)}</b>
      {showContext &&
        r.execution.response_model &&
        r.execution.response_model !== r.model &&
        !columns.includes('response_model') && <small>{text(r.execution.response_model)}</small>}
    </>
  ),
  response_model: executionCell('response_model'),
  source: (r) => (
    <>
      {text(r.source)}
      {r.sourceType && <small>{text(r.sourceType)}</small>}
    </>
  ),
  auth_index: (r) => text(r.authIndex),
  stream: (r, { t }) =>
    r.stream === undefined
      ? '--'
      : t(r.stream ? 'usage_stats.response_streaming' : 'usage_stats.response_non_streaming'),
  generate: (r, { t }) =>
    r.generate === undefined
      ? '--'
      : t(r.generate ? 'usage_stats.generation_requested' : 'usage_stats.generation_not_requested'),

  client_transport: transportCell('client_transport'),
  upstream_transport: transportCell('upstream_transport'),
  ws_transfer: transportCell('ws_transfer'),
  ws_connection: transportCell('ws_connection'),
  ws_recovery: (row, { t }) => {
    const recovery = transportLabel(row, 'ws_recovery', t);
    const receipt = transportLabel(row, 'ws_interrupt', t);
    const cause = transportLabel(row, 'ws_recovery_reason', t);
    const title = recovery || receipt || cause;
    const note = (recovery && receipt) || (row.evidence?.ws_recovery !== 'resumed' && cause);
    if (!note || note === title) return text(title);
    return (
      <>
        {title}
        <small>{note}</small>
      </>
    );
  },

  reasoning: (r, { t }) => {
    const value = summary(r, t);
    if (value.title === blank && !value.note) return blank;
    return (
      <>
        <b>{value.title}</b>
        {value.note && <small>{value.note}</small>}
      </>
    );
  },
  tier_summary: (r) => text(tier(r)),
  request_service_tier: executionCell('request_service_tier'),
  effective_service_tier: executionCell('effective_service_tier'),
  service_tier_source: executionCell('service_tier_source'),
  response_service_tier: executionCell('response_service_tier'),
  reasoning_effort: executionCell('reasoning_effort'),
  work_mode: executionCell('work_mode'),
  session_id: executionCell('session_id'),
  parent_session_id: executionCell('parent_session_id'),
  client_request_id: executionCell('client_request_id'),

  persistent_protocol: (r, { t }) => protocolLabel(r, t) || blank,
  client_work_mode: (r, { t }) => workMode(r, 'client', t) || blank,
  outbound_work_mode: (r, { t }) => workMode(r, 'outbound', t) || blank,
  response_work_mode: (r, { t }) => workMode(r, 'response', t) || blank,
  renewal_status: (r, { t }) => renewalLabel(r, t) || blank,
  confirmation: (r, { t }) => workStatus(r, t) || blank,
  deadline_at: ({ evidence: e }, { lang }) =>
    e?.deadline_at ? formatDateTime(e.deadline_at, lang) : blank,
  effort_source: ({ evidence: e }, { t }) =>
    e?.effort_source ? t('detail_desk.origin_' + e.effort_source) : blank,
  transform: ({ evidence: e }, { t }) =>
    e?.transform ? t('detail_desk.transform_' + e.transform) : blank,
  client_effort: effortCell('client_effort'),
  client_update: effortCell('client_update'),
  outbound_effort: effortCell('outbound_effort'),
  outbound_update: effortCell('outbound_update'),
  response_effort: ({ evidence: e }, { t }) =>
    e?.response_effort === 'persistent' ? 'persistent' : formatEffort(e?.response_effort, t),
  previous_effort: (r, { t }) => formatEffort(r.previousEffort, t),

  result: (r, { t, onError, showContext, columns }) => {
    const e = r.evidence;
    const reason =
      e?.status === 'incomplete' && !columns.includes('incomplete_reason')
        ? incompleteReason(r, t)
        : '';
    const retries =
      showContext && e?.attempts && e.attempts > 1
        ? t('detail_desk.trace_retries', { n: e.attempts - 1 })
        : '';
    return (
      <>
        {result(r, t, onError, showContext && !columns.includes('status_code'))}
        {(reason || retries) && (
          <small>{reason && retries ? reason + ' · ' + retries : reason || retries}</small>
        )}
      </>
    );
  },
  attempt_chain: (r, { t }) => {
    if (!r.attempts) return blank;
    return text(
      r.attempts
        .map((step, i) => {
          const name = r.attemptNames?.[i] || t('detail_desk.unknown');
          return (step.number > (r.attempts?.[i - 1]?.number ?? 0) + 1 ? '… → ' : '') + name;
        })
        .join(' → ')
    );
  },
  attempts: (r) => retryCounts(r)?.attempts ?? blank,
  retries: (r) => retryCounts(r)?.retries ?? blank,
  credential_switches: (r) => retryCounts(r)?.switches ?? blank,
  status: ({ evidence: e }, { t }) => (e?.status ? t('detail_desk.status_' + e.status) : blank),
  incomplete_reason: (r, { t }) => incompleteReason(r, t) || blank,
  status_code: (r) => r.diagnostics.status_code ?? blank,
  failure_stage: (r, { t }) => {
    const stage = r.diagnostics.failure_stage;
    return stage ? text(t('usage_stats.failure_stages.' + stage, { defaultValue: stage })) : blank;
  },
  error_code: (r) => text(r.diagnostics.error_code),
  request_id: (r) => text(r.diagnostics.request_id),
  upstream_request_id: (r) => text(r.diagnostics.upstream_request_id),

  latency: (r, { t }) => (
    <>
      {formatDurationMs(r.latencyMs)}
      {r.ttftMs !== null && (
        <small>
          {t('detail_desk.first')} {formatDurationMs(r.ttftMs)}
        </small>
      )}
    </>
  ),
  tps: (r, { t, lang }) => {
    if (r.record.tps === undefined) return blank;
    return <span title={t('throughput.unit')}>{formatTps(r.record.tps, lang)}</span>;
  },
  ttft_ms: (r) => formatDurationMs(r.ttftMs),
  first_packet_ms: (r) => formatDurationMs(r.firstPacketMs),
  input_tokens: (r) => shown(r.inputTokens),
  output_tokens: (r) => shown(r.outputTokens),
  reasoning_tokens: (r) => shown(r.reasoningTokens),
  cached_tokens: (r) => shown(r.cachedTokens),
  cache_creation_tokens: (r) => shown(r.cacheCreationTokens),
  media_usage: (r, { t }) => {
    const usage = r.record.media_usage;
    return usage ? (
      <>
        {text(mediaKindLabel(usage.kind, t))}
        <small>{t('usage_stats.media_billing.source_' + usage.status)}</small>
      </>
    ) : (
      blank
    );
  },
  media_cost: (r, { t, lang }) => {
    const cost = r.record.media_cost;
    return cost ? (
      <>
        {formatMediaAmount(cost, lang)}
        <small>{mediaCostLabel(cost, t)}</small>
      </>
    ) : (
      blank
    );
  },
  total_tokens: (r, { t }) => (
    <>
      {shown(r.totalTokens)}
      {r.inputTokens > 0 && r.cachedTokens > 0 && r.cachedTokens <= r.inputTokens && (
        <small>
          {t('detail_desk.cached')} {Math.round((r.cachedTokens / r.inputTokens) * 100)}%
        </small>
      )}
    </>
  ),
};

export function renderRequestCell(key: Column, row: RequestEventRow, context: CellContext) {
  return cells[key](row, context);
}
