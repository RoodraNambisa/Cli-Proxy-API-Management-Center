import { codexRenewal } from './codexPlans';
import { type ApiClientConnectionSnapshot, apiClient } from '../client';
import type {
  AuthFilesListParams,
  AuthFileStatusResponse,
  AuthFileFieldsPatch,
  AuthFileFieldsPatchResponse,
  AuthFileFieldsBatchResult,
  AuthFileFieldsBatchResponse,
  AuthFileBatchUploadResult,
  AuthFileBatchFailure,
  AuthFileDependencyAction,
  AuthFileBatchDeleteResult,
  AuthFileBatchDeleteResponse,
  AuthFileRestoreResult,
  AuthFileArchiveResult,
  AuthCooldownClearAllResult,
  AuthCooldownClearAllResponse,
  AuthCooldownClearSelectedRequest,
  AuthCooldownClearSelectedResult,
  AuthCooldownClearSelectedResponse,
} from './types';
import { dedupeAuthFilesResponse, authFilesListQuery } from './list';
import type { AuthFilesResponse } from '@/types/authFile';
import {
  serializeAuthFileFields,
  normalizeRequestedAuthFileNames,
  normalizeAuthFileFieldsBatchResponse,
  uploadAuthFilesRequest,
  normalizeBatchDeleteResponse,
  normalizeAuthCooldownClearAllResponse,
  normalizeAuthCooldownClearSelectedResponse,
} from './batch';
import { AUTH_FILE_BATCH_UPDATE_TIMEOUT_MS } from '@/utils/constants';
import { mapWithConcurrency } from '@/utils/concurrency';
import { AUTH_FILES_ARCHIVE_FALLBACK_NAME, downloadAuthFilesArchive } from './archive';
import { readStringValue } from './parse';
import { oauthModels } from './oauthModels';
import { diagnostics } from './diagnostics';

export const AUTH_FILE_INVALID_JSON_OBJECT_ERROR = 'AUTH_FILE_INVALID_JSON_OBJECT';

const parseAuthFileJsonObject = (rawText: string): Record<string, unknown> => {
  const trimmed = rawText.trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    throw new Error(AUTH_FILE_INVALID_JSON_OBJECT_ERROR);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(AUTH_FILE_INVALID_JSON_OBJECT_ERROR);
  }

  return { ...(parsed as Record<string, unknown>) };
};

const saveAuthFileText = async (name: string, text: string) => {
  const file = new File([text], name, { type: 'application/json' });
  await authFilesApi.upload(file);
};

export const isAuthFileInvalidJsonObjectError = (err: unknown): boolean =>
  err instanceof Error && err.message === AUTH_FILE_INVALID_JSON_OBJECT_ERROR;

const AUTH_FILE_UPLOAD_CONCURRENCY = 4;

const editCondition = (revision?: string) =>
  revision === undefined ? {} : { credential_revision: revision };
const selectionCondition = (revisions?: Record<string, string>) =>
  revisions === undefined ? {} : { credential_revisions: revisions };
export const authFilesApi = {
  ...codexRenewal,
  list: async (
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal,
    params?: AuthFilesListParams
  ) =>
    dedupeAuthFilesResponse(
      connection
        ? await apiClient.getAtConnection<AuthFilesResponse>(connection, '/auth-files', {
            signal,
            params: params
              ? { include_config: params.includeConfig, source: params.source }
              : undefined,
          })
        : await apiClient.get<AuthFilesResponse>('/auth-files', {
            signal,
            params: params
              ? { include_config: params.includeConfig, source: params.source }
              : undefined,
          })
    ),

  listPaged: async (
    params: AuthFilesListParams,
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal
  ): Promise<AuthFilesResponse> => {
    const response = dedupeAuthFilesResponse(
      connection
        ? await apiClient.getAtConnection<AuthFilesResponse>(connection, '/auth-files', {
            params: authFilesListQuery(params),
            ...(signal ? { signal } : {}),
          })
        : await apiClient.get<AuthFilesResponse>('/auth-files', {
            params: authFilesListQuery(params),
            ...(signal ? { signal } : {}),
          })
    );
    // Older pagination separates unset priorities. Use the existing local filtering path
    // only when that would make an effective-zero result incomplete.
    if (
      authFilesListQuery(params).priority === '0' &&
      response.pagination?.enabled &&
      response.facets?.priorities?.some((facet) => facet.value === '__unset__')
    ) {
      return authFilesApi.list(connection, signal);
    }
    return response;
  },

  listSelection: async (params: AuthFilesListParams, signal?: AbortSignal) =>
    dedupeAuthFilesResponse(
      await apiClient.get<AuthFilesResponse>('/auth-files/selection', {
        params: {
          ...authFilesListQuery(params),
          paged: undefined,
          page: undefined,
          page_size: undefined,
        },
        ...(signal ? { signal } : {}),
      })
    ),

  setStatus: (name: string, disabled: boolean, revision?: string) =>
    apiClient.patch<AuthFileStatusResponse>('/auth-files/status', {
      name,
      disabled,
      ...editCondition(revision),
    }),

  patchFields: (name: string, fields: AuthFileFieldsPatch, revision?: string) =>
    apiClient.patch<AuthFileFieldsPatchResponse>('/auth-files/fields', {
      name,
      ...serializeAuthFileFields(fields),
      ...editCondition(revision),
    }),

  patchFieldsBatch: async (
    names: string[],
    fields: AuthFileFieldsPatch,
    connection?: ApiClientConnectionSnapshot,
    revisions?: Record<string, string>
  ): Promise<AuthFileFieldsBatchResult> => {
    const requestedNames = normalizeRequestedAuthFileNames(names);
    const payload = {
      names: requestedNames,
      fields: serializeAuthFileFields(fields),
      ...selectionCondition(revisions),
    };
    if (connection) {
      const data = await apiClient.patchAtConnection<AuthFileFieldsBatchResponse>(
        connection,
        '/auth-files/fields',
        payload,
        {
          timeout: AUTH_FILE_BATCH_UPDATE_TIMEOUT_MS,
          validateStatus: (status) => status === 200 || status === 207,
        }
      );
      return normalizeAuthFileFieldsBatchResponse(data, requestedNames);
    }
    const response = await apiClient.requestRaw({
      url: '/auth-files/fields',
      method: 'PATCH',
      data: payload,
      timeout: AUTH_FILE_BATCH_UPDATE_TIMEOUT_MS,
      validateStatus: (status) => status === 200 || status === 207,
    });
    return normalizeAuthFileFieldsBatchResponse(
      response.data as AuthFileFieldsBatchResponse | undefined,
      requestedNames
    );
  },

  uploadFiles: async (files: File[]): Promise<AuthFileBatchUploadResult> => {
    const requestedNames = files.map((file) => file.name);
    if (requestedNames.length === 0) {
      return { status: 'ok', uploaded: 0, files: [], failed: [] };
    }

    if (files.length === 1 || new Set(requestedNames).size !== requestedNames.length) {
      return uploadAuthFilesRequest(files);
    }

    const results = await mapWithConcurrency(files, AUTH_FILE_UPLOAD_CONCURRENCY, (file) =>
      uploadAuthFilesRequest([file])
    );
    const uploadedFiles: string[] = [];
    const failed: AuthFileBatchFailure[] = [];

    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        uploadedFiles.push(...result.value.files);
        failed.push(...result.value.failed);
        return;
      }
      failed.push({
        name: files[index].name,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    });

    return {
      status: failed.length > 0 ? (uploadedFiles.length > 0 ? 'partial' : 'error') : 'ok',
      uploaded: uploadedFiles.length,
      files: uploadedFiles,
      failed,
    };
  },

  upload: (file: File) => authFilesApi.uploadFiles([file]),

  deleteFiles: async (
    names: string[],
    dependencyAction: AuthFileDependencyAction = 'retain',
    revisions?: Record<string, string>
  ): Promise<AuthFileBatchDeleteResult> => {
    const requestedNames = normalizeRequestedAuthFileNames(names);
    if (requestedNames.length === 0) {
      return {
        status: 'ok',
        deleted: 0,
        files: [],
        retained: 0,
        retainedFiles: [],
        failed: [],
      };
    }

    const response = await apiClient.requestRaw({
      url: '/auth-files',
      method: 'DELETE',
      params: { dependency_action: dependencyAction },
      data: { names: requestedNames, ...selectionCondition(revisions) },
      validateStatus: (status) => status === 200 || status === 202 || status === 207,
    });
    return normalizeBatchDeleteResponse(
      response.data as AuthFileBatchDeleteResponse | undefined,
      requestedNames,
      response.status
    );
  },

  deleteFile: (name: string, dependencyAction: AuthFileDependencyAction = 'retain') =>
    authFilesApi.deleteFiles([name], dependencyAction),

  restoreFile: (name: string, revision?: string): Promise<AuthFileRestoreResult> =>
    apiClient.post('/auth-files/restore', { name, ...editCondition(revision) }),

  deleteAll: () => apiClient.delete('/auth-files', { params: { all: true } }),

  downloadArchiveByNames: async (names: string[]): Promise<AuthFileArchiveResult> => {
    const requestedNames = normalizeRequestedAuthFileNames(names);
    if (requestedNames.length === 0) {
      return {
        blob: new Blob([], { type: 'application/zip' }),
        filename: AUTH_FILES_ARCHIVE_FALLBACK_NAME,
      };
    }
    return downloadAuthFilesArchive({ names: requestedNames });
  },

  downloadArchiveAll: async (): Promise<AuthFileArchiveResult> =>
    downloadAuthFilesArchive({ all: true }),

  clearAllCooldowns: async (): Promise<AuthCooldownClearAllResult> =>
    normalizeAuthCooldownClearAllResponse(
      await apiClient.post<AuthCooldownClearAllResponse>('/auth-files/cooldowns/clear')
    ),

  clearSelectedCooldowns: async (
    payload: AuthCooldownClearSelectedRequest
  ): Promise<AuthCooldownClearSelectedResult> => {
    const requestPayload =
      'names' in payload
        ? { names: normalizeRequestedAuthFileNames(payload.names) }
        : {
            items: payload.items
              .map((item) => ({
                name: readStringValue(item.name),
                id: readStringValue(item.id),
                ...editCondition(item.credential_revision),
                models: Array.isArray(item.models)
                  ? normalizeRequestedAuthFileNames(item.models)
                  : undefined,
              }))
              .filter((item) => item.name || item.id),
          };

    const response = await apiClient.post<AuthCooldownClearSelectedResponse>(
      '/auth-files/cooldowns/clear-selected',
      requestPayload
    );
    return normalizeAuthCooldownClearSelectedResponse(response);
  },

  downloadText: async (name: string, signal?: AbortSignal): Promise<string> => {
    const response = await apiClient.getRaw(
      `/auth-files/download?name=${encodeURIComponent(name)}`,
      {
        responseType: 'blob',
        ...(signal ? { signal } : {}),
      }
    );
    const blob = response.data as Blob;
    return blob.text();
  },

  async downloadJsonObject(name: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const rawText = signal
      ? await authFilesApi.downloadText(name, signal)
      : await authFilesApi.downloadText(name);
    return parseAuthFileJsonObject(rawText);
  },

  saveText: (name: string, text: string) => saveAuthFileText(name, text),

  replaceContent: (
    name: string,
    original: Record<string, unknown>,
    content: Record<string, unknown>,
    connection: ApiClientConnectionSnapshot,
    revision?: string
  ) =>
    apiClient.putAtConnection<{ status: string }>(connection, '/auth-files/content', {
      name,
      original,
      content,
      ...editCondition(revision),
    }),

  saveJsonObject: (name: string, json: Record<string, unknown>) =>
    saveAuthFileText(name, JSON.stringify(json)),

  ...oauthModels,
  ...diagnostics,
};
