/**
 * Axios API 客户端
 * 替代原项目 src/core/api-client.js
 */

import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import type { ApiClientConfig, ApiError } from '@/types';
import {
  BUILD_DATE_HEADER_KEYS,
  COMMIT_HEADER_KEYS,
  REQUEST_TIMEOUT_MS,
  VERSION_HEADER_KEYS,
} from '@/utils/constants';
import { MANAGEMENT_IP_BANNED, managementBanMessage } from './managementAccess';
import { computeApiUrl } from '@/utils/connection';
import {
  EXPECTED_SERVER_ID_HEADER,
  SERVER_ID_HEADER,
  ServerIdentityBinding,
  instanceMismatchError,
  normalizeServerId,
  readConflictBlob,
  staleConnectionError,
} from './serverIdentity';

export type ApiClientConnectionSnapshot = Readonly<{
  apiBase: string;
  managementKey: string;
  timeout: number;
  generation?: number;
  serverId?: string;
}>;

type ScopedAxiosRequestConfig = AxiosRequestConfig & {
  __apiClientConnection?: ApiClientConnectionSnapshot;
};

class ApiClient {
  private instance: AxiosInstance;
  private apiBase: string = '';
  private managementKey: string = '';
  private generation = 0;
  private identity = new ServerIdentityBinding();
  private disconnected = false;

  constructor() {
    this.instance = axios.create({
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.setupInterceptors();
  }

  /**
   * 设置 API 配置
   */
  setConfig(config: ApiClientConfig, session?: { expectedServerId?: string | null }): void {
    const base = computeApiUrl(config.apiBase, config.managementAccessPath);
    if (session || base !== this.apiBase || config.managementKey !== this.managementKey) {
      this.identity.streams.abort();
      this.generation += 1;
      this.identity = new ServerIdentityBinding(session?.expectedServerId);
    }
    this.apiBase = base;
    this.managementKey = config.managementKey;
    this.disconnected = false;

    if (config.timeout) {
      this.instance.defaults.timeout = config.timeout;
    } else {
      this.instance.defaults.timeout = REQUEST_TIMEOUT_MS;
    }
  }

  private readHeader(headers: Record<string, unknown> | undefined, keys: string[]): string | null {
    if (!headers) return null;

    const normalizeValue = (value: unknown): string | null => {
      if (value === undefined || value === null) return null;
      if (Array.isArray(value)) {
        const first = value.find(
          (entry) => entry !== undefined && entry !== null && String(entry).trim()
        );
        return first !== undefined ? String(first) : null;
      }
      const text = String(value);
      return text ? text : null;
    };

    const headerGetter = (headers as { get?: (name: string) => unknown }).get;
    if (typeof headerGetter === 'function') {
      for (const key of keys) {
        const match = normalizeValue(headerGetter.call(headers, key));
        if (match) return match;
      }
    }

    const entries =
      typeof (headers as { entries?: () => Iterable<[string, unknown]> }).entries === 'function'
        ? Array.from((headers as { entries: () => Iterable<[string, unknown]> }).entries())
        : Object.entries(headers);

    const normalized = Object.fromEntries(
      entries.map(([key, value]) => [String(key).toLowerCase(), value])
    );
    for (const key of keys) {
      const match = normalizeValue(normalized[key.toLowerCase()]);
      if (match) return match;
    }
    return null;
  }

  disconnect(): void {
    this.setConfig({ apiBase: '', managementKey: '' }, {});
    this.disconnected = true;
  }

  serverIdentity() {
    return this.identity.snapshot();
  }

  private connectionIsCurrent(connection: ApiClientConnectionSnapshot): boolean {
    return (
      connection.apiBase === this.apiBase &&
      connection.managementKey === this.managementKey &&
      (connection.generation === undefined || connection.generation === this.generation)
    );
  }

  // A retired credential cannot authorize a queued request, even across an
  // A -> B -> A switch. Preserve independent, legacy unbound task handles.
  private checkConnection(connection: ApiClientConnectionSnapshot) {
    if (this.disconnected) throw staleConnectionError();
    if (!this.connectionIsCurrent(connection)) {
      if (
        connection.apiBase === this.apiBase ||
        (connection.generation !== undefined && (connection.managementKey || connection.serverId))
      ) {
        throw staleConnectionError();
      }
      return false;
    }
    this.identity.assertUsable();
    if (connection.serverId && this.serverIdentity().serverId !== connection.serverId) {
      throw staleConnectionError();
    }
    return true;
  }

  expectedServerId(connection: ApiClientConnectionSnapshot) {
    return this.checkConnection(connection)
      ? this.serverIdentity().serverId
      : normalizeServerId(connection.serverId);
  }

  streamSignal(connection: ApiClientConnectionSnapshot): AbortSignal | undefined {
    return this.checkConnection(connection) ? this.identity.streams.signal : undefined;
  }

  // Axios and the live log stream share the same response checks. Do this
  // before returning data, advancing an ETag or publishing a build version.
  verifyResponse(
    connection: ApiClientConnectionSnapshot,
    headers: unknown,
    status: number,
    data?: unknown,
    url?: string
  ): boolean {
    const header = this.readHeader(headers as Record<string, unknown>, [SERVER_ID_HEADER]);
    if (!this.checkConnection(connection)) {
      const id = normalizeServerId(header);
      if (id && connection.serverId && id !== connection.serverId) throw instanceMismatchError();
      return false;
    }
    const identityEndpoint = url?.split(/[?#]/, 1)[0] === '/server/server-id';
    this.identity.observe(header, status, data, identityEndpoint);
    return true;
  }

  /**
   * 设置请求/响应拦截器
   */
  private setupInterceptors(): void {
    // 请求拦截器
    this.instance.interceptors.request.use(
      (config) => {
        const scopedConfig = config as ScopedAxiosRequestConfig;
        const connection = scopedConfig.__apiClientConnection ?? this.captureConnection();
        scopedConfig.__apiClientConnection = connection;
        const expected = this.expectedServerId(connection);
        const target = (config.url ?? '').trim();
        if (
          /^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i.test(target) ||
          /(?:^|[\\/])(?:\.|%2e){2}(?:[\\/]|$)/i.test(target.split(/[?#]/, 1)[0])
        ) {
          throw staleConnectionError();
        }
        config.baseURL = connection.apiBase;
        config.timeout = connection.timeout;
        if (config.url) {
          // Normalize deprecated Gemini endpoint to the current path.
          config.url = config.url.replace(/\/generative-language-api-key\b/g, '/gemini-api-key');
        }

        // 添加认证头
        config.headers.delete('X-Management-Key');
        if (connection.managementKey) {
          config.headers.set('Authorization', `Bearer ${connection.managementKey}`, true);
        } else {
          config.headers.delete('Authorization');
        }
        if (expected) config.headers.set(EXPECTED_SERVER_ID_HEADER, expected, true);
        else config.headers.delete(EXPECTED_SERVER_ID_HEADER);

        return config;
      },
      (error) => Promise.reject(this.handleError(error))
    );

    // 响应拦截器
    this.instance.interceptors.response.use(
      (response) => {
        const connection = (response.config as ScopedAxiosRequestConfig).__apiClientConnection;
        if (
          !connection ||
          !this.verifyResponse(
            connection,
            response.headers,
            response.status,
            response.data,
            response.config.url
          ) ||
          response.status < 200 ||
          response.status >= 300
        ) {
          return response;
        }
        const headers = response.headers as Record<string, string | undefined>;
        const version = this.readHeader(headers, VERSION_HEADER_KEYS);
        const commit = this.readHeader(headers, COMMIT_HEADER_KEYS);
        const buildDate = this.readHeader(headers, BUILD_DATE_HEADER_KEYS);

        // 触发版本更新事件（后续通过 store 处理）
        if (version || commit || buildDate) {
          window.dispatchEvent(
            new CustomEvent('server-version-update', {
              detail: {
                version: version || null,
                commit: commit || null,
                buildDate: buildDate || null,
              },
            })
          );
        }

        return response;
      },
      async (error: unknown) => {
        const response = axios.isAxiosError(error) ? error.response : undefined;
        const body = response?.data;
        const conflict =
          response?.status === 409 && typeof Blob !== 'undefined' && body instanceof Blob
            ? await readConflictBlob(body)
            : undefined;
        // Verify against the captured connection after any asynchronous read.
        throw this.handleError(error, conflict);
      }
    );
  }

  captureConnection(): ApiClientConnectionSnapshot {
    const timeout = Number(this.instance.defaults.timeout);
    return {
      apiBase: this.apiBase,
      managementKey: this.managementKey,
      generation: this.generation,
      serverId: this.serverIdentity().serverId ?? undefined,
      timeout: Number.isFinite(timeout) && timeout > 0 ? timeout : REQUEST_TIMEOUT_MS,
    };
  }

  private scopedConfig(
    connection: ApiClientConnectionSnapshot,
    config?: AxiosRequestConfig
  ): ScopedAxiosRequestConfig {
    return {
      ...(config ?? {}),
      __apiClientConnection: {
        ...connection,
        timeout: config?.timeout ?? connection.timeout,
        generation:
          connection.generation ??
          (this.connectionIsCurrent(connection) ? this.generation : undefined),
      },
    };
  }

  /**
   * 错误处理
   */
  private handleError(error: unknown, conflictBody?: string): ApiError {
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      value !== null && typeof value === 'object';

    if (error instanceof Error && (error.name === 'ApiError' || error.name === 'AbortError'))
      return error;
    if (axios.isAxiosError(error)) {
      const config = (error.config ?? error.response?.config) as
        | ScopedAxiosRequestConfig
        | undefined;
      const connection = config?.__apiClientConnection;
      const current =
        connection &&
        this.verifyResponse(
          connection,
          error.response?.headers,
          error.response?.status ?? 0,
          conflictBody ?? error.response?.data,
          config?.url
        );
      const responseData: unknown = error.response?.data;
      const responseRecord = isRecord(responseData) ? responseData : null;
      const errorValue = responseRecord?.error;
      const message =
        typeof errorValue === 'string'
          ? errorValue
          : isRecord(errorValue) && typeof errorValue.message === 'string'
            ? errorValue.message
            : typeof responseRecord?.message === 'string'
              ? responseRecord.message
              : error.message || 'Request failed';
      const ban = error.response?.status === 403 && managementBanMessage(responseRecord);
      const apiError = new Error(ban || message) as ApiError;
      apiError.name = 'ApiError';
      apiError.status = error.response?.status;
      apiError.code = ban ? MANAGEMENT_IP_BANNED : error.code;
      apiError.details = responseData;
      apiError.data = responseData;

      // 401 未授权 - 触发登出事件
      if (error.response?.status === 401 && current) {
        window.dispatchEvent(new Event('unauthorized'));
      }

      return apiError;
    }

    const fallbackMessage =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Unknown error occurred';
    const fallback = new Error(fallbackMessage) as ApiError;
    fallback.name = 'ApiError';
    return fallback;
  }

  /**
   * GET 请求
   */
  async get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.get<T>(
      url,
      this.scopedConfig(this.captureConnection(), config)
    );
    return response.data;
  }

  async getAtConnection<T = unknown>(
    connection: ApiClientConnectionSnapshot,
    url: string,
    config?: AxiosRequestConfig
  ): Promise<T> {
    const response = await this.instance.get<T>(url, this.scopedConfig(connection, config));
    return response.data;
  }

  /**
   * POST 请求
   */
  async post<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.post<T>(
      url,
      data,
      this.scopedConfig(this.captureConnection(), config)
    );
    return response.data;
  }

  async postAtConnection<T = unknown>(
    connection: ApiClientConnectionSnapshot,
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig
  ): Promise<T> {
    const response = await this.instance.post<T>(url, data, this.scopedConfig(connection, config));
    return response.data;
  }

  /**
   * PUT 请求
   */
  async put<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.put<T>(
      url,
      data,
      this.scopedConfig(this.captureConnection(), config)
    );
    return response.data;
  }

  async putAtConnection<T = unknown>(
    connection: ApiClientConnectionSnapshot,
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig
  ): Promise<T> {
    const response = await this.instance.put<T>(url, data, this.scopedConfig(connection, config));
    return response.data;
  }

  /**
   * PATCH 请求
   */
  async patch<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.patch<T>(
      url,
      data,
      this.scopedConfig(this.captureConnection(), config)
    );
    return response.data;
  }

  async patchAtConnection<T = unknown>(
    connection: ApiClientConnectionSnapshot,
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig
  ): Promise<T> {
    const response = await this.instance.patch<T>(url, data, this.scopedConfig(connection, config));
    return response.data;
  }

  /**
   * DELETE 请求
   */
  async delete<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.delete<T>(
      url,
      this.scopedConfig(this.captureConnection(), config)
    );
    return response.data;
  }

  async deleteAtConnection<T = unknown>(
    connection: ApiClientConnectionSnapshot,
    url: string,
    config?: AxiosRequestConfig
  ): Promise<T> {
    const response = await this.instance.delete<T>(url, this.scopedConfig(connection, config));
    return response.data;
  }

  /**
   * 获取原始响应（用于下载等场景）
   */
  async getRaw(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse> {
    return this.instance.get(url, this.scopedConfig(this.captureConnection(), config));
  }

  /**
   * 发送 FormData
   */
  async postForm<T = unknown>(
    url: string,
    formData: FormData,
    config?: AxiosRequestConfig
  ): Promise<T> {
    const response = await this.instance.post<T>(
      url,
      formData,
      this.scopedConfig(this.captureConnection(), {
        ...config,
        headers: {
          ...(config?.headers || {}),
          'Content-Type': 'multipart/form-data',
        },
      })
    );
    return response.data;
  }

  /**
   * 保留对 axios.request 的访问，便于下载等场景
   */
  async requestRawAtConnection(
    connection: ApiClientConnectionSnapshot,
    config: AxiosRequestConfig
  ): Promise<AxiosResponse> {
    return this.instance.request(this.scopedConfig(connection, config));
  }

  async requestRaw(config: AxiosRequestConfig): Promise<AxiosResponse> {
    return this.instance.request(this.scopedConfig(this.captureConnection(), config));
  }
}

// 导出单例
export const apiClient = new ApiClient();
