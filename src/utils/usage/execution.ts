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
  field: string, value: string | undefined, t: (key: string) => string
) {
  if (field === 'service_tier_source' && value && ['global','priority','credential','model','channel','channel-model'].includes(value)) return t('tier_policy.source_'+value);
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
