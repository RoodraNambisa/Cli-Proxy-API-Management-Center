import { tierFields } from '@/utils/usage/execution';
import type { RequestEventRow } from './rows';

// The IDs are persisted on the server. Labels, formatting, and translations can change independently.
const persistentColumns = [
  'persistent_protocol',
  'client_work_mode',
  'outbound_work_mode',
  'response_work_mode',
  'confirmation',
  'renewal_status',
  'deadline_at',
] as const;

export const transportColumns = [
  'client_transport',
  'upstream_transport',
  'ws_transfer',
  'ws_connection',
  'ws_recovery',
] as const;

export const transportFields = [...transportColumns, 'ws_interrupt', 'ws_recovery_reason'] as const;

export const groups = [
  ['tiers', [...tierFields, 'tier_summary']],
  [
    'basic',
    [
      'timestamp',
      'request_path',
      'client_ip',
      'model',
      'response_model',
      'source',
      'auth_index',
      'stream',
      'generate',
    ],
  ],
  ['transport', transportColumns],
  [
    'reasoning',
    [
      'reasoning',
      'work_mode',
      'reasoning_effort',
      'effort_source',
      'client_effort',
      'client_update',
      'outbound_effort',
      'outbound_update',
      'previous_effort',
      'transform',
      'response_effort',
      ...persistentColumns,
    ],
  ],
  [
    'outcome',
    [
      'result',
      'status_code',
      'status',
      'incomplete_reason',
      'attempts',
      'retries',
      'credential_switches',
      'attempt_chain',
      'failure_stage',
      'error_code',
    ],
  ],
  [
    'metrics',
    [
      'latency',
      'tps',
      'ttft_ms',
      'first_packet_ms',
      'input_tokens',
      'output_tokens',
      'reasoning_tokens',
      'cached_tokens',
      'cache_creation_tokens',
      'total_tokens',
      'media_usage',
      'media_cost',
    ],
  ],
  [
    'ids',
    ['session_id', 'parent_session_id', 'client_request_id', 'request_id', 'upstream_request_id'],
  ],
] as const;
export type Column = (typeof groups)[number][1][number];
const keys = groups.flatMap<Column>(([, ids]) => [...ids]);
const actual = new Set<string>(keys);
export function isColumn(value: string): value is Column {
  return actual.has(value);
}
export const allColumns: readonly Column[] = [
  'timestamp',
  'model',
  'response_model',
  'request_path',
  'client_ip',
  'source',
  'auth_index',
  'reasoning',
  'work_mode',
  'reasoning_effort',
  'effort_source',
  'client_effort',
  'client_update',
  'outbound_effort',
  'outbound_update',
  'previous_effort',
  'transform',
  'response_effort',
  ...persistentColumns,
  ...tierFields,
  'tier_summary',
  'result',
  'status_code',
  'status',
  'incomplete_reason',
  'attempts',
  'retries',
  'credential_switches',
  'attempt_chain',
  'failure_stage',
  'error_code',
  ...transportColumns,
  'stream',
  'generate',
  'latency',
  'tps',
  'ttft_ms',
  'first_packet_ms',
  'input_tokens',
  'output_tokens',
  'reasoning_tokens',
  'cached_tokens',
  'cache_creation_tokens',
  'total_tokens',
  'media_usage',
  'media_cost',
  'session_id',
  'parent_session_id',
  'client_request_id',
  'request_id',
  'upstream_request_id',
];
export const commonColumns: readonly Column[] = [
  'timestamp',
  'model',
  'source',
  'reasoning',
  ...tierFields,
  'result',
  'latency',
  'tps',
  'total_tokens',
];
export const compactColumns: readonly Column[] = [
  'timestamp',
  'model',
  'reasoning',
  'tier_summary',
  'result',
  'latency',
  'total_tokens',
];

const existing: Partial<Record<Column, string>> = {
  timestamp: 'request_events_timestamp',
  model: 'model_name',
  response_model: 'response_model',
  source: 'request_events_source',
  auth_index: 'request_events_auth_index',
  request_path: 'request_path',
  stream: 'response_mode',
  generate: 'generate',
  work_mode: 'work_mode',
  reasoning_effort: 'reasoning_effort',
  result: 'request_events_result',
  request_service_tier: 'request_service_tier',
  effective_service_tier: 'effective_service_tier',
  service_tier_source: 'service_tier_source',
  response_service_tier: 'response_service_tier',
  latency: 'time',
  ttft_ms: 'first_content_latency',
  first_packet_ms: 'first_packet_latency',
  input_tokens: 'input_tokens',
  output_tokens: 'output_tokens',
  reasoning_tokens: 'reasoning_tokens',
  cached_tokens: 'cached_tokens',
  cache_creation_tokens: 'cache_creation_tokens',
  total_tokens: 'total_tokens',
  media_usage: 'media_billing.usage',
  media_cost: 'media_billing.amount',
  session_id: 'session_id',
  parent_session_id: 'parent_session_id',
  client_request_id: 'client_request_id',
  request_id: 'log_request_id',
  failure_stage: 'error_details.stage',
  error_code: 'error_details.code',
  upstream_request_id: 'error_details.upstream_id',
};
export function columnLabel(key: Column) {
  if (key === 'client_ip') return 'network_settings.client_ip';
  if (key === 'tps') return 'throughput.tps';
  if (key === 'ws_recovery') return 'detail_desk.filter_ws_recovery';
  return existing[key] ? 'usage_stats.' + existing[key] : 'detail_desk.' + key;
}

// Older servers only report a subset. Preserve their familiar metrics until
// the administrator chooses a specific set. A user's selection always wins.
export function initialColumns(supported: boolean, rows: RequestEventRow[]): readonly Column[] {
  if (supported) return commonColumns;
  const extra: Column[] = ['request_path'];
  if (rows.some((r) => r.stream !== undefined)) extra.push('stream');
  if (rows.some((r) => r.generate !== undefined)) extra.push('generate');
  if (rows.some((r) => r.ttftMs !== null)) extra.push('ttft_ms');
  if (rows.some((r) => r.firstPacketMs !== null)) extra.push('first_packet_ms');
  return allColumns.filter((c) => commonColumns.includes(c) || extra.includes(c));
}
export function visibleColumns(
  selected: readonly string[] | undefined,
  defaults: readonly Column[]
): readonly Column[] {
  if (!selected?.length) return defaults;
  const ids = new Set(selected);
  const visible = allColumns.filter((c) => ids.has(c));
  return visible.length ? visible : defaults;
}
