import type {
  ProxyBindingStatus,
  ProxyCheckResult,
  ProxyPool,
  ProxyPoolPatch,
  ProxyPoolStatus,
  ProxyHealthCheckConfig,
  ProxyHealthCheckRuntime,
  ProxyHealthEndpointTestResult,
  ProxyCheckTask,
  ProxyRebindResult,
  ProxyRule,
  ProxyRulesConfig,
} from '@/types';
import { apiClient, type ApiClientConnectionSnapshot } from './client';
import type { RegionPagination } from '@/types/proxyRegion';
import type { TaskSnapshot } from './taskAdapter';
import { readTaskSnapshot } from './taskRequests';

type CheckTaskResponse = TaskSnapshot<{ task: ProxyCheckTask }>;

const checkTaskSnapshot = (response: CheckTaskResponse): TaskSnapshot<ProxyCheckTask> =>
  response.task_summary ? { ...response.task, task_summary: response.task_summary } : response.task;

export const proxyPoolsApi = {
  async getHealthCheck(): Promise<{
    config: ProxyHealthCheckConfig;
    runtime?: ProxyHealthCheckRuntime;
  }> {
    const response = await apiClient.get<{
      'proxy-health-check'?: ProxyHealthCheckConfig;
      runtime?: ProxyHealthCheckRuntime;
    }>('/proxy-health-check');
    return {
      config: response['proxy-health-check'] ?? {
        concurrency: 8,
        'endpoint-timeout-seconds': 8,
        'failure-threshold': 1,
        endpoints: [
          {
            name: 'cloudflare',
            url: 'https://cloudflare.com/cdn-cgi/trace',
            mode: 'cloudflare-trace',
          },
        ],
      },
      runtime: response.runtime,
    };
  },

  updateHealthCheck(config: ProxyHealthCheckConfig): Promise<{ status?: string }> {
    return apiClient.patch('/proxy-health-check', config);
  },

  async testHealthEndpoints(): Promise<ProxyHealthEndpointTestResult[]> {
    const response = await apiClient.post<{ results?: ProxyHealthEndpointTestResult[] }>(
      '/proxy-health-check/test',
      {}
    );
    return Array.isArray(response.results) ? response.results : [];
  },
  async getPools(): Promise<ProxyPool[]> {
    const response = await apiClient.get<{ 'proxy-pools'?: ProxyPool[] }>('/proxy-pools');
    return Array.isArray(response?.['proxy-pools']) ? response['proxy-pools'] : [];
  },

  createPool(pool: ProxyPool): Promise<{ status?: string }> {
    return apiClient.post('/proxy-pools', { value: pool });
  },

  updatePool(name: string, patch: ProxyPoolPatch): Promise<{ status?: string }> {
    return apiClient.patch(`/proxy-pools/${encodeURIComponent(name)}`, patch);
  },

  deletePool(name: string): Promise<unknown> {
    return apiClient.delete(`/proxy-pools/${encodeURIComponent(name)}`);
  },

  getPoolStatus(
    name: string,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<ProxyPoolStatus> {
    return apiClient.getAtConnection(connection, `/proxy-pools/${encodeURIComponent(name)}/status`);
  },

  async checkPool(
    name: string,
    sample = 10,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<ProxyCheckResult[]> {
    const response = await apiClient.postAtConnection<{ results?: ProxyCheckResult[] }>(
      connection,
      `/proxy-pools/${encodeURIComponent(name)}/check`,
      { sample }
    );
    return Array.isArray(response?.results) ? response.results : [];
  },

  async createCheckTask(
    name: string,
    sample = 10,
    connection: ApiClientConnectionSnapshot = apiClient.captureConnection()
  ): Promise<TaskSnapshot<ProxyCheckTask>> {
    const response = await apiClient.postAtConnection<CheckTaskResponse>(
      connection,
      `/proxy-pools/${encodeURIComponent(name)}/check-tasks`,
      { sample }
    );
    return checkTaskSnapshot(response);
  },

  async getCheckTasks(
    name: string,
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<TaskSnapshot<ProxyCheckTask>[]> {
    const response = await readTaskSnapshot<{ tasks?: TaskSnapshot<ProxyCheckTask>[] }>(
      `/proxy-pools/${encodeURIComponent(name)}/check-tasks`,
      signal,
      connection
    );
    return Array.isArray(response.tasks) ? response.tasks : [];
  },

  async getCheckTask(
    name: string,
    taskId: string,
    signal?: AbortSignal,
    connection?: ApiClientConnectionSnapshot
  ): Promise<TaskSnapshot<ProxyCheckTask>> {
    const response = await readTaskSnapshot<CheckTaskResponse>(
      `/proxy-pools/${encodeURIComponent(name)}/check-tasks/${encodeURIComponent(taskId)}`,
      signal,
      connection
    );
    return checkTaskSnapshot(response);
  },

  async getRulesConfig(): Promise<ProxyRulesConfig> {
    const response = await apiClient.get<{
      schema_version?: number;
      'proxy-rules'?: ProxyRule[];
    }>('/proxy-rules');
    const rules = Array.isArray(response?.['proxy-rules']) ? response['proxy-rules'] : [];
    const schemaVersion = response?.schema_version === 2 ? 2 : 1;
    return {
      rules,
      schemaVersion,
      legacyTargetsUnsupported:
        schemaVersion < 2 &&
        rules.some((rule) => Array.isArray(rule.targets) && rule.targets.length > 0),
    };
  },

  async getRules(): Promise<ProxyRule[]> {
    return (await this.getRulesConfig()).rules;
  },

  async saveRules(rules: ProxyRule[], schemaVersion?: number): Promise<ProxyRule[]> {
    const response = await apiClient.put<{ 'proxy-rules'?: ProxyRule[] }>('/proxy-rules', {
      ...(schemaVersion === 2 ? { schema_version: 2 } : {}),
      value: rules,
    });
    return Array.isArray(response?.['proxy-rules']) ? response['proxy-rules'] : rules;
  },

  async getBindingsPage(
    connection: ApiClientConnectionSnapshot,
    page: number,
    search: string,
    signal?: AbortSignal
  ) {
    const response = await apiClient.getAtConnection<{
      bindings: ProxyBindingStatus[];
      pagination?: RegionPagination;
      capabilities?: { region_application?: boolean };
    }>(connection, '/proxy-bindings', {
      signal,
      params: { paged: true, page, page_size: 50, search },
    });
    if (response.pagination) return response;
    const query = search.trim().toLowerCase();
    const matches = (response.bindings ?? []).filter(
      (b) =>
        !query ||
        [b.auth_id, b.auth_index, b.name, b.pool, b.entry, b.ip].some((v) =>
          v?.toLowerCase().includes(query)
        )
    );
    const total = matches.length;
    const pages = Math.max(1, Math.ceil(total / 50));
    const actualPage = Math.min(page, pages);
    return {
      bindings: matches.slice((actualPage - 1) * 50, actualPage * 50),
      pagination: { page: actualPage, page_size: 50, total, total_pages: pages },
    };
  },
  async getBindings(): Promise<ProxyBindingStatus[]> {
    const response = await apiClient.get<{ bindings?: ProxyBindingStatus[] }>('/proxy-bindings');
    return Array.isArray(response?.bindings) ? response.bindings : [];
  },

  async rebind(
    request: {
      auth_ids?: string[];
      auth_indexes?: string[];
    },
    connection?: ApiClientConnectionSnapshot
  ): Promise<ProxyRebindResult[]> {
    const response = connection
      ? await apiClient.postAtConnection<{ results?: ProxyRebindResult[] }>(
          connection,
          '/proxy-bindings/rebind',
          request
        )
      : await apiClient.post<{ results?: ProxyRebindResult[] }>('/proxy-bindings/rebind', request);
    return Array.isArray(response?.results) ? response.results : [];
  },
};
