import { apiCallApi, getApiCallErrorMessage } from '@/services/api/apiCall';
import { assertNotAborted } from '@/services/api/requestSignal';
import { useConfigStore } from '@/stores/useConfigStore';
import { quotaIdentity, useQuotaStore } from '@/stores/useQuotaStore';
import type { AuthFileItem, GoogleUltraQuotaGroup } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import {
  createStatusError,
  isDisabledAuthFile,
  isRuntimeOnlyAuthFile,
  resolveAuthProvider,
} from '@/utils/quota';
import { normalizeTimestampForDateParse } from '@/utils/timestamp';
import type { TFunction } from 'i18next';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function parseBalance(body: Record<string, unknown>) {
  const percent =
    'remainingPercentage' in body ? body.remainingPercentage : body.remaining_percentage;
  if (
    percent != null &&
    (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100)
  ) {
    return null;
  }

  const reset = 'resetTime' in body ? body.resetTime : body.reset_time;
  if (reset != null && typeof reset !== 'string') return null;
  const resetTime = reset ? normalizeTimestampForDateParse(reset) || undefined : undefined;
  const resetAtMs = resetTime ? Date.parse(resetTime) : null;
  if (
    resetTime &&
    (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      resetTime
    ) ||
      !Number.isFinite(resetAtMs) ||
      new Date(resetTime.slice(0, 10)).toISOString().slice(0, 10) !== resetTime.slice(0, 10))
  ) {
    return null;
  }
  // Proto3 can omit zero remaining quota, but only a valid reset confirms exhaustion.
  if (percent == null && !resetTime) return null;

  return { remainingFraction: (percent ?? 0) / 100, resetTime, resetAtMs };
}

export function parseGoogleUltraGroup(body: unknown): GoogleUltraQuotaGroup | null {
  if (!isRecord(body) || body.error != null) return null;
  const balance = parseBalance(body);
  if (!balance) return null;
  return {
    id: 'google-ultra',
    label: 'Google AI Ultra',
    buckets: [{ id: 'monthly', label: 'google_ultra_quota.monthly', ...balance }],
  };
}

// Older adapters return per-model items. Keep their labels and never infer
// a shared monthly balance by aggregating them.
function parseLegacyGoogleUltraGroup(body: unknown): GoogleUltraQuotaGroup | null {
  if (
    !isRecord(body) ||
    body.error != null ||
    !Array.isArray(body.quotaItems) ||
    ['remainingPercentage', 'remaining_percentage', 'resetTime', 'reset_time'].some(
      (key) => key in body
    )
  )
    return null;
  const buckets: GoogleUltraQuotaGroup['buckets'] = [];
  for (const item of body.quotaItems) {
    if (!isRecord(item) || typeof item.type !== 'string' || !item.type.trim()) continue;
    const balance = parseBalance(item);
    if (!balance) continue;
    buckets.push({ id: `model-${buckets.length}`, label: item.type.trim(), ...balance });
  }
  return buckets.length ? { id: 'legacy', label: 'Google AI Ultra', buckets } : null;
}

// The config read is shared with other callers. Stop waiting for it or a late
// transport response as soon as this credential leaves the current batch.
function waitForQuota<T>(request: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return request;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    request.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export const GOOGLE_ULTRA_CONFIG = {
  type: 'google-ultra',
  i18nPrefix: 'google_ultra_quota',
  filterFn: (file: AuthFileItem) =>
    resolveAuthProvider(file) === 'google-ultra' &&
    !file.config_ref &&
    file.entry_kind !== 'api' &&
    !isDisabledAuthFile(file) &&
    !isRuntimeOnlyAuthFile(file),
  fetchQuota: async (file: AuthFileItem, t: TFunction, signal?: AbortSignal) => {
    assertNotAborted(signal);
    const authIndex = normalizeAuthIndex(file.auth_index ?? file.authIndex);
    if (!authIndex) throw new Error(t('google_ultra_quota.missing_auth_index'));

    const { generation } = useQuotaStore.getState();
    const identity = quotaIdentity(file);
    const checkCurrent = () => {
      assertNotAborted(signal);
      const store = useQuotaStore.getState();
      if (store.generation !== generation || store.identities.get(file.name) !== identity) {
        throw new DOMException('Credential changed', 'AbortError');
      }
    };
    checkCurrent();
    const { raw } = await waitForQuota(useConfigStore.getState().fetchConfig(), signal);
    checkCurrent();
    const settings = raw?.['google-ultra'];
    const version = isRecord(settings) ? settings['client-version'] : undefined;
    if (typeof version !== 'string' || !version.trim()) {
      throw new Error(t('google_ultra_quota.config_required'));
    }
    const request = apiCallApi.request(
      {
        method: 'GET',
        authIndex,
        url: 'https://generativelanguage.googleapis.com/v1alpha:getUsagePerUserQuota',
        header: {
          Authorization: 'Bearer $TOKEN$',
          Accept: 'application/json',
          'User-Agent': version.trim(),
          'x-goog-api-client': version.trim(),
        },
      },
      { signal }
    );
    const result = await waitForQuota(request, signal);
    checkCurrent();
    if (result.statusCode < 200 || result.statusCode >= 300) {
      throw createStatusError(getApiCallErrorMessage(result), result.statusCode);
    }
    const group = parseGoogleUltraGroup(result.body) ?? parseLegacyGoogleUltraGroup(result.body);
    if (!group) throw new Error(t('google_ultra_quota.empty_data'));
    return { groups: [group] };
  },
} as const;
