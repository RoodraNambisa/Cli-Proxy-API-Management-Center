import {
  ManagementTaskError,
  managementTaskError,
  normalizeManagementTask,
  type ManagementTaskSummary,
} from '@/services/api/managementTasks';
import { formatDateTime } from '@/utils/format';
import type {
  ApiError,
  ProxyPool,
  ProxyPoolEntry,
  ProxyCheckTask,
  ProxyCheckResult,
  ProxyPoolStatus,
} from '@/types';

export type PoolFocusTarget =
  | { field: 'name' | 'add' | 'region' }
  | { index: number; field: 'id' | 'url' | 'region' };

export type PoolEditorState = {
  original: ProxyPool | null;
  draft: ProxyPool;
};

export const createEntry = (): ProxyPoolEntry => ({ id: '', 'url-template': '', ports: '' });
export const createPool = (): ProxyPool => ({
  name: '',
  'placeholder-charset': '',
  'check-interval-seconds': 300,
  'bind-attempts': 3,
  'spread-bindings': false,
  entries: [createEntry()],
});

// Keep scheduling and progress tied to the canonical summary. Node details stay in the snapshot.
export type PoolTask = ManagementTaskSummary & {
  pool: string;
  raw?: ProxyCheckTask;
  deferPoll?: boolean;
};

export const taskIsActive = (task?: PoolTask) => Boolean(task && !task.terminal);

const poolTarget = (pool: string) => ({ kind: 'proxy_pool_check' as const, pool });
const samePool = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

export function poolTask(
  pool: string,
  raw: ProxyCheckTask & { task_summary?: ManagementTaskSummary },
  expectedId?: string
): PoolTask {
  const summary = normalizeManagementTask(poolTarget(pool), raw);
  if ((expectedId && summary.id !== expectedId) || (raw.pool && !samePool(pool, raw.pool))) {
    throw new ManagementTaskError('invalid_task_response');
  }
  return { ...summary, pool, raw };
}

function errorBody(error: unknown): Record<string, unknown> {
  const cause = error as ApiError | undefined;
  const value = cause?.data ?? cause?.details;
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function poolRequestFailure(error: unknown) {
  const cause = error as ApiError | undefined;
  const body = errorBody(error);
  const code = body.code ?? cause?.code;
  const status = cause?.status;
  const payload = cause?.data ?? cause?.details;
  const message = String(
    body.error ?? body.message ?? (typeof payload === 'string' ? payload : cause?.message) ?? ''
  )
    .trim()
    .toLowerCase();
  if (
    code === 'proxy_pool_not_found' ||
    message === 'proxy_pool_not_found' ||
    message === 'proxy pool not found'
  ) {
    return 'missing';
  }
  if (status !== 404 && status !== 405) return 'other';
  // Route misses from old Gin versions have no structured business error.
  if (
    body.code ||
    body.error ||
    body.message ||
    error instanceof ManagementTaskError ||
    (cause?.code && !cause.code.startsWith('ERR_'))
  )
    return 'resource';
  if (
    typeof payload === 'string' &&
    payload.trim() &&
    !/^(404 page not found|405 method not allowed)$/i.test(payload.trim())
  ) {
    return 'resource';
  }
  return 'unsupported';
}

export function checkConflict(
  pool: string,
  error: unknown
): { id: string; legacy: boolean; snapshot?: PoolTask } | undefined {
  const target = poolTarget(pool);
  const failure = managementTaskError(target, error);
  if (failure.status !== 409) return;
  const body = errorBody(error);
  const active = failure.activeTask;
  if (active?.kind === 'proxy_pool_check' && samePool(pool, active.pool) && active.id) {
    const raw = body.task as ProxyCheckTask | undefined;
    if (raw?.pool && !samePool(pool, raw.pool)) return;
    if (active.status && active.progress && !active.terminal) {
      // managementTaskError already normalized the summary and verified both IDs.
      return {
        id: active.id,
        legacy: false,
        snapshot: {
          ...active,
          pool,
          raw,
          status: active.status,
          progress: active.progress,
          terminal: false,
          cancelable: false,
        },
      };
    }
    return { id: active.id, legacy: false };
  }
  // Some pre-summary servers supplied only a task_id without a conflict code.
  if (
    !body.code &&
    !body.error &&
    !body.task &&
    !body.task_summary &&
    typeof body.task_id === 'string' &&
    body.task_id.trim()
  ) {
    return { id: body.task_id.trim(), legacy: true };
  }
}

export const normalizeCheckSample = (value?: string): number => {
  const parsed = Math.trunc(Number(value));
  if (!value?.trim() || !Number.isFinite(parsed)) return 10;
  return Math.min(100, Math.max(1, parsed));
};

export const clonePool = (pool: ProxyPool): ProxyPool => ({
  ...pool,
  entries: pool.entries.map((entry) => ({ ...entry })),
});

export const containsMaskedSecret = (value: string): boolean => {
  const values = [value];
  try {
    values.push(decodeURIComponent(value));
  } catch {
    // Keep validating the original value when percent decoding is invalid.
  }
  return values.some((item) => item.includes('********'));
};

export const formatTime = (value?: string): string => {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatDateTime(date);
};

export type PoolFilter = 'all' | 'active' | 'issues';

export function matchesPool(pool: ProxyPool, query: string) {
  // Only search identifying labels. URL templates can include credentials.
  const term = query.trim().toLowerCase();
  return (
    !term ||
    pool.name.toLowerCase().includes(term) ||
    pool.entries.some((entry) => entry.id.toLowerCase().includes(term))
  );
}

export function hasIssues(task?: PoolTask, status?: ProxyPoolStatus, results?: ProxyCheckResult[]) {
  return (
    task?.status === 'failed' ||
    task?.status === 'completed_with_errors' ||
    (task?.progress.failed ?? 0) > 0 ||
    (status?.unhealthy_count ?? 0) > 0 ||
    (status?.check_failed ?? 0) > 0 ||
    Boolean(results?.some((result) => !result.ok))
  );
}

export function updateTaskList(tasks: PoolTask[], task: PoolTask) {
  const previous = tasks.find((item) => item.id === task.id);
  const raw = task.raw ?? previous?.raw;
  const current =
    raw && !raw.results && previous?.raw?.results
      ? {
          ...task,
          raw: {
            ...raw,
            results: previous.raw.results,
            results_truncated: previous.raw.results_truncated,
          },
        }
      : { ...task, raw };
  return [current, ...tasks.filter((item) => item.id !== task.id)];
}
