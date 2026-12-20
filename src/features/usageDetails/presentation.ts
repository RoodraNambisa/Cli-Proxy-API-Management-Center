import type { TFunction } from 'i18next';
import type { transportColumns } from './columns';
import type { RequestEventRow } from './rows';
import { formatExecutionValue, isFixedEffort } from '@/utils/usage/execution';

export const formatDateTime = (unix: number, lang: string) =>
  new Date(unix * 1000).toLocaleString(lang);
export const shown = (n: number) => n.toLocaleString();
const transportName = (value: RequestEventRow['transport']) =>
  value === 'websocket' ? 'WebSocket' : value?.toUpperCase();
export function transportLabel(
  row: RequestEventRow,
  field: (typeof transportColumns)[number],
  t: TFunction
) {
  const e = row.evidence;
  if (field === 'client_transport') return transportName(e?.client_transport);
  if (field === 'upstream_transport') {
    // A WebSocket fallback can report both HTTP transport and an SSE response.
    if (e?.upstream_transport === 'http' && row.transport === 'sse') return 'HTTP (SSE)';
    return transportName(e?.upstream_transport ?? row.transport);
  }
  const value = e?.[field];
  return value && t('detail_desk.' + field + '_' + value);
}
export function completedStatus(row: RequestEventRow, t: TFunction) {
  const status = row.evidence?.status;
  if (status === 'incomplete' || status === 'disconnected' || status === 'cancelled')
    return t('detail_desk.status_' + status);
  if (row.failed || status === 'failed') return t('stats.failure');
  return t('stats.success');
}
export function outcomeTone(row: RequestEventRow) {
  const s = row.evidence?.status;
  if (s === 'incomplete' || s === 'cancelled') return 'warning';
  return row.failed || s === 'failed' || s === 'disconnected' ? 'error' : 'ok';
}
const modeValues = { responses: '24h', explicit: 'persistent' };
export function protocolLabel(row: RequestEventRow, t: TFunction) {
  const state = row.persistent;
  if (!state?.protocol) return '';
  const name = t('detail_desk.protocol_' + state.protocol);
  return state.client && state.outbound && state.client !== state.outbound
    ? t('detail_desk.protocol_' + state.client) + ' → ' + name
    : name;
}
export function workMode(
  row: RequestEventRow,
  side: 'client' | 'outbound' | 'response',
  t: TFunction
) {
  const state = row.persistent;
  if (!state) return '';
  const mode = state[side];
  const raw = row.record.persistent;
  const clock = side === 'client' ? raw?.client_clock : side === 'outbound' && raw?.clock;
  if (!mode) return side === 'response' && state.responseMode ? t('usage_stats.persistent') : '';
  // The raw "disabled" value remains visible in the effort columns and the inspector.
  if (mode === 'codex') return t('usage_stats.persistent');
  const value = mode === 'conflict' ? t('detail_desk.mode_conflict') : modeValues[mode];
  return clock && (mode === 'responses' || mode === 'conflict') ? value + ' · clock' : value;
}
export function renewalLabel(row: RequestEventRow, t: TFunction) {
  const status = row.persistent?.renewal;
  if (status === 'confirmed') return t('detail_desk.proof_renewed');
  if (status === 'lost') return t('detail_desk.issue_renewal_lost');
  return status ? t('detail_desk.renewal_' + status) : '';
}
export function workStatus(row: RequestEventRow, t: TFunction) {
  const state = row.persistent;
  if (!state) return '';
  const label = t('detail_desk.proof_' + state.proof);
  return state.issues.length ? label + ' · ' + t('detail_desk.check_work_mode') : label;
}
export function formatEffort(value: string | undefined, t: TFunction) {
  if (value === 'persistent' || value === 'ultra')
    return formatExecutionValue('work_mode', value, t);
  if (value === 'unknown') return t('detail_desk.unknown');
  return value || '—';
}
export function effortSwitch(row: RequestEventRow) {
  const previous = row.previousEffort;
  const e = row.evidence;
  const now =
    e?.effort_source === 'update'
      ? e.outbound_update
      : e?.effort_source === 'top_level'
        ? e.outbound_effort
        : undefined;
  if (previous && now && previous !== now && isFixedEffort(previous) && isFixedEffort(now))
    return [previous, now] as const;
}

export function summary(row: RequestEventRow, t: TFunction) {
  const { evidence: e, execution: legacy } = row;
  const mode = row.persistent;
  const effort = legacy.reasoning_effort;
  if (mode?.issues.includes('removed') && !mode.responseMode) {
    return {
      title: formatEffort(effort || e?.outbound_update || e?.outbound_effort, t),
      note: t('detail_desk.issue_removed'),
    };
  }
  const title = mode
    ? t('usage_stats.persistent')
    : legacy.work_mode
      ? formatEffort(legacy.work_mode, t)
      : formatEffort(effort || e?.outbound_update || e?.outbound_effort, t);
  const change = effortSwitch(row);
  if (change && !mode) return { title: change.join(' → '), note: t('detail_desk.switch_label') };
  const base = e?.outbound_effort;
  const update = e?.outbound_update;
  // A replayed history may contain the same update in every request.
  // The arrow compares the baseline to the new setting, not adjacent rows.
  if (
    !mode &&
    update &&
    base &&
    base !== update &&
    update !== 'disabled' &&
    base !== 'disabled' &&
    e?.effort_source === 'update'
  )
    return {
      title: formatEffort(base, t) + ' → ' + formatEffort(update, t),
      note: t('detail_desk.origin_update'),
    };
  // A persistent work mode can coexist with a concrete turn setting.
  // Keep both observations, even if the response only echoed the mode.
  if (mode && update && update !== 'persistent' && update !== 'disabled') {
    return { title: title + ' · ' + formatEffort(update, t), note: workStatus(row, t) };
  }
  const note = mode
    ? workStatus(row, t)
    : e?.transform
      ? t('detail_desk.transform_' + e.transform)
      : e?.effort_source && e.effort_source !== 'top_level'
        ? t('detail_desk.origin_' + e.effort_source)
        : '';
  return { title, note };
}
export function tier(row: RequestEventRow) {
  const x = row.execution;
  return x.response_service_tier || x.effective_service_tier || x.request_service_tier || '';
}
export function retryCounts(row: RequestEventRow) {
  const n = row.evidence?.attempts;
  const switches = row.evidence?.credential_switches;
  if (n === undefined && switches === undefined) return undefined;
  return {
    attempts: n,
    retries: n === undefined ? undefined : Math.max(0, n - 1),
    switches: switches ?? 0,
  };
}
export function incompleteReason(row: RequestEventRow, t: TFunction) {
  const e = row.evidence;
  if (e?.status && e.status !== 'incomplete') return '';
  const reason = e?.incomplete_reason ?? (e?.status === 'incomplete' ? 'other' : '');
  return reason ? t('detail_desk.reason_' + reason) : '';
}

export function problem(row: RequestEventRow, t: TFunction) {
  const reason = incompleteReason(row, t);
  if (reason && row.evidence?.incomplete_reason === 'steered')
    return t('detail_desk.steered_detail');
  if (reason && row.evidence?.incomplete_reason) return reason;
  const code = row.diagnostics.error_code;
  if (code) return code;
  return row.diagnostics.failure_stage
    ? t('usage_stats.failure_stages.' + row.diagnostics.failure_stage, {
        defaultValue: row.diagnostics.failure_stage,
      })
    : reason;
}
