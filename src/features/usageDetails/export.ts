import { executionColumns, evidenceFields, persistentFields } from '@/utils/usage/execution';
import {
  audioScenarios,
  audioTokenEstimates,
  mediaDurations,
  webRTCFields,
} from '@/utils/usage/media';
import { downloadBlob } from '@/utils/download';
import type { UsageFailureDetails } from '@/utils/usage/failureDetails';
import type { RequestEventRow } from './rows';
const encodeCsv = (value: string | number): string => {
  const text = String(value ?? '');
  const trimmedLeft = text.replace(/^\s+/, '');
  const safeText = trimmedLeft && /^[=+\-@]/.test(trimmedLeft) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

type ExportOptions = { includeClientIp?: boolean; includeTarget?: boolean };

const exportedAttempts = (row: RequestEventRow, includeTarget?: boolean) =>
  includeTarget
    ? row.attempts
    : row.attempts?.map((step) => {
        const clean = { ...step };
        delete clean.upstream_target;
        return clean;
      });

// Export only the current page and keep machine-readable fields independent of column visibility.
export function exportEventCsv(
  rows: RequestEventRow[],
  { includeClientIp, includeTarget }: ExportOptions = {}
) {
  const hasLatencyData = rows.some((row) => row.latencyMs !== null);
  const hasTpsData = rows.some((row) => row.record.tps !== undefined);
  const hasStreamData = rows.some((row) => row.stream !== undefined);
  const hasGenerateData = rows.some((row) => row.generate !== undefined);
  const hasTTFTData = rows.some((row) => row.ttftMs !== null);
  const hasFirstPacketData = rows.some((row) => row.firstPacketMs !== null);
  const columns = executionColumns(rows);
  const mediaUsage = (
    ['kind', 'status', ...mediaDurations, 'input_characters', 'project', ...webRTCFields] as const
  ).filter((key) => rows.some((row) => row.record.media_usage?.[key] !== undefined));
  const mediaCost = (
    [
      'status',
      'amount_micros',
      'estimate_method',
      ...audioTokenEstimates,
      ...audioScenarios,
    ] as const
  ).filter((key) => rows.some((row) => row.record.media_cost?.[key] !== undefined));

  const hasPrevious = rows.some((row) => row.previousEffort);
  const hasAttempts = rows.some((row) => row.attempts?.length);
  const hasTransport = rows.some((row) => row.transport);
  const evidence = evidenceFields.filter((field) =>
    rows.some((row) => row.evidence?.[field] !== undefined)
  );
  const persistent = persistentFields.filter((field) =>
    rows.some((row) => row.record.persistent?.[field] !== undefined)
  );
  if (!rows.length) return;
  const diagnostics = (
    [
      'status_code',
      'upstream_status_code',
      'error_code',
      'error_type',
      'failure_stage',
      'error_message',
      'request_id',
      'upstream_request_id',
      'error_response',
      'credential_selected',
      'upstream_committed',
      'auth_request_slot_consumed',
      'aggregation_from',
      'aggregation_to',
    ] as const satisfies readonly (keyof UsageFailureDetails)[]
  ).filter((key) => rows.some((row) => row.diagnostics[key] !== undefined));
  const aggregationFields = rows.some((row) => row.diagnostics.image_aggregation)
    ? ([
        'role',
        'batch_id',
        'image_index',
        'attempt_index',
        'requested',
        'generated',
        'delivered',
        'retry_attempts',
        'executed',
        'original_code',
        'original_stage',
      ] as const)
    : [];

  const csvHeader = [
    'timestamp',
    'request_method',
    'request_path',
    ...(includeClientIp ? ['client_ip'] : []),
    'model',
    'source',
    'source_raw',
    'auth_index',
    'result',
    ...aggregationFields.map((field) => `image_aggregation_${field}`),
    ...(hasStreamData ? ['stream'] : []),
    ...(hasGenerateData ? ['generate'] : []),
    ...(hasLatencyData ? ['latency_ms'] : []),
    ...(hasTpsData ? ['tps'] : []),
    ...(hasTTFTData ? ['ttft_ms'] : []),
    ...(hasFirstPacketData ? ['first_packet_ms'] : []),
    ...columns.tiers,
    ...columns.fields,
    ...columns.media,
    ...mediaUsage.map((key) => 'media_usage_' + key),
    ...mediaCost.map((key) => 'media_cost_' + key),
    ...(hasTransport ? ['upstream_transport'] : []),
    ...(includeTarget ? ['upstream_target'] : []),
    ...evidence.map((key) => 'execution_' + key),
    ...persistent.map((key) => 'persistent_' + key),
    ...(hasPrevious ? ['previous_effort'] : []),
    ...(hasAttempts ? ['attempt_details'] : []),
    ...diagnostics,
    'input_tokens',
    'output_tokens',
    'reasoning_tokens',
    'cached_tokens',
    'cache_creation_tokens',
    'total_tokens',
  ];

  const csvRows = rows.map((row) =>
    [
      row.timestamp,
      row.requestMethod,
      row.requestPath,
      ...(includeClientIp ? [row.record.client_ip ?? ''] : []),
      row.model,
      row.source,
      row.sourceRaw,
      row.authIndex,
      row.failed ? 'failed' : 'success',
      ...aggregationFields.map((field) => String(row.diagnostics.image_aggregation?.[field] ?? '')),
      ...(hasStreamData ? [row.stream === undefined ? '' : String(row.stream)] : []),
      ...(hasGenerateData ? [row.generate === undefined ? '' : String(row.generate)] : []),
      ...(hasLatencyData ? [row.latencyMs ?? ''] : []),
      ...(hasTpsData ? [row.record.tps ?? ''] : []),
      ...(hasTTFTData ? [row.ttftMs ?? ''] : []),
      ...(hasFirstPacketData ? [row.firstPacketMs ?? ''] : []),
      ...columns.tiers.map((field) => row.execution[field] ?? ''),
      ...columns.fields.map((field) => row.execution[field] ?? ''),
      ...columns.media.map((field) => row.media[field] ?? ''),
      ...mediaUsage.map((key) => String(row.record.media_usage?.[key] ?? '')),
      ...mediaCost.map((key) => String(row.record.media_cost?.[key] ?? '')),
      ...(hasTransport ? [row.transport ?? ''] : []),
      ...(includeTarget ? [row.record.upstream_target ?? ''] : []),
      ...evidence.map((key) => String(row.evidence?.[key] ?? '')),
      ...persistent.map((key) => String(row.record.persistent?.[key] ?? '')),
      ...(hasPrevious ? [row.previousEffort ?? ''] : []),
      ...(hasAttempts
        ? [row.attempts ? JSON.stringify(exportedAttempts(row, includeTarget)) : '']
        : []),
      ...diagnostics.map((key) => String(row.diagnostics[key] ?? '')),
      row.inputTokens,
      row.outputTokens,
      row.reasoningTokens,
      row.cachedTokens,
      row.cacheCreationTokens,
      row.totalTokens,
    ]
      .map((value) => encodeCsv(value))
      .join(',')
  );

  const content = [csvHeader.join(','), ...csvRows].join('\n');
  const fileTime = new Date().toISOString().replace(/[:.]/g, '-');
  downloadBlob({
    filename: `usage-events-${fileTime}.csv`,
    blob: new Blob([content], { type: 'text/csv;charset=utf-8' }),
  });
}

export function exportEventJson(
  rows: RequestEventRow[],
  { includeClientIp, includeTarget }: ExportOptions = {}
) {
  if (!rows.length) return;

  const payload = rows.map((row) => ({
    timestamp: row.timestamp,
    ...(row.requestMethod ? { request_method: row.requestMethod } : {}),
    ...(includeClientIp && row.record.client_ip ? { client_ip: row.record.client_ip } : {}),
    ...(row.requestPath ? { request_path: row.requestPath } : {}),
    model: row.model,
    source: row.source,
    source_raw: row.sourceRaw,
    auth_index: row.authIndex,
    failed: row.failed,
    ...row.diagnostics,
    ...(row.stream !== undefined ? { stream: row.stream } : {}),
    ...(row.generate !== undefined ? { generate: row.generate } : {}),
    ...(row.latencyMs !== null ? { latency_ms: row.latencyMs } : {}),
    ...(row.record.tps !== undefined ? { tps: row.record.tps } : {}),
    ...(row.ttftMs !== null ? { ttft_ms: row.ttftMs } : {}),
    ...(row.firstPacketMs !== null ? { first_packet_ms: row.firstPacketMs } : {}),
    ...row.execution,
    ...(row.record.media_usage && { media_usage: row.record.media_usage }),
    ...(row.record.media_cost && { media_cost: row.record.media_cost }),
    ...(row.transport ? { upstream_transport: row.transport } : {}),
    ...(row.evidence ? { execution: row.evidence } : {}),
    ...(row.record.persistent ? { persistent: row.record.persistent } : {}),
    ...(row.previousEffort ? { previous_effort: row.previousEffort } : {}),
    ...(includeTarget && row.record.upstream_target
      ? { upstream_target: row.record.upstream_target }
      : {}),
    ...(row.attempts ? { attempt_details: exportedAttempts(row, includeTarget) } : {}),
    tokens: {
      ...row.media,
      input_tokens: row.inputTokens,
      output_tokens: row.outputTokens,
      reasoning_tokens: row.reasoningTokens,
      cached_tokens: row.cachedTokens,
      cache_creation_tokens: row.cacheCreationTokens,
      total_tokens: row.totalTokens,
    },
  }));

  const content = JSON.stringify(payload, null, 2);
  const fileTime = new Date().toISOString().replace(/[:.]/g, '-');
  downloadBlob({
    filename: `usage-events-${fileTime}.json`,
    blob: new Blob([content], { type: 'application/json;charset=utf-8' }),
  });
}
