import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { ManagementTaskError } from './taskAdapter';
import {
  assertTaskConnection,
  captureTaskOrigin,
  resolveTaskOrigin,
  matchesTaskOrigin,
  type TaskOrigin,
} from './taskOrigin';
import { assertNotAborted, withRequestSignal } from './requestSignal';
import { staleConnectionError } from './serverIdentity';

const MAX_REFRESH_BINDINGS = 128;

class TaskSession {
  readonly reads = new Map<string, Set<PendingRead>>();
  // Mirror the service refresh-task limit. This index is only a
  // convenience for callers that do not retain an explicit connection.
  private readonly refreshTasks = new Map<string, Set<TaskOrigin>>();
  private bindingCount = 0;
  private legacyOwnerEvicted = false;

  clear() {
    this.reads.clear();
    this.refreshTasks.clear();
    this.bindingCount = 0;
    this.legacyOwnerEvicted = false;
  }

  remember(id: string, connection: ApiClientConnectionSnapshot) {
    const origin = captureTaskOrigin(connection);
    const bindings = this.refreshTasks.get(id) ?? new Set<TaskOrigin>();
    for (const previous of bindings) {
      if (matchesTaskOrigin(previous, connection)) {
        bindings.delete(previous);
        this.bindingCount--;
      }
    }
    // Allocate a distinct binding even when the connection is reused. A
    // terminal read for the previous task can release only its own object.
    bindings.add(origin);
    this.bindingCount++;
    this.refreshTasks.delete(id);
    this.refreshTasks.set(id, bindings);
    while (this.bindingCount > MAX_REFRESH_BINDINGS) {
      // A shared ID must never silently become unambiguous after eviction.
      const oldest = this.refreshTasks.entries().next().value;
      if (!oldest) break;
      const [key, retired] = oldest;
      for (const entry of retired) {
        if ('external' in entry) this.legacyOwnerEvicted = true;
      }
      this.refreshTasks.delete(key);
      this.bindingCount -= retired.size;
    }
  }

  resolve(id: string, connection?: ApiClientConnectionSnapshot) {
    const bindings = this.refreshTasks.get(id);
    const sole = bindings?.size === 1 ? bindings.values().next().value : undefined;
    const scope = connection ?? (sole ? resolveTaskOrigin(sole) : apiClient.captureConnection());
    assertTaskConnection(scope);
    const saved = bindings && [...bindings].find((item) => matchesTaskOrigin(item, scope));
    if (!connection && !saved) {
      if (bindings?.size) throw new ManagementTaskError('invalid_task_response');
      if (scope.generation !== undefined || this.legacyOwnerEvicted) throw staleConnectionError();
    }
    const release = () => {
      if (!bindings || !saved || this.refreshTasks.get(id) !== bindings || !bindings.delete(saved))
        return;
      this.bindingCount--;
      if (!bindings.size) this.refreshTasks.delete(id);
    };
    return { scope, release };
  }
}

const sessions = new WeakMap<AbortSignal, TaskSession>();

export function taskSession() {
  const signal = apiClient.sessionSignal;
  const existing = sessions.get(signal);
  if (existing) return existing;
  const next = new TaskSession();
  if (!signal.aborted) {
    sessions.set(signal, next);
    signal.addEventListener(
      'abort',
      () => {
        next.clear();
        sessions.delete(signal);
      },
      { once: true }
    );
  }
  return next;
}

type PendingRead = {
  connection: ApiClientConnectionSnapshot;
  signal?: AbortSignal;
  request: Promise<unknown>;
};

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
  const pendingReads = taskSession().reads;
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
  const pendingReads = taskSession().reads;
  const reads = pendingReads.get(path) ?? new Set<PendingRead>();
  for (const pending of reads) {
    if (pending.signal === signal && sameTaskConnection(pending.connection, scope)) {
      return pending.request as Promise<T>;
    }
  }

  // The Axios interceptor runs later. Send the exact snapshot used for deduplication.
  const read = (async () => {
    assertTaskConnection(scope);
    assertNotAborted(signal);
    const fetch = (requestSignal?: AbortSignal) =>
      requestSignal
        ? apiClient.getAtConnection<T>(scope, path, { signal: requestSignal })
        : apiClient.getAtConnection<T>(scope, path);
    if (scope.generation === undefined) return fetch(signal);
    return withRequestSignal(apiClient.sessionSignal, signal, fetch);
  })();
  const request = read
    .then((result) => {
      assertNotAborted(signal);
      assertTaskConnection(scope);
      return result;
    })
    .finally(() => {
      reads.delete(pending);
      if (!reads.size && pendingReads.get(path) === reads) pendingReads.delete(path);
    });
  const pending = { connection: scope, signal, request };
  reads.add(pending);
  pendingReads.set(path, reads);
  return request;
}
