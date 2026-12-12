import { chatGptWebApi } from './chatgptWeb';
import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { historyStorageApi } from './historyStorage';
import { proxyPoolsApi } from './proxyPools';
import {
  ManagementTaskError,
  managementTaskError,
  normalizeManagementTask,
  type ManagementTask,
  type ManagementTaskRef,
  type ManagementTaskRequest,
  type ManagementTaskTarget,
} from './taskAdapter';

export {
  ManagementTaskError,
  managementTaskError,
  normalizeManagementTask,
  type ManagementTask,
  type ManagementTaskRef,
  type ManagementTaskRequest,
  type ManagementTaskStatus,
  type ManagementTaskSummary,
  type ManagementTaskTarget,
} from './taskAdapter';

// Keep the connection outside the public task shape. Two servers may return
// the same ID, and a discarded handle must not retain its connection.
const origins = new WeakMap<ManagementTaskRef, ApiClientConnectionSnapshot>();

function origin(task: ManagementTaskRef, connection?: ApiClientConnectionSnapshot) {
  const scope = connection ?? origins.get(task) ?? apiClient.captureConnection();
  if (!origins.has(task)) origins.set(task, scope);
  return scope;
}

async function snapshot(
  target: ManagementTaskTarget,
  connection: ApiClientConnectionSnapshot,
  request: Promise<unknown>
) {
  try {
    const result = normalizeManagementTask(target, await request);
    if ('id' in target && target.id !== result.id) {
      throw new ManagementTaskError('invalid_task_response');
    }
    if (result.id) origins.set(result, connection);
    return result;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'AbortError' || ('code' in error && error.code === 'ERR_CANCELED'))
    )
      throw error;
    const failure = managementTaskError(target, error);
    if (failure.activeTask) origins.set(failure.activeTask, connection);
    throw failure;
  }
}

// One read per call. The page owns the polling interval and lifecycle.
export const managementTasksApi = {
  submit(
    request: ManagementTaskRequest,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<ManagementTask> {
    switch (request.kind) {
      case 'account_info_refresh':
        return snapshot(
          request,
          connection,
          chatGptWebApi.startAccountInfoRefreshTask(
            request.names,
            request.force ?? false,
            connection
          )
        );
      case 'proxy_pool_check':
        return snapshot(
          request,
          connection,
          proxyPoolsApi.createCheckTask(request.pool, request.sample, connection)
        );
      case 'usage_prune':
        return snapshot(
          request,
          connection,
          historyStorageApi.pruneUsage(
            {
              older_than_days: request.older_than_days,
              max_storage_megabytes: request.max_storage_megabytes,
            },
            connection
          )
        );
    }
  },

  async get(
    task: ManagementTaskRef,
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<ManagementTask> {
    if (!task.id) throw new ManagementTaskError('invalid_task_response');
    const scope = origin(task, connection);
    switch (task.kind) {
      case 'account_info_refresh':
        return snapshot(
          task,
          scope,
          chatGptWebApi.getAccountInfoRefreshTask(task.id, signal, scope)
        );
      case 'proxy_pool_check':
        return snapshot(task, scope, proxyPoolsApi.getCheckTask(task.pool, task.id, signal, scope));
      case 'usage_prune':
        return snapshot(task, scope, historyStorageApi.getUsagePruneTask(task.id, signal, scope));
    }
  },

  async cancel(
    task: ManagementTaskRef & { cancelable?: boolean },
    connection?: ApiClientConnectionSnapshot
  ): Promise<ManagementTask> {
    if (!task.id || task.kind !== 'account_info_refresh' || task.cancelable === false) {
      throw new ManagementTaskError('task_not_cancelable');
    }
    const scope = origin(task, connection);
    return snapshot(
      task,
      scope,
      chatGptWebApi.cancelAccountInfoRefreshTask(task.id, { followCanceling: true }, scope)
    );
  },
};
