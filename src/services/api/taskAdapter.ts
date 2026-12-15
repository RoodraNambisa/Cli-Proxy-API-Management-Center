import i18n from '@/i18n';
import type { HistoryPruneRequest } from '@/types';
import { apiClient, type ApiClientConnectionSnapshot } from './client';

export type ManagementTaskTarget =
  | { kind: 'account_info_refresh' }
  | { kind: 'proxy_pool_check'; pool: string }
  | { kind: 'usage_prune' };

export type ManagementTaskRequest =
  | { kind: 'account_info_refresh'; names: string[]; force?: boolean }
  | { kind: 'proxy_pool_check'; pool: string; sample?: number }
  | ({ kind: 'usage_prune' } & HistoryPruneRequest);

const statuses = [
  'queued',
  'running',
  'canceling',
  'completed',
  'completed_with_errors',
  'failed',
  'canceled',
] as const;

export type ManagementTaskStatus = (typeof statuses)[number];

export type ManagementTaskSummary = {
  kind: ManagementTaskTarget['kind'];
  id: string;
  status: ManagementTaskStatus;
  terminal: boolean;
  cancelable: boolean;
  progress: {
    processed: number;
    total: number | null;
    succeeded?: number;
    failed?: number;
    partial?: number;
    canceled?: number;
  };
  created_at?: string;
  started_at?: string;
  completed_at?: string;
  error?: { code: string; message: string };
};

export type ManagementTaskRef = ManagementTaskTarget & { id: string };
export type ManagementTask = ManagementTaskTarget & ManagementTaskSummary;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const count = (value: unknown) => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const message = (code: string, fallback?: string) => {
  const key = code.endsWith('_task_not_found') ? 'task_not_found' : code;
  return i18n.t(`management_tasks_api.${key}`, {
    defaultValue: fallback || i18n.t('management_tasks_api.task_request_failed'),
  });
};

export class ManagementTaskError extends Error {
  constructor(
    readonly code: string,
    readonly status?: number,
    readonly activeTask?: ManagementTaskRef & Partial<ManagementTaskSummary>,
    fallback?: string,
    readonly retryable = false
  ) {
    super(message(code, fallback));
    this.name = 'ManagementTaskError';
  }
}

function taskRef(target: ManagementTaskTarget, id: string): ManagementTaskRef {
  return target.kind === 'proxy_pool_check'
    ? { kind: target.kind, pool: target.pool, id }
    : { kind: target.kind, id };
}

// A summary never copies raw item results, account names or request options.
export function normalizeManagementTask(
  target: ManagementTaskTarget,
  value: unknown
): ManagementTask {
  const body = record(value);
  const task = record(body.task ?? body);
  const summary = record(body.task_summary ?? task.task_summary);
  const id = text(summary.id) || text(task.task_id) || text(task.id);
  const syncPrune =
    target.kind === 'usage_prune' &&
    !id &&
    !body.error &&
    (!task.status || task.status === 'completed') &&
    count(task.pruned) !== null;
  const rawStatus = summary.status ?? task.status ?? task.state ?? (syncPrune ? 'completed' : null);
  let status = statuses.find((candidate) => candidate === rawStatus);
  if (
    !status ||
    (!id && !syncPrune) ||
    (summary.kind && summary.kind !== target.kind) ||
    (summary.id && (task.task_id || task.id) && id !== (task.task_id || task.id))
  ) {
    throw new ManagementTaskError('invalid_task_response');
  }

  const progress = record(summary.progress);
  // Synchronous cleanup reported the pre-prune detail count, but no processed field.
  const processed =
    count(
      progress.processed ??
        task.processed ??
        task.completed ??
        (syncPrune ? task.detail_count_before : null)
    ) ?? 0;
  let total = count(task.total);
  if (target.kind === 'usage_prune') {
    total =
      status === 'completed' || count(task.detail_count_before)
        ? count(task.detail_count_before)
        : null;
  } else if (target.kind === 'proxy_pool_check') {
    if (!total && !task.started_at && status !== 'completed') total = null;
    if (!summary.status && status === 'completed' && count(task.failed)) {
      status = 'completed_with_errors';
    }
  }
  const counts: ManagementTaskSummary['progress'] = {
    processed,
    total: 'total' in progress ? count(progress.total) : total,
  };
  for (const key of ['succeeded', 'partial', 'failed', 'canceled'] as const) {
    const n = count(progress[key] ?? task[key]);
    if (n) counts[key] = n;
  }

  const issue = record(summary.error);
  let code = text(issue.code);
  if (!code && status === 'completed_with_errors') {
    code =
      target.kind === 'proxy_pool_check'
        ? 'proxy_check_incomplete'
        : 'account_info_refresh_incomplete';
  }
  if (!code && status === 'failed') {
    const legacy = text(task.safe_error_code ?? task.error_code);
    code = [
      'usage_statistics_unavailable',
      'usage_restore_in_progress',
      'usage_history_not_loaded',
      'usage_history_changed',
      'usage_queue_unavailable',
      'usage_storage_inspect_failed',
      'usage_prune_canceled',
      'proxy_configuration_changed',
      'proxy_check_canceled',
    ].includes(legacy)
      ? legacy
      : target.kind === 'proxy_pool_check'
        ? 'proxy_check_failed'
        : `${target.kind}_failed`;
    if (code === 'usage_prune_canceled' || code === 'proxy_check_canceled') status = 'canceled';
  }

  const result: ManagementTask = {
    ...taskRef(target, id),
    status,
    terminal: status !== 'queued' && status !== 'running' && status !== 'canceling',
    cancelable:
      target.kind === 'account_info_refresh' &&
      summary.cancelable !== false &&
      (status === 'queued' || status === 'running'),
    progress: counts,
  };
  for (const key of ['created_at', 'started_at', 'completed_at'] as const) {
    const date = text(summary[key] ?? task[key]);
    if (date) result[key] = date;
  }
  if (code) result.error = { code, message: message(code, text(issue.message)) };
  return result;
}

export function managementTaskError(
  target: ManagementTaskTarget,
  error: unknown
): ManagementTaskError {
  if (error instanceof ManagementTaskError) return error;
  const source = record(error);
  const body = record(source.data ?? source.details);
  const status = typeof source.status === 'number' ? source.status : undefined;
  const legacy = text(body.error);
  let code = text(body.code);
  if (!code && (legacy === 'proxy_check_task_active' || legacy === 'proxy_check_task_capacity')) {
    code = legacy;
  }
  if (!code && status === 409 && legacy.includes('automatic refresh is disabled')) {
    code = 'account_info_auto_refresh_disabled';
  }
  if (!code && status === 429 && target.kind === 'account_info_refresh') {
    code = 'account_info_task_limit';
  }
  if (!code && status === 404) code = 'task_not_found';
  const active =
    status === 409 &&
    ((target.kind === 'proxy_pool_check' && code === 'proxy_check_task_active') ||
      (target.kind === 'usage_prune' && code === 'usage_prune_in_progress'));
  let activeTask: ManagementTaskError['activeTask'];
  if (active) {
    const id = text(body.task_id);
    try {
      const task = normalizeManagementTask(target, body);
      if (task.id && (!id || task.id === id) && !task.terminal) activeTask = task;
    } catch {
      // Only use the ID fallback when there is no snapshot to contradict it.
      if (id && !body.task && !body.task_summary) activeTask = taskRef(target, id);
    }
  }
  return new ManagementTaskError(
    code || text(source.code) || 'task_request_failed',
    status,
    activeTask,
    text(body.message) || legacy || text(source.message),
    body.retryable === true &&
      ((code === 'account_info_task_limit' &&
        status === 429 &&
        target.kind === 'account_info_refresh') ||
        (code === 'proxy_check_task_capacity' &&
          status === 503 &&
          target.kind === 'proxy_pool_check'))
  );
}

export type TaskSnapshot<T> = T & { task_summary?: ManagementTaskSummary };

type PendingRead = {
  connection: ApiClientConnectionSnapshot;
  signal?: AbortSignal;
  request: Promise<unknown>;
};

const pendingReads = new Map<string, Set<PendingRead>>();

export const sameTaskConnection = (
  a: ApiClientConnectionSnapshot,
  b: ApiClientConnectionSnapshot
) =>
  a.apiBase === b.apiBase &&
  a.managementKey === b.managementKey &&
  a.timeout === b.timeout &&
  a.generation === b.generation &&
  (a.serverId === b.serverId || (a.generation !== undefined && (!a.serverId || !b.serverId)));

// A GET started before a cancellation can still return a running snapshot.
export function invalidateTaskReads(path: string, connection: ApiClientConnectionSnapshot) {
  const reads = pendingReads.get(path);
  if (!reads) return;
  for (const pending of reads) {
    if (sameTaskConnection(pending.connection, connection)) reads.delete(pending);
  }
  if (!reads.size) pendingReads.delete(path);
}

// Share only simultaneous reads. A caller's abort must never cancel another signal's request.
export function readTaskSnapshot<T>(
  path: string,
  signal?: AbortSignal,
  connection?: ApiClientConnectionSnapshot
): Promise<T> {
  const scope = connection ?? apiClient.captureConnection();
  const reads = pendingReads.get(path) ?? new Set<PendingRead>();
  for (const pending of reads) {
    if (pending.signal === signal && sameTaskConnection(pending.connection, scope)) {
      return pending.request as Promise<T>;
    }
  }

  // The Axios interceptor runs later. Send the exact snapshot used for deduplication.
  const read = signal
    ? apiClient.getAtConnection<T>(scope, path, { signal })
    : apiClient.getAtConnection<T>(scope, path);
  const request = read.finally(() => {
    reads.delete(pending);
    if (!reads.size && pendingReads.get(path) === reads) pendingReads.delete(path);
  });
  const pending = { connection: scope, signal, request };
  reads.add(pending);
  pendingReads.set(path, reads);
  return request;
}
