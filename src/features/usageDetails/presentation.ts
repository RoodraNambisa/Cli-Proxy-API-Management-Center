import type { TFunction } from 'i18next';
import type { RequestEventRow } from './rows';
import { formatExecutionValue } from '@/utils/usage/execution';

export const formatDateTime = (unix: number, lang: string) =>
  new Date(unix * 1000).toLocaleString(lang);
export const shown = (n: number) => n.toLocaleString();
export const transportName = (value: RequestEventRow['transport']) =>
  value === 'websocket' ? 'WebSocket' : value?.toUpperCase();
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
export function proof(row: RequestEventRow) {
  const e = row.evidence;
  if (e?.incomplete_reason === 'reasoning_deadline_exceeded') return 'exceeded';
  if (e?.deadline_at && e.deadline_reason !== 'inherited')
    return e.deadline_reason === 'updated'
      ? 'renewed'
      : e.deadline_reason === 'turn_start'
        ? 'turn_start'
        : 'confirmed';
  if (e?.response_persistent) return 'confirmed';
  if (e?.response_effort === 'persistent' && !e.deadline_at) return 'reported';
  if (e?.deadline_at && e.deadline_reason === 'inherited') return 'previous_deadline';
  if (
    row.execution.work_mode === 'persistent' ||
    e?.outbound_effort === 'persistent' ||
    e?.outbound_update === 'persistent'
  )
    return 'requested';
  return '';
}
export function formatEffort(value: string | undefined, t: TFunction) {
  if (value === 'persistent' || value === 'ultra')
    return formatExecutionValue('work_mode', value, t);
  if (value === 'unknown') return t('detail_desk.unknown');
  return value || '—';
}
const levels = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
export function effortSwitch(row: RequestEventRow) {
  const previous = row.previousEffort;
  const e = row.evidence;
  const now =
    e?.effort_source === 'update'
      ? e.outbound_update
      : e?.effort_source === 'top_level'
        ? e.outbound_effort
        : undefined;
  if (previous && now && previous !== now && levels.has(previous) && levels.has(now))
    return [previous, now] as const;
}

export function summary(row: RequestEventRow, t: TFunction) {
  const { evidence: e, execution: legacy } = row;
  const mode = proof(row);
  const effort = legacy.reasoning_effort;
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
    return { title: title + ' · ' + formatEffort(update, t), note: t('detail_desk.proof_' + mode) };
  }
  const note = mode
    ? t('detail_desk.proof_' + mode)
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
export function problem(row: RequestEventRow, t: TFunction) {
  const reason = row.evidence?.incomplete_reason;
  if (reason) return t('detail_desk.reason_' + reason);
  const code = row.diagnostics.error_code;
  if (code) return code;
  return row.diagnostics.failure_stage
    ? t('usage_stats.failure_stages.' + row.diagnostics.failure_stage, {
        defaultValue: row.diagnostics.failure_stage,
      })
    : '';
}
