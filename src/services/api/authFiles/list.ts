import type { AuthFileEntry, AuthFilesListParams } from './types';
import { parseTimestampMs } from '@/utils/timestamp';
import { codexRenewalKeys, normalizeCodexRenewal } from '@/features/authFiles/codexRenewal';
import { readStringValue, isRecord, readBooleanValue, readNumberValue } from './parse';
import { normalizeCodexQuotaObservation } from '@/utils/codexQuotaObservation';
import type { AuthFilesResponse } from '@/types/authFile';

const readTextField = (entry: AuthFileEntry, key: string): string => {
  const value = entry[key];
  return typeof value === 'string' ? value.trim() : '';
};

const readDateField = (entry: AuthFileEntry): number => {
  const candidates = [entry['modtime'], entry.modified, entry['updated_at'], entry['last_refresh']];

  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value < 1e12 ? value * 1000 : value;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) continue;
      const asNumber = Number(trimmed);
      if (Number.isFinite(asNumber)) {
        return asNumber < 1e12 ? asNumber * 1000 : asNumber;
      }
      const parsed = parseTimestampMs(trimmed);
      if (!Number.isNaN(parsed)) {
        return parsed;
      }
    }
  }

  return 0;
};

const isRuntimeOnlyEntry = (entry: AuthFileEntry): boolean => {
  const value = entry['runtime_only'] ?? entry.runtimeOnly;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
  return false;
};

const hasMeaningfulValue = (value: unknown): boolean => {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
};

const countMeaningfulFields = (entry: AuthFileEntry): number =>
  Object.values(entry).reduce<number>(
    (count, value) => count + (hasMeaningfulValue(value) ? 1 : 0),
    0
  );

const authFilePriorityScore = (entry: AuthFileEntry): number => {
  let score = 0;
  if (readTextField(entry, 'source').toLowerCase() === 'file') score += 32;
  if (readTextField(entry, 'path')) score += 16;
  if (!isRuntimeOnlyEntry(entry)) score += 8;
  if (entry.disabled !== true) score += 4;
  if (readDateField(entry) > 0) score += 2;
  return score;
};

const compareAuthFileEntries = (left: AuthFileEntry, right: AuthFileEntry): number => {
  const scoreDiff = authFilePriorityScore(right) - authFilePriorityScore(left);
  if (scoreDiff !== 0) return scoreDiff;

  const dateDiff = readDateField(right) - readDateField(left);
  if (dateDiff !== 0) return dateDiff;

  const fieldDiff = countMeaningfulFields(right) - countMeaningfulFields(left);
  if (fieldDiff !== 0) return fieldDiff;

  return 0;
};

const AUTH_FILE_QUOTA_SNAPSHOT_KEYS = [
  'quota_state',
  'image_quota_remaining',
  'image_quota_reset_at',
  'quota_updated_at',
  'quota_stale',
  'quota_refreshing',
  'quota_next_refresh_at',
  'quota_last_error',
] as const;

const hasAuthFileQuotaSnapshot = (entry: AuthFileEntry): boolean =>
  AUTH_FILE_QUOTA_SNAPSHOT_KEYS.some((key) => Object.prototype.hasOwnProperty.call(entry, key));

const hasExplicitUnknownAuthFileQuota = (entry: AuthFileEntry): boolean =>
  entry.quota_state === 'unknown' ||
  (Object.prototype.hasOwnProperty.call(entry, 'image_quota_remaining') &&
    entry.image_quota_remaining === null);

const mergeAuthFileEntries = (entries: AuthFileEntry[]): AuthFileEntry => {
  const [primary, ...rest] = [...entries].sort(compareAuthFileEntries);
  const merged: AuthFileEntry = { ...primary };

  const quotaSource = hasAuthFileQuotaSnapshot(primary)
    ? primary
    : (rest.find(hasExplicitUnknownAuthFileQuota) ?? rest.find(hasAuthFileQuotaSnapshot));
  if (quotaSource) {
    const mergedRecord = merged as Record<string, unknown>;
    const quotaSourceRecord = quotaSource as Record<string, unknown>;
    for (const key of AUTH_FILE_QUOTA_SNAPSHOT_KEYS) {
      if (Object.prototype.hasOwnProperty.call(quotaSource, key)) {
        mergedRecord[key] = quotaSourceRecord[key];
      } else {
        delete mergedRecord[key];
      }
    }
  }

  const codex =
    (readTextField(primary, 'provider') || readTextField(primary, 'type')).toLowerCase() ===
    'codex';
  rest.forEach((entry) => {
    if (codex && primary.codex_reauthorize_supported === true && !isRuntimeOnlyEntry(entry)) {
      const index = primary.auth_index ?? primary.authIndex;
      const other = entry.auth_index ?? entry.authIndex;
      if (index != null && other != null && String(index) !== String(other)) {
        // A duplicate display name must not authorize a different credential.
        merged.codex_reauthorize_supported = false;
      }
    }
    Object.entries(entry).forEach(([key, value]) => {
      if ((AUTH_FILE_QUOTA_SNAPSHOT_KEYS as readonly string[]).includes(key)) return;
      // Keep the source, timestamps and evidence on one Codex snapshot.
      if (
        codex &&
        (codexRenewalKeys.has(key) ||
          [
            'runtime_only',
            'runtimeOnly',
            'last_refresh',
            'last_refresh_at',
            'lastRefresh',
          ].includes(key))
      )
        return;
      if (!hasMeaningfulValue(merged[key]) && hasMeaningfulValue(value)) {
        merged[key] = value;
      }
    });
  });

  return merged;
};

export const normalizeAuthFileEntry = (entry: AuthFileEntry): AuthFileEntry => {
  const normalized: AuthFileEntry = { ...entry };
  const rawProvider = readStringValue(entry.provider) ?? readStringValue(entry.type) ?? '';
  const providerKey = rawProvider.toLowerCase().replace(/_/g, '-');
  const normalizedProvider = providerKey === 'x-ai' || providerKey === 'grok' ? 'xai' : providerKey;
  if (normalizedProvider === 'xai') {
    normalized.type = 'xai';
    normalized.provider = 'xai';
    const metadata = isRecord(entry.metadata) ? entry.metadata : {};
    const attributes = isRecord(entry.attributes) ? entry.attributes : {};
    const authKind =
      readStringValue(entry['auth_kind'] ?? entry.authKind) ??
      readStringValue(metadata.auth_kind ?? metadata.authKind) ??
      readStringValue(attributes.auth_kind ?? attributes.authKind);
    const usingApi =
      readBooleanValue(entry['using_api'] ?? entry.usingApi) ?? authKind?.toLowerCase() !== 'oauth';
    const websockets = readBooleanValue(entry.websockets) ?? false;
    normalized['using_api'] = usingApi;
    normalized.usingApi = usingApi;
    normalized.websockets = websockets;
  }
  if (normalizedProvider === 'codex') {
    for (const key of codexRenewalKeys) delete normalized[key];
    Object.assign(normalized, normalizeCodexRenewal(entry));
    const observation = normalizeCodexQuotaObservation(entry.quota_observation);
    if (observation) normalized.quota_observation = observation;
    else delete normalized.quota_observation;
    if (typeof entry.quota_observation_enabled !== 'boolean') {
      delete normalized.quota_observation_enabled;
    }
    const authMode = readStringValue(entry.authMode ?? entry['auth_mode']);
    if (authMode) {
      normalized.authMode = authMode.toLowerCase() === 'agentidentity' ? 'agentIdentity' : authMode;
    }
    const authModeLabel = readStringValue(entry.authModeLabel ?? entry['auth_mode_label']);
    if (authModeLabel) {
      normalized.authModeLabel = authModeLabel;
    }
    const canConvertToAgentIdentity = readBooleanValue(
      entry.canConvertToAgentIdentity ?? entry['can_convert_to_agent_identity']
    );
    if (canConvertToAgentIdentity !== undefined) {
      normalized.canConvertToAgentIdentity = canConvertToAgentIdentity;
    }
    const canConvertToOauth = readBooleanValue(
      entry.canConvertToOauth ?? entry['can_convert_to_oauth']
    );
    if (canConvertToOauth !== undefined) {
      normalized.canConvertToOauth = canConvertToOauth;
    }
    const codexFingerprintMode = readStringValue(
      entry.codexFingerprintMode ?? entry['codex_fingerprint_mode']
    );
    if (codexFingerprintMode) {
      normalized.codexFingerprintMode = codexFingerprintMode.toLowerCase();
    }
  }
  const planType = readStringValue(entry.planType) ?? readStringValue(entry['plan_type']);
  if (planType) {
    normalized.planType = planType;
  }
  const lastErrorStatusCode = readNumberValue(
    entry.lastErrorStatusCode ?? entry['last_error_status_code']
  );
  if (lastErrorStatusCode !== undefined) {
    normalized.lastErrorStatusCode = lastErrorStatusCode;
  }
  const cooldownActive = readBooleanValue(entry.cooldownActive ?? entry['cooldown_active']);
  const uploadActive = readBooleanValue(
    entry.uploadCooldownActive ?? entry['upload_cooldown_active']
  );
  if (uploadActive !== undefined) normalized.uploadCooldownActive = uploadActive;
  const uploadUntil = readStringValue(entry.uploadCooldownUntil ?? entry['upload_cooldown_until']);
  if (uploadUntil) normalized.uploadCooldownUntil = uploadUntil;
  if (cooldownActive !== undefined) {
    normalized.cooldownActive = cooldownActive;
  }
  const cooldownScope = readStringValue(entry.cooldownScope ?? entry['cooldown_scope']);
  if (cooldownScope) {
    normalized.cooldownScope = cooldownScope;
  }
  const cooldownUntil = readStringValue(entry.cooldownUntil ?? entry['cooldown_until']);
  if (cooldownUntil) {
    normalized.cooldownUntil = cooldownUntil;
  }
  const cooldownModelCount = readNumberValue(
    entry.cooldownModelCount ?? entry['cooldown_model_count']
  );
  if (cooldownModelCount !== undefined) {
    normalized.cooldownModelCount = cooldownModelCount;
  }
  return normalized;
};

export const dedupeAuthFilesResponse = (payload: AuthFilesResponse): AuthFilesResponse => {
  const files = Array.isArray(payload?.files) ? payload.files : [];
  const grouped = new Map<string, AuthFileEntry[]>();

  files.forEach((entry) => {
    const name = readTextField(entry, 'name');
    const key = name || JSON.stringify(entry);
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(entry);
      return;
    }
    grouped.set(key, [entry]);
  });

  const normalizedFiles = Array.from(grouped.values()).map((entries) =>
    normalizeAuthFileEntry(mergeAuthFileEntries(entries))
  );
  if (payload?.pagination?.enabled !== true) {
    normalizedFiles.sort((left, right) =>
      readTextField(left, 'name').localeCompare(readTextField(right, 'name'), undefined, {
        sensitivity: 'accent',
      })
    );
  }

  return {
    ...payload,
    files: normalizedFiles,
    total:
      payload?.pagination?.enabled === true && Number.isFinite(Number(payload.total))
        ? Number(payload.total)
        : normalizedFiles.length,
  };
};

export const authFilesListQuery = (params: AuthFilesListParams) => ({
  ...(params.includeConfig ? { include_config: true, source: params.source ?? 'all' } : {}),
  paged: true,
  page: params.page,
  page_size: params.pageSize,
  provider: params.provider || 'all',
  plan: params.plan || 'all',
  priority: params.priority === '__unset__' ? '0' : params.priority || 'all',
  account_info_recovery_state: params.recoveryState || 'all',
  problem_only: params.problemOnly === true,
  enabled_only: params.enabledOnly === true,
  disabled_only: params.disabledOnly === true,
  search: params.search || '',
  sort: params.sort || 'default',
});
