import { isTaskUnavailable } from '@/utils/managementError';
import { strongConfigETag, type ConfigWriteVersion } from './configVersion';
import type {
  ChatGptWebAccountInfoConfig,
  ChatGptWebAccountInfoConfigPatch,
  ChatGptWebAccountInfoDiagnosticsSnapshot,
  ChatGptWebAccountInfoRawQuotaSnapshot,
  ChatGptWebAccountInfoRefreshTask,
  ChatGptWebAccountInfoSnapshot,
  ChatGptWebAutoDeleteDeadStats,
  ChatGptWebImportConfig,
  ChatGptWebImportConfigPatch,
  ChatGptWebImportSnapshot,
  ChatGptWebImageTask,
  ChatGptWebImageTaskCancelResult,
  ChatGptWebImageTaskListSnapshot,
  ChatGptWebLoginTask,
  ChatGptWebLoginProxyConfig,
  ChatGptWebLoginProxyConfigPatch,
  ChatGptWebMutationTask,
  ChatGptWebReloginResponse,
  ChatGptWebRoutingDiagnosticsSnapshot,
  ChatGptWebSentinelConfig,
  ChatGptWebSentinelConfigPatch,
  ChatGptWebSentinelSnapshot,
  ChatGptWebUsageConfig,
  ChatGptWebUsageSnapshot,
} from '@/types';
import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { AUTH_FILE_UPLOAD_TIMEOUT_MS } from '@/utils/constants';
import { ManagementTaskError, normalizeManagementTask, type TaskSnapshot } from './taskAdapter';
import { invalidateTaskReads, readTaskSnapshot, taskSession } from './taskRequests';
import { assertTaskConnection } from './taskOrigin';

const CHATGPT_WEB_RELOGIN_TIMEOUT_MS = 2 * 60 * 1000;

type RefreshSnapshot = TaskSnapshot<ChatGptWebAccountInfoRefreshTask>;

export function accountInfoRefreshSummary(task: RefreshSnapshot, expectedId?: string) {
  const summary = normalizeManagementTask({ kind: 'account_info_refresh' }, task);
  if (expectedId !== undefined && summary.id !== expectedId) {
    throw new ManagementTaskError('invalid_task_response');
  }
  return summary;
}

async function accountInfoTaskRequest(
  id: string,
  connection: ApiClientConnectionSnapshot | undefined,
  options: { signal?: AbortSignal; cancel?: boolean; followCanceling?: boolean }
): Promise<RefreshSnapshot> {
  const path = `/chatgpt-web/account-info/refresh-tasks/${encodeURIComponent(id)}`;
  const { scope, release } = taskSession().resolve(id, connection);
  try {
    const task = options.cancel
      ? await apiClient.deleteAtConnection<RefreshSnapshot>(scope, path)
      : await readTaskSnapshot<RefreshSnapshot>(path, options.signal, scope);
    assertTaskConnection(scope);
    const summary = accountInfoRefreshSummary(task, id);
    if (
      summary.terminal ||
      (options.cancel && options.followCanceling === false && summary.status === 'canceling')
    ) {
      release();
    }
    return task;
  } catch (error) {
    if (isTaskUnavailable(error)) release();
    throw error;
  } finally {
    // Even a lost DELETE response may mean the server accepted cancellation.
    if (options.cancel) invalidateTaskReads(path, scope);
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const finiteNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

const recordArray = <T>(value: unknown): T[] =>
  Array.isArray(value)
    ? (value.filter(
        (entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry)
      ) as T[])
    : [];

const stringValue = (value: unknown): string =>
  typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);

const nullableStringValue = (value: unknown): string | null => {
  const normalized = stringValue(value);
  return normalized || null;
};

const normalizeImageTask = (value: unknown): ChatGptWebImageTask | null => {
  const source = asRecord(value);
  const id = stringValue(source.id);
  if (!id) return null;
  return {
    id,
    status: stringValue(source.status),
    stage: stringValue(source.stage),
    started_at: stringValue(source.started_at),
    duration_milliseconds: finiteNumber(source.duration_milliseconds),
    last_progress_at: stringValue(source.last_progress_at),
    last_progress_age_milliseconds: finiteNumber(source.last_progress_age_milliseconds),
    last_poll_completed_at: nullableStringValue(source.last_poll_completed_at),
    polls_in_flight: finiteNumber(source.polls_in_flight),
    bootstrap_attempt:
      source.bootstrap_attempt === undefined ? undefined : finiteNumber(source.bootstrap_attempt),
    bootstrap_max_attempts:
      source.bootstrap_max_attempts === undefined
        ? undefined
        : finiteNumber(source.bootstrap_max_attempts),
    credential_fingerprint: stringValue(source.credential_fingerprint),
    canceling: source.canceling === true,
    cancellation_requested_at: nullableStringValue(source.cancellation_requested_at),
    over_15_minutes: source.over_15_minutes === true,
  };
};

export const normalizeImageTaskListSnapshot = (value: unknown): ChatGptWebImageTaskListSnapshot => {
  const source = asRecord(value);
  return {
    collected_at: stringValue(source.collected_at),
    active: finiteNumber(source.active),
    canceling: finiteNumber(source.canceling),
    active_over_15_minutes: finiteNumber(source.active_over_15_minutes),
    registry_capacity: finiteNumber(source.registry_capacity),
    tasks: Array.isArray(source.tasks)
      ? source.tasks
          .map(normalizeImageTask)
          .filter((task): task is ChatGptWebImageTask => task !== null)
      : [],
  };
};

const normalizeAccountInfoDiagnostics = (
  value: unknown
): ChatGptWebAccountInfoDiagnosticsSnapshot => {
  const source = asRecord(value);
  return {
    enabled: source.enabled === true,
    capacity: finiteNumber(source.capacity),
    unique_count: finiteNumber(source.unique_count),
    total_count: finiteNumber(source.total_count),
    evicted_count: finiteNumber(source.evicted_count),
    records: recordArray(source.records),
  };
};

const normalizeAccountInfoRawQuota = (value: unknown): ChatGptWebAccountInfoRawQuotaSnapshot => {
  const source = asRecord(value);
  return {
    enabled: source.enabled === true,
    capacity: finiteNumber(source.capacity),
    max_bytes: finiteNumber(source.max_bytes),
    total_bytes: finiteNumber(source.total_bytes),
    evicted_count: finiteNumber(source.evicted_count),
    records: recordArray(source.records),
  };
};

export const chatGptWebApi = {
  async getImageTasks(
    signal?: AbortSignal,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<ChatGptWebImageTaskListSnapshot> {
    const path = '/chatgpt-web/image-tasks';
    const response = signal
      ? await apiClient.getAtConnection(connection, path, { signal })
      : await apiClient.getAtConnection(connection, path);
    return normalizeImageTaskListSnapshot(response);
  },

  async cancelImageTask(
    id: string,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<ChatGptWebImageTaskCancelResult> {
    const response = await apiClient.deleteAtConnection(
      connection,
      `/chatgpt-web/image-tasks/${encodeURIComponent(id)}`
    );
    const source = asRecord(response);
    const taskId = stringValue(source.id) || id;
    const status = stringValue(source.status);
    if (taskId !== id || (status !== 'canceling' && status !== 'already_canceled')) {
      throw new ManagementTaskError('invalid_task_response');
    }
    return { id: taskId, status };
  },

  getAutoDeleteDeadStats(signal?: AbortSignal): Promise<ChatGptWebAutoDeleteDeadStats> {
    return signal
      ? apiClient.get('/chatgpt-web/auto-delete-dead/stats', { signal })
      : apiClient.get('/chatgpt-web/auto-delete-dead/stats');
  },

  startLoginTask(file: File, targetName?: string): Promise<ChatGptWebLoginTask> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    if (targetName?.trim()) formData.append('name', targetName.trim());
    return apiClient.postForm('/chatgpt-web/login-tasks', formData);
  },

  startLoginTaskText(accountText: string, targetName?: string): Promise<ChatGptWebLoginTask> {
    const name = targetName?.trim();
    return apiClient.post('/chatgpt-web/login-tasks', accountText, {
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      ...(name ? { params: { name } } : {}),
    });
  },

  getLoginTask(id: string, signal?: AbortSignal): Promise<ChatGptWebLoginTask> {
    const path = `/chatgpt-web/login-tasks/${encodeURIComponent(id)}`;
    return signal ? apiClient.get(path, { signal }) : apiClient.get(path);
  },

  cancelLoginTask(id: string): Promise<ChatGptWebLoginTask> {
    return apiClient.delete(`/chatgpt-web/login-tasks/${encodeURIComponent(id)}`);
  },

  getLoginProxy(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebLoginProxyConfig> {
    if (connection)
      return apiClient.getAtConnection(connection, '/chatgpt-web/login-proxy', { signal });
    return apiClient.get('/chatgpt-web/login-proxy');
  },

  putLoginProxy(config: ChatGptWebLoginProxyConfig): Promise<unknown> {
    return apiClient.put('/chatgpt-web/login-proxy', config);
  },

  patchLoginProxy(
    config: ChatGptWebLoginProxyConfigPatch,
    version?: ConfigWriteVersion
  ): Promise<unknown> {
    return version
      ? version.write('PATCH', '/chatgpt-web/login-proxy', config)
      : apiClient.patch('/chatgpt-web/login-proxy', config);
  },

  startImportTask(files: File[], targetNames?: string[]): Promise<ChatGptWebMutationTask> {
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file, file.name));
    if (targetNames) {
      targetNames.forEach((name) => formData.append('names', name.trim()));
    }
    return apiClient.postForm('/chatgpt-web/import-tasks', formData, {
      timeout: AUTH_FILE_UPLOAD_TIMEOUT_MS,
    });
  },

  getImportTask(id: string, signal?: AbortSignal): Promise<ChatGptWebMutationTask> {
    const path = `/chatgpt-web/import-tasks/${encodeURIComponent(id)}`;
    return signal ? apiClient.get(path, { signal }) : apiClient.get(path);
  },

  cancelImportTask(id: string): Promise<ChatGptWebMutationTask> {
    return apiClient.delete(`/chatgpt-web/import-tasks/${encodeURIComponent(id)}`);
  },

  startConversionTask(
    names: string[],
    revisions?: Record<string, string>
  ): Promise<ChatGptWebMutationTask> {
    return apiClient.post('/chatgpt-web/conversion-tasks', {
      names,
      ...(revisions ? { credential_revisions: revisions } : {}),
      target_provider: 'chatgpt-web',
      mode: 'copy',
      validate: true,
    });
  },

  getConversionTask(id: string, signal?: AbortSignal): Promise<ChatGptWebMutationTask> {
    const path = `/chatgpt-web/conversion-tasks/${encodeURIComponent(id)}`;
    return signal ? apiClient.get(path, { signal }) : apiClient.get(path);
  },

  cancelConversionTask(id: string): Promise<ChatGptWebMutationTask> {
    return apiClient.delete(`/chatgpt-web/conversion-tasks/${encodeURIComponent(id)}`);
  },

  getImport(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebImportSnapshot> {
    if (connection) return apiClient.getAtConnection(connection, '/chatgpt-web/import', { signal });
    return apiClient.get('/chatgpt-web/import');
  },

  putImport(config: ChatGptWebImportConfig): Promise<unknown> {
    return apiClient.put('/chatgpt-web/import', config);
  },

  patchImport(config: ChatGptWebImportConfigPatch, version?: ConfigWriteVersion): Promise<unknown> {
    return version
      ? version.write('PATCH', '/chatgpt-web/import', config)
      : apiClient.patch('/chatgpt-web/import', config);
  },

  relogin(name: string, revision?: string): Promise<ChatGptWebReloginResponse> {
    return apiClient.post(
      `/chatgpt-web/auth-files/${encodeURIComponent(name)}/relogin`,
      undefined,
      {
        timeout: CHATGPT_WEB_RELOGIN_TIMEOUT_MS,
        ...(revision === undefined ? {} : { headers: { 'X-CPA-Credential-Revision': revision } }),
      }
    );
  },

  getAccountInfo(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebAccountInfoSnapshot> {
    if (connection) {
      return signal
        ? apiClient.getAtConnection(connection, '/chatgpt-web/account-info', { signal })
        : apiClient.getAtConnection(connection, '/chatgpt-web/account-info');
    }
    return signal
      ? apiClient.get('/chatgpt-web/account-info', { signal })
      : apiClient.get('/chatgpt-web/account-info');
  },

  getRoutingDiagnostics(
    provider: string,
    model: string,
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebRoutingDiagnosticsSnapshot> {
    const options = { params: { provider, model }, ...(signal ? { signal } : {}) };
    return connection
      ? apiClient.getAtConnection(connection, '/routing/diagnostics', options)
      : apiClient.get('/routing/diagnostics', options);
  },

  putAccountInfo(config: ChatGptWebAccountInfoConfig): Promise<unknown> {
    return apiClient.put('/chatgpt-web/account-info', config);
  },

  patchAccountInfo(
    config: ChatGptWebAccountInfoConfigPatch,
    connection?: ApiClientConnectionSnapshot,
    version?: ConfigWriteVersion
  ): Promise<unknown> {
    if (version) return version.write('PATCH', '/chatgpt-web/account-info', config);
    return connection
      ? apiClient.patchAtConnection(connection, '/chatgpt-web/account-info', config)
      : apiClient.patch('/chatgpt-web/account-info', config);
  },

  async getAccountInfoDiagnostics(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebAccountInfoDiagnosticsSnapshot> {
    const path = '/chatgpt-web/account-info/diagnostics';
    let response: unknown;
    if (connection) {
      response = signal
        ? apiClient.getAtConnection(connection, path, { signal })
        : apiClient.getAtConnection(connection, path);
    } else {
      response = signal ? apiClient.get(path, { signal }) : apiClient.get(path);
    }
    return normalizeAccountInfoDiagnostics(await response);
  },

  async clearAccountInfoDiagnostics(
    connection?: ApiClientConnectionSnapshot
  ): Promise<ChatGptWebAccountInfoDiagnosticsSnapshot> {
    const path = '/chatgpt-web/account-info/diagnostics';
    const response = connection
      ? await apiClient.deleteAtConnection(connection, path)
      : await apiClient.delete(path);
    return normalizeAccountInfoDiagnostics(response);
  },

  async getAccountInfoRawQuotaResponses(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebAccountInfoRawQuotaSnapshot> {
    const path = '/chatgpt-web/account-info/raw-quota-responses';
    let response: unknown;
    if (connection) {
      response = signal
        ? apiClient.getAtConnection(connection, path, { signal })
        : apiClient.getAtConnection(connection, path);
    } else {
      response = signal ? apiClient.get(path, { signal }) : apiClient.get(path);
    }
    return normalizeAccountInfoRawQuota(await response);
  },

  async clearAccountInfoRawQuotaResponses(
    connection?: ApiClientConnectionSnapshot
  ): Promise<ChatGptWebAccountInfoRawQuotaSnapshot> {
    const path = '/chatgpt-web/account-info/raw-quota-responses';
    const response = connection
      ? await apiClient.deleteAtConnection(connection, path)
      : await apiClient.delete(path);
    return normalizeAccountInfoRawQuota(response);
  },

  startAccountInfoRefreshTask(
    names: string[],
    force: boolean,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection(),
    revisions?: Record<string, string>
  ): Promise<RefreshSnapshot> {
    const owner = taskSession();
    return apiClient
      .postAtConnection<RefreshSnapshot>(connection, '/chatgpt-web/account-info/refresh-tasks', {
        names,
        force,
        ...(revisions ? { credential_revisions: revisions } : {}),
      })
      .then((task) => {
        assertTaskConnection(connection);
        const { id, terminal } = accountInfoRefreshSummary(task);
        if (!terminal) owner.remember(id, connection);
        return task;
      });
  },

  getAccountInfoRefreshTask(
    id: string,
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<RefreshSnapshot> {
    return accountInfoTaskRequest(id, connection, { signal });
  },

  cancelAccountInfoRefreshTask(
    id: string,
    options?: { followCanceling?: boolean },
    connection?: ApiClientConnectionSnapshot
  ): Promise<RefreshSnapshot> {
    return accountInfoTaskRequest(id, connection, {
      cancel: true,
      followCanceling: options?.followCanceling,
    });
  },

  getSentinel(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebSentinelSnapshot> {
    if (connection)
      return apiClient.getAtConnection(connection, '/chatgpt-web/sentinel', { signal });
    return apiClient.get('/chatgpt-web/sentinel');
  },

  async getSentinelSolver(
    signal?: AbortSignal
  ): Promise<import('@/types/sentinelCompute').SentinelSolverSnapshot> {
    const response = await apiClient.getRaw('/sentinel-solver', { signal });
    return { ...response.data, etag: strongConfigETag(response.headers) };
  },
  async patchSentinelSolver(
    config: Partial<import('@/types/sentinelCompute').SentinelSolverConfig>,
    etag?: string,
    signal?: AbortSignal
  ): Promise<string | undefined> {
    const response = await apiClient.requestRaw({
      url: '/sentinel-solver',
      method: 'PATCH',
      data: config,
      headers: etag ? { 'If-Match': etag } : undefined,
      signal,
    });
    return strongConfigETag(response.headers);
  },
  testSentinelNode(node: import('@/types/sentinelCompute').SentinelNode): Promise<unknown> {
    return apiClient.post('/sentinel-solver/test-node', node);
  },

  putSentinel(config: ChatGptWebSentinelConfig): Promise<unknown> {
    return apiClient.put('/chatgpt-web/sentinel', config);
  },

  patchSentinel(
    config: ChatGptWebSentinelConfigPatch,
    version?: ConfigWriteVersion
  ): Promise<unknown> {
    return version
      ? version.write('PATCH', '/chatgpt-web/sentinel', config)
      : apiClient.patch('/chatgpt-web/sentinel', config);
  },

  getUsageCache(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<ChatGptWebUsageSnapshot> {
    if (connection)
      return apiClient.getAtConnection(connection, '/chatgpt-web/usage-cache', { signal });
    return apiClient.get('/chatgpt-web/usage-cache');
  },

  putUsageCache(config: ChatGptWebUsageConfig): Promise<unknown> {
    return apiClient.put('/chatgpt-web/usage-cache', config);
  },

  patchUsageCache(config: ChatGptWebUsageConfig, version?: ConfigWriteVersion): Promise<unknown> {
    return version
      ? version.write('PATCH', '/chatgpt-web/usage-cache', config)
      : apiClient.patch('/chatgpt-web/usage-cache', config);
  },
};
