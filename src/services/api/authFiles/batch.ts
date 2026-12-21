import type {
  AuthFileFieldsPatch,
  AuthFileBatchFailure,
  AuthFileBatchUploadResponse,
  AuthFileBatchUploadResult,
  AuthFileRetainedResult,
  AuthFileBatchDeleteResponse,
  AuthFileBatchDeleteResult,
  AuthFileFieldsBatchResponse,
  AuthFileFieldsBatchResult,
  AuthCooldownClearAllResponse,
  AuthCooldownClearAllResult,
  AuthCooldownClearSelectedResponse,
  AuthCooldownClearSelectedResult,
} from './types';
import {
  serializeRequestScopedErrors,
  normalizeRequestScopedErrors,
} from '@/utils/requestScopedErrors';
import { readNumberValue, isRecord, readStringValue } from './parse';
import { apiClient } from '../client';
import { AUTH_FILE_UPLOAD_TIMEOUT_MS } from '@/utils/constants';

export const serializeAuthFileFields = (fields: AuthFileFieldsPatch): AuthFileFieldsPatch =>
  Object.prototype.hasOwnProperty.call(fields, 'request_scoped_errors')
    ? {
        ...fields,
        request_scoped_errors:
          serializeRequestScopedErrors(
            normalizeRequestScopedErrors(fields.request_scoped_errors)
          ) ?? null,
      }
    : fields;

export const normalizeRequestedAuthFileNames = (names: string[]): string[] => {
  const seen = new Set<string>();
  const normalized: string[] = [];

  names.forEach((name) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    normalized.push(trimmed);
  });

  return normalized;
};

const normalizeBatchFileNames = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return normalizeRequestedAuthFileNames(value.map((item) => String(item ?? '')));
};

const normalizeBatchFailures = (value: unknown): AuthFileBatchFailure[] => {
  if (!Array.isArray(value)) return [];

  return value.reduce<AuthFileBatchFailure[]>((result, item) => {
    if (!item || typeof item !== 'object') return result;
    const entry = item as Record<string, unknown>;
    const name = String(entry.name ?? '').trim();
    const error =
      typeof entry.error === 'string'
        ? entry.error.trim()
        : typeof entry.message === 'string'
          ? entry.message.trim()
          : '';
    const status = readNumberValue(entry.status);

    if (!name && !error) return result;
    result.push({
      name,
      ...(status !== undefined ? { status } : {}),
      ...(typeof entry.error_category === 'string' ? { error_category: entry.error_category } : {}),
      error: error || 'Unknown error',
    });
    return result;
  }, []);
};

const deriveSuccessfulFileNames = (
  requestedNames: string[],
  failed: AuthFileBatchFailure[]
): string[] => {
  const failedNames = new Set(failed.map((entry) => entry.name.trim()).filter(Boolean));

  if (failedNames.size === 0) {
    return [...requestedNames];
  }

  return requestedNames.filter((name) => !failedNames.has(name));
};

const normalizeBatchUploadResponse = (
  payload: AuthFileBatchUploadResponse | undefined,
  requestedNames: string[]
): AuthFileBatchUploadResult => {
  const failed = normalizeBatchFailures(payload?.failed);
  const uploadedFilesFromPayload = normalizeBatchFileNames(payload?.files);
  const uploaded =
    typeof payload?.uploaded === 'number'
      ? payload.uploaded
      : uploadedFilesFromPayload.length > 0
        ? uploadedFilesFromPayload.length
        : requestedNames.length === 1 && failed.length === 0
          ? 1
          : 0;

  let uploadedFiles = uploadedFilesFromPayload;
  if (uploadedFiles.length === 0 && uploaded > 0) {
    if (failed.length === 0 && uploaded === requestedNames.length) {
      uploadedFiles = [...requestedNames];
    } else {
      const derivedNames = deriveSuccessfulFileNames(requestedNames, failed);
      if (derivedNames.length === uploaded) {
        uploadedFiles = derivedNames;
      }
    }
  }

  return {
    status:
      typeof payload?.status === 'string' ? payload.status : failed.length > 0 ? 'partial' : 'ok',
    uploaded,
    files: uploadedFiles,
    failed,
  };
};

const normalizeRetainedAuthFile = (value: unknown): AuthFileRetainedResult | null => {
  if (!isRecord(value)) return null;
  const name = readStringValue(value.name);
  if (!name) return null;
  return {
    name,
    dependentCount: readNumberValue(value.dependent_count) ?? 0,
    dependentNames: normalizeBatchFileNames(value.dependent_names),
  };
};

const normalizeRetainedAuthFiles = (
  payload: AuthFileBatchDeleteResponse | undefined,
  isSingleRetained: boolean
): AuthFileRetainedResult[] => {
  const retainedFiles = Array.isArray(payload?.retained_files)
    ? payload.retained_files
        .map((value) => normalizeRetainedAuthFile(value))
        .filter((value): value is AuthFileRetainedResult => value !== null)
    : [];
  if (retainedFiles.length > 0 || !isSingleRetained) return retainedFiles;

  const single = normalizeRetainedAuthFile({
    name: payload?.name,
    dependent_count: payload?.dependent_count,
    dependent_names: payload?.dependent_names,
  });
  return single ? [single] : [];
};

export const normalizeBatchDeleteResponse = (
  payload: AuthFileBatchDeleteResponse | undefined,
  requestedNames: string[],
  httpStatus: number
): AuthFileBatchDeleteResult => {
  const failed = normalizeBatchFailures(payload?.failed);
  const deletedFilesFromPayload = normalizeBatchFileNames(payload?.files);
  const isSingleRetained =
    httpStatus === 202 || payload?.status === 'retained' || payload?.retained === true;
  const retainedFiles = normalizeRetainedAuthFiles(payload, isSingleRetained);
  const retained =
    typeof payload?.retained === 'number'
      ? payload.retained
      : retainedFiles.length > 0
        ? retainedFiles.length
        : 0;
  const deleted =
    typeof payload?.deleted === 'number'
      ? payload.deleted
      : deletedFilesFromPayload.length > 0
        ? deletedFilesFromPayload.length
        : requestedNames.length === 1 && failed.length === 0 && !isSingleRetained
          ? 1
          : 0;

  let deletedFiles = deletedFilesFromPayload;
  if (deletedFiles.length === 0 && deleted > 0) {
    if (failed.length === 0 && deleted === requestedNames.length) {
      deletedFiles = [...requestedNames];
    } else {
      const derivedNames = deriveSuccessfulFileNames(requestedNames, failed);
      if (derivedNames.length === deleted) {
        deletedFiles = derivedNames;
      }
    }
  }

  return {
    status:
      typeof payload?.status === 'string'
        ? payload.status
        : failed.length > 0
          ? 'partial'
          : isSingleRetained
            ? 'retained'
            : 'ok',
    deleted,
    files: deletedFiles,
    retained,
    retainedFiles,
    failed,
  };
};

export const normalizeAuthFileFieldsBatchResponse = (
  payload: AuthFileFieldsBatchResponse | undefined,
  requestedNames: string[]
): AuthFileFieldsBatchResult => {
  const failed = normalizeBatchFailures(payload?.failed);
  const filesFromPayload = normalizeBatchFileNames(payload?.files);
  const files =
    filesFromPayload.length > 0
      ? filesFromPayload
      : failed.length === 0
        ? [...requestedNames]
        : deriveSuccessfulFileNames(requestedNames, failed);

  return {
    status:
      typeof payload?.status === 'string' ? payload.status : failed.length > 0 ? 'partial' : 'ok',
    matched: readNumberValue(payload?.matched) ?? requestedNames.length,
    updated: readNumberValue(payload?.updated) ?? files.length,
    files,
    failed,
  };
};

export const normalizeAuthCooldownClearAllResponse = (
  payload: AuthCooldownClearAllResponse | undefined
): AuthCooldownClearAllResult => ({
  status: typeof payload?.status === 'string' ? payload.status : 'ok',
  total: readNumberValue(payload?.total) ?? 0,
  updated: readNumberValue(payload?.updated) ?? 0,
});

export const normalizeAuthCooldownClearSelectedResponse = (
  payload: AuthCooldownClearSelectedResponse | undefined
): AuthCooldownClearSelectedResult => ({
  status: typeof payload?.status === 'string' ? payload.status : 'ok',
  matched: readNumberValue(payload?.matched) ?? 0,
  updated: readNumberValue(payload?.updated) ?? 0,
  missing: normalizeBatchFileNames(payload?.missing),
});

export const uploadAuthFilesRequest = async (files: File[]): Promise<AuthFileBatchUploadResult> => {
  const requestedNames = files.map((file) => file.name);
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('file', file, file.name);
  });
  const payload = await apiClient.postForm<AuthFileBatchUploadResponse>('/auth-files', formData, {
    timeout: AUTH_FILE_UPLOAD_TIMEOUT_MS,
  });
  return normalizeBatchUploadResponse(payload, requestedNames);
};
