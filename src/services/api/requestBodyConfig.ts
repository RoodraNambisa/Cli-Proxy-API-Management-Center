import type { RequestBodyAuditConfig, RequestBodyReleaseConfig } from '@/types';
import { apiClient } from './client';
import { assertCurrentManagementConnection } from './connection';
import type { ConfigWriteVersion } from './configVersion';
import { assertNotAborted } from './requestSignal';
import { normalizeRequestBodyAudit, normalizeRequestBodyRelease } from './transformObservability';
import {
  isRecord,
  normalizeString,
  normalizeStringArray,
  preferredField,
} from './transformScalars';

// Standalone endpoints also accept legacy unwrapped payloads. A sign-in page
// or a generic success envelope must never replace the draft with defaults.
function panelData(data: unknown, name: string, alias: string, fields: string[]) {
  if (!isRecord(data)) return;
  const nested = preferredField(data, name, alias);
  const value = nested === undefined ? data : nested;
  if (isRecord(value) && fields.some((key) => value[key] != null)) return value;
}

function normalizeRequestBodyReleaseResponse(data: unknown) {
  return normalizeRequestBodyRelease(
    panelData(data, 'request-body-release', 'requestBodyRelease', [
      'enable',
      'log-only',
      'logOnly',
      'after-seconds',
      'afterSeconds',
      'min-body-bytes',
      'minBodyBytes',
    ])
  );
}

function normalizeRequestBodyAuditResponse(data: unknown) {
  return normalizeRequestBodyAudit(
    panelData(data, 'request-body-audit', 'requestBodyAudit', [
      'enable',
      'keywords',
      'keywords-base64',
      'keywordsBase64',
      'max-body-bytes',
      'maxBodyBytes',
      'case-sensitive',
      'caseSensitive',
      'reject-oversize',
      'rejectOversize',
    ])
  );
}

function required<T>(value: T | undefined): T {
  if (value === undefined)
    throw Object.assign(new Error('Invalid configuration response'), {
      code: 'invalid_config_response',
    });
  return value;
}

const serializeRequestBodyAudit = (config: RequestBodyAuditConfig): Record<string, unknown> => ({
  enable: Boolean(config.enable),
  keywords: normalizeStringArray(config.keywords) ?? [],
  'keywords-base64': normalizeStringArray(config.keywordsBase64) ?? [],
  'case-sensitive': Boolean(config.caseSensitive),
  'max-body-bytes':
    typeof config.maxBodyBytes === 'number' && Number.isFinite(config.maxBodyBytes)
      ? Math.max(0, Math.trunc(config.maxBodyBytes))
      : 0,
  'reject-oversize': Boolean(config.rejectOversize),
  error: {
    'status-code':
      typeof config.error?.statusCode === 'number' && Number.isFinite(config.error.statusCode)
        ? Math.trunc(config.error.statusCode)
        : 400,
    message: normalizeString(config.error?.message) ?? '',
    type: normalizeString(config.error?.type) ?? '',
    code: normalizeString(config.error?.code) ?? '',
  },
});

const serializeRequestBodyRelease = (
  config: RequestBodyReleaseConfig
): Record<string, unknown> => ({
  enable: Boolean(config.enable),
  'log-only': Boolean(config.logOnly),
  'after-seconds':
    typeof config.afterSeconds === 'number' && Number.isFinite(config.afterSeconds)
      ? Math.max(0, Math.trunc(config.afterSeconds))
      : 0,
  'min-body-bytes':
    typeof config.minBodyBytes === 'number' && Number.isFinite(config.minBodyBytes)
      ? Math.max(0, Math.trunc(config.minBodyBytes))
      : 0,
});

// Keep the PUT and the normalized readback on one login. A failed GET
// cannot roll back an acknowledged PUT and must not trigger a retry.
async function saveRequestBodyConfig<T>(
  path: '/request-body-release' | '/request-body-audit',
  value: Record<string, unknown>,
  normalize: (response: unknown) => T | undefined,
  version?: ConfigWriteVersion,
  signal?: AbortSignal
): Promise<T | null> {
  const connection = version?.connection ?? apiClient.captureConnection();
  const check = () => {
    assertNotAborted(signal);
    assertCurrentManagementConnection(connection);
  };
  check();
  if (version) await version.write('PUT', path, { value }, { signal });
  else await apiClient.putAtConnection(connection, path, { value }, { signal });
  check();
  let response: unknown;
  try {
    response = await apiClient.getAtConnection(connection, path, { signal });
  } catch {
    check();
    return null;
  }
  check();
  return normalize(response) ?? null;
}

export const requestBodyConfig = {
  async getRequestBodyRelease(signal?: AbortSignal): Promise<RequestBodyReleaseConfig> {
    const data = await apiClient.get('/request-body-release', { signal });
    return required(normalizeRequestBodyReleaseResponse(data));
  },

  async updateRequestBodyRelease(
    config: RequestBodyReleaseConfig,
    version?: ConfigWriteVersion,
    signal?: AbortSignal
  ): Promise<RequestBodyReleaseConfig | null> {
    return saveRequestBodyConfig(
      '/request-body-release',
      serializeRequestBodyRelease(config),
      normalizeRequestBodyReleaseResponse,
      version,
      signal
    );
  },

  async getRequestBodyAudit(signal?: AbortSignal): Promise<RequestBodyAuditConfig> {
    const data = await apiClient.get('/request-body-audit', { signal });
    return required(normalizeRequestBodyAuditResponse(data));
  },

  async updateRequestBodyAudit(
    config: RequestBodyAuditConfig,
    version?: ConfigWriteVersion,
    signal?: AbortSignal
  ): Promise<RequestBodyAuditConfig | null> {
    return saveRequestBodyConfig(
      '/request-body-audit',
      serializeRequestBodyAudit(config),
      normalizeRequestBodyAuditResponse,
      version,
      signal
    );
  },
};
