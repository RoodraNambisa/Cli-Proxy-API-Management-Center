import { apiClient } from './client';
import { LOGS_TIMEOUT_MS } from '@/utils/constants';

export interface LogsQuery {
  after?: number;
  cursor?: string;
  limit?: number;
}

export interface LogsResponse {
  lines: string[];
  'line-count': number;
  'latest-timestamp': number;
  cursor?: string;
  gap?: boolean | number;
  cursor_reset?: boolean;
}

export interface ErrorLogFile {
  name: string;
  size?: number;
  modified?: number;
}

export interface ErrorLogsResponse {
  files?: ErrorLogFile[];
}

export type RequestLogKind = 'request' | 'error';
export type LogPruneKind = 'main' | RequestLogKind | 'all';
export type LogGroup = Exclude<LogPruneKind, 'all'> | 'temporary' | 'other';

export interface LogStatus {
  request_log: boolean;
  request_error_log: boolean;
  commercial_mode: boolean;
  diagnostics_detail_level?: 'safe' | 'full';
  file_logging_enabled: boolean;
  live_logs_enabled: boolean;
  mode: 'off' | 'errors' | 'all';
  retention_days: number;
  max_total_size_mb: number;
  error_max_files: number;
  request_retention_days: number;
  request_max_total_size_mb: number;
  available: boolean;
  directory_missing?: boolean;
  indexing: boolean;
  scanned_at: string;
  total_bytes: number;
  free_bytes?: number;
  groups: Record<LogGroup, { count: number; bytes: number }>;
}

export interface RequestLogQuery {
  kind: RequestLogKind | 'all';
  request_id?: string;
  q?: string;
  model?: string;
  auth_index?: string;
  path?: string;
  status?: number;
  from?: string;
  to?: string;
  cursor?: string;
  limit: number;
}

export interface RequestLogItem {
  id: string;
  request_id: string;
  kind: RequestLogKind;
  timestamp: string;
  bytes: number;
  path?: string;
  status?: number;
  model?: string;
  auth_index?: string;
  indexed: boolean;
}

export interface RequestLogPage {
  items: RequestLogItem[];
  total: number;
  next_cursor?: string;
  indexing: boolean;
  partial?: boolean;
}

export interface RequestLogPart {
  id: string;
  label: string;
  bytes: number;
}

export interface RequestLogDetail {
  item: RequestLogItem;
  parts: RequestLogPart[];
}

export interface RequestLogChunk {
  text: string;
  next_offset?: number;
  truncated: boolean;
  omitted_reason?: string;
}

export interface LogPruneRules {
  kind: LogPruneKind;
  older_than_days: number;
  max_storage_megabytes: number;
  all?: boolean;
}

export interface LogPruneResult {
  matched_files: number;
  matched_bytes: number;
  protected_files: number;
  version: string;
  removed_files?: number;
  removed_bytes?: number;
  failed_files?: number;
}

export const LOG_CHUNK_BYTES = 64 * 1024;
const options = (signal?: AbortSignal) => ({ signal, timeout: LOGS_TIMEOUT_MS });
const download = (url: string, signal?: AbortSignal) =>
  apiClient.getRaw(url, { ...options(signal), responseType: 'blob' });

// Even URL-encoded dot segments can be normalized by the browser.
function segment(value: string) {
  if (!value || value === '.' || value === '..') throw new Error('Invalid log identifier');
  return encodeURIComponent(value);
}

const fileUrl = (id: string) => `/logs/requests/${segment(id)}`;

export const logsApi = {
  fetchLogs: (params: LogsQuery = {}, signal?: AbortSignal): Promise<LogsResponse> =>
    apiClient.get('/logs', { params, ...options(signal) }),

  clearLogs: (signal?: AbortSignal) => apiClient.delete('/logs', { signal }),

  status: (signal?: AbortSignal) => apiClient.get<LogStatus>('/logs/status', options(signal)),

  requests: (params: RequestLogQuery, signal?: AbortSignal) =>
    apiClient.get<RequestLogPage>('/logs/requests', { params, ...options(signal) }),

  request: (id: string, signal?: AbortSignal) =>
    apiClient.get<RequestLogDetail>(fileUrl(id), options(signal)),

  part: (id: string, part: string, offset: number, signal?: AbortSignal) =>
    apiClient.get<RequestLogChunk>(`${fileUrl(id)}/parts/${segment(part)}`, {
      params: { offset, limit: LOG_CHUNK_BYTES },
      ...options(signal),
    }),

  exportRequest: (id: string, signal?: AbortSignal) => download(`${fileUrl(id)}/export`, signal),

  previewPrune: (rules: LogPruneRules, signal?: AbortSignal) =>
    apiClient.post<LogPruneResult>('/logs/prune/preview', rules, options(signal)),

  prune: (rules: LogPruneRules & { version: string }, signal?: AbortSignal) =>
    apiClient.post<LogPruneResult>('/logs/prune', rules, options(signal)),

  fetchErrorLogs: (signal?: AbortSignal): Promise<ErrorLogsResponse> =>
    apiClient.get('/request-error-logs', options(signal)),

  downloadErrorLog: (filename: string, signal?: AbortSignal) =>
    download(`/request-error-logs/${segment(filename)}`, signal),

  downloadRequestLogById: (id: string, signal?: AbortSignal) =>
    download(`/request-log-by-id/${segment(id)}`, signal),
};
