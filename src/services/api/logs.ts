/**
 * 日志相关 API
 */

import { apiClient } from './client';
import { LOGS_TIMEOUT_MS } from '@/utils/constants';

export interface LogsQuery {
  after?: number;
  limit?: number;
}

export interface LogsResponse {
  lines: string[];
  'line-count': number;
  'latest-timestamp': number;
}

export interface ErrorLogFile {
  name: string;
  size?: number;
  modified?: number;
}

export interface ErrorLogsResponse {
  files?: ErrorLogFile[];
}

export const logsApi = {
  fetchLogs: (params: LogsQuery = {}, signal?: AbortSignal): Promise<LogsResponse> =>
    apiClient.get('/logs', { params, signal, timeout: LOGS_TIMEOUT_MS }),

  clearLogs: (signal?: AbortSignal) => apiClient.delete('/logs', { signal }),

  fetchErrorLogs: (signal?: AbortSignal): Promise<ErrorLogsResponse> =>
    apiClient.get('/request-error-logs', { signal, timeout: LOGS_TIMEOUT_MS }),

  downloadErrorLog: (filename: string, signal?: AbortSignal) =>
    apiClient.getRaw(`/request-error-logs/${encodeURIComponent(filename)}`, {
      responseType: 'blob',
      signal,
      timeout: LOGS_TIMEOUT_MS
    }),

  downloadRequestLogById: (id: string, signal?: AbortSignal) =>
    apiClient.getRaw(`/request-log-by-id/${encodeURIComponent(id)}`, {
      responseType: 'blob',
      signal,
      timeout: LOGS_TIMEOUT_MS
    }),
};
