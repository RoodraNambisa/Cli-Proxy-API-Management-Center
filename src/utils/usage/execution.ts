import { readUpstreamTarget } from './upstreamTarget';

export const executionFields = [
  'response_model',
  'reasoning_effort',
  'work_mode',
  'session_id',
  'parent_session_id',
  'client_request_id',
] as const;

export const tierFields = [
  'request_service_tier',
  'effective_service_tier',
  'service_tier_source',
  'response_service_tier',
] as const;

export const mediaRows = [
  ['text', 'text_input_tokens', 'cached_text_tokens', 'text_output_tokens'],
  ['image', 'image_input_tokens', 'cached_image_tokens', 'image_output_tokens'],
  ['audio', 'audio_input_tokens', 'cached_audio_tokens', 'audio_output_tokens'],
] as const;

const mediaKeys = mediaRows.flatMap(([, input, cached, output]) => [input, cached, output]);
export type UsageModalities = Partial<Record<(typeof mediaKeys)[number], number>>;
export type UsageExecution = Partial<
  Record<(typeof executionFields | typeof tierFields)[number], string>
>;

const camel = (key: string) =>
  key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const names = [...executionFields, ...tierFields].map((field) => [field, camel(field)] as const);
const counts = mediaKeys.map((field) => [field, camel(field)] as const);

export function normalizeExecution(record: Record<string, unknown>): UsageExecution {
  const out: UsageExecution = {};
  for (const [key, alias] of names) {
    const value = record[key] ?? record[alias];
    if (typeof value === 'string' && value.trim()) out[key] = value.trim();
  }
  return out;
}

export function normalizeModalities(tokens: Record<string, unknown>): UsageModalities {
  const out: UsageModalities = {};
  for (const [key, alias] of counts) {
    const value = tokens[key] ?? tokens[alias];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) out[key] = value;
  }
  return out;
}

export function formatExecutionValue(
  field: string,
  value: string | undefined,
  t: (key: string) => string
) {
  if (
    field === 'service_tier_source' &&
    value &&
    ['global', 'priority', 'credential', 'model', 'channel', 'channel-model'].includes(value)
  )
    return t('tier_policy.source_' + value);
  if (field === 'work_mode' && value === 'persistent') return t('usage_stats.persistent');
  if (field === 'work_mode' && value === 'ultra') return 'Ultra';
  return value || '—';
}

export function executionColumns(rows: { execution: UsageExecution; media: UsageModalities }[]) {
  return {
    reasoning: (['reasoning_effort', 'work_mode'] as const).filter((key) =>
      rows.some((row) => row.execution[key] !== undefined)
    ),
    tiers: tierFields.filter((key) => rows.some((row) => row.execution[key] !== undefined)),
    fields: executionFields.filter((key) => rows.some((row) => row.execution[key] !== undefined)),
    media: mediaKeys.filter((key) => rows.some((row) => row.media[key] !== undefined)),
  };
}

const efforts = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'auto',
  'ultra',
  'persistent',
  'disabled',
  'unknown',
] as const;
const fixedEfforts = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
export const isFixedEffort = (value?: string) => !!value && fixedEfforts.has(value);

const transports = ['http', 'websocket'] as const;
const executionNames = {
  client_effort: efforts,
  client_update: efforts,
  outbound_effort: efforts,
  outbound_update: efforts,
  response_effort: efforts,
  effort_source: ['top_level', 'update', 'previous_response'],
  transform: ['compatibility', 'suffix', 'payload', 'normalized', 'removed'],
  deadline_reason: ['activated', 'turn_start', 'updated', 'inherited'],
  status: ['completed', 'incomplete', 'failed', 'cancelled', 'disconnected'],
  incomplete_reason: [
    'reasoning_deadline_exceeded',
    'max_output_tokens',
    'max_messages',
    'content_filter',
    'steered',
    'interrupted',
    'other',
  ],
  client_transport: transports,
  upstream_transport: transports,
  ws_transfer: ['full', 'incremental', 'replay', 'replay_required', 'client_replay'],
  ws_connection: ['new', 'reused'],
  ws_recovery: ['switched', 'reconnected', 'fallback', 'replay_requested', 'resumed'],
  ws_recovery_reason: [
    'interrupted',
    'parent_missing',
    'upstream_disconnected',
    'send_error',
    'upgrade_rejected',
    'auth_changed',
    'request_scope_changed',
    'cache_session_changed',
    'software_version',
    'managed_state_model_changed',
    'upstream_error',
    'overload',
    'stale_input',
  ],
  ws_interrupt: ['requested', 'accepted', 'rejected', 'local_cancel'],
} as const;
const executionKeys = Object.keys(executionNames) as (keyof typeof executionNames)[];
export const evidenceFields = [
  ...executionKeys,
  'response_persistent',
  'renewal_requested',
  'deadline_at',
  'attempts',
  'credential_switches',
] as const;

export type UsageExecutionInfo = {
  [K in keyof typeof executionNames]?: (typeof executionNames)[K][number];
} & {
  response_persistent?: boolean;
  renewal_requested?: boolean;
  deadline_at?: number;
  attempts?: number;
  credential_switches?: number;
};

export function hasWebSocketEvidence(e?: UsageExecutionInfo) {
  return !!(
    e?.client_transport === 'websocket' ||
    e?.upstream_transport === 'websocket' ||
    e?.ws_transfer ||
    e?.ws_connection ||
    e?.ws_recovery ||
    e?.ws_recovery_reason ||
    e?.ws_interrupt
  );
}

const protocolSides = ['client', 'outbound', 'response'] as const;
const persistentFlags = [
  'sent',
  'client_renewal',
  'outbound_renewal',
  'clock',
  'client_clock',
] as const;
export const persistentFields = [...protocolSides, ...persistentFlags] as const;
export type PersistentProtocol = 'codex' | 'responses' | 'explicit' | 'conflict';
export type UsagePersistentInfo = Partial<
  Record<(typeof protocolSides)[number], PersistentProtocol> &
    Record<(typeof persistentFlags)[number], boolean>
>;

function readPersistent(value: unknown): UsagePersistentInfo | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  const result: UsagePersistentInfo = {};
  for (const key of protocolSides) {
    const mode = raw[key];
    if (mode === 'codex' || mode === 'responses' || mode === 'explicit' || mode === 'conflict')
      result[key] = mode;
  }
  for (const key of persistentFlags) {
    if (raw[key] === true) result[key] = true;
  }
  if (Object.keys(result).length) return result;
}

export const attemptSocketFields = [
  'ws_connection',
  'ws_transfer',
  'ws_interrupt',
  'ws_recovery',
  'ws_recovery_reason',
] as const;
export interface UsageAttempt extends Pick<
  UsageExecutionInfo,
  (typeof attemptSocketFields)[number]
> {
  upstream_transport?: 'http' | 'sse' | 'websocket';
  upstream_target?: string;
  number: number;
  outcome: 'success' | 'failed' | 'unknown';
  auth_index?: string;
  duration_ms?: number;
  status_code?: number;
  upstream_status_code?: number;
  error_code?: string;
}

export interface RequestEvidence {
  upstream_target?: string;
  attempt_details?: UsageAttempt[];
  previous_effort?: (typeof efforts)[number];
  execution?: UsageExecutionInfo;
  persistent?: UsagePersistentInfo;
  upstream_transport?: 'http' | 'sse' | 'websocket';
}

const validNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

// The server retains the first and the 15 latest dispatches on long retries.
// Never pass messages, arbitrary attempt objects or headers to the table or export.
function readAttempts(value: unknown, count?: number): UsageAttempt[] | undefined {
  if (!count || !Array.isArray(value) || value.length < 2 || value.length > 16) return;
  const result: UsageAttempt[] = [];
  let last = 0;
  for (const step of value) {
    if (!step || !validNumber(step.number, last + 1, count) || (!last && step.number !== 1)) return;
    last = step.number;
    const item: UsageAttempt = {
      number: last,
      outcome: step.outcome === 'failed' || step.outcome === 'success' ? step.outcome : 'unknown',
    };
    if (typeof step.auth_index === 'string' && /^[0-9a-f]{16}$/.test(step.auth_index))
      item.auth_index = step.auth_index;
    if (validNumber(step.duration_ms, 0, Number.MAX_SAFE_INTEGER))
      item.duration_ms = step.duration_ms;
    if (validNumber(step.status_code, 100, 599)) item.status_code = step.status_code;
    if (validNumber(step.upstream_status_code, 100, 599))
      item.upstream_status_code = step.upstream_status_code;
    if (
      item.outcome === 'failed' &&
      typeof step.error_code === 'string' &&
      /^[a-z][a-z0-9_]{0,63}$/.test(step.error_code)
    )
      item.error_code = step.error_code;
    const protocol = step.upstream_transport;
    if (protocol === 'http' || protocol === 'sse' || protocol === 'websocket')
      item.upstream_transport = protocol;
    for (const field of attemptSocketFields) {
      const values: readonly string[] = executionNames[field];
      if (values.includes(step[field])) Object.assign(item, { [field]: step[field] });
    }
    const target = readUpstreamTarget(step.upstream_target);
    if (target) item.upstream_target = target;
    result.push(item);
  }
  return last === count ? result : undefined;
}

// Do not retain raw response objects or import arbitrary protocol text.
export function normalizeEvidence(record: Record<string, unknown>): RequestEvidence {
  const out: RequestEvidence = {};
  const target = readUpstreamTarget(record.upstream_target);
  if (target) out.upstream_target = target;
  const previous = record.previous_effort;
  if (typeof previous === 'string' && (efforts as readonly string[]).includes(previous)) {
    out.previous_effort = previous as RequestEvidence['previous_effort'];
  }
  const transport = record.upstream_transport;
  if (transport === 'http' || transport === 'sse' || transport === 'websocket')
    out.upstream_transport = transport;
  const persistent = readPersistent(record.persistent);
  if (persistent) out.persistent = persistent;
  if (!record.execution || typeof record.execution !== 'object' || Array.isArray(record.execution))
    return out;
  const raw = record.execution as Record<string, unknown>;
  const values: Record<string, string | number | boolean> = {};
  for (const key of executionKeys) {
    const value = raw[key];
    const names: readonly string[] = executionNames[key];
    if (typeof value === 'string' && names.includes(value)) values[key] = value;
  }
  // HTTP alone does not identify a WebSocket exchange. An explicit fallback does.
  if (!hasWebSocketEvidence(values)) {
    delete values.client_transport;
    delete values.upstream_transport;
  }
  for (const key of ['response_persistent', 'renewal_requested']) {
    if (typeof raw[key] === 'boolean') values[key] = raw[key];
  }
  for (const key of ['attempts', 'credential_switches', 'deadline_at']) {
    const value = raw[key];
    if (
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      (key === 'deadline_at' ? value > 0 && value <= 253402300799 : value >= 0 && value <= 65535)
    )
      values[key] = value;
  }
  if (Object.keys(values).length) out.execution = values;
  const attempts = readAttempts(record.attempt_details, out.execution?.attempts);
  if (attempts) out.attempt_details = attempts;
  return out;
}
