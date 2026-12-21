import { normalizeCodexQuotaObservation } from '@/utils/codexQuotaObservation';
import type { CredentialQuotaSource, TrafficSnapshot } from '@/domain/traffic/types';

export type TrafficBatch = { ids: string[]; quota_versions?: Record<string, string> };
export type QuotaSnapshots = ReadonlyMap<string, CredentialQuotaSource>;

export const isQuotaVersion = (value: unknown): value is string =>
  typeof value === 'string' && /^[!-~]{1,64}$/.test(value);

export function trafficBatch(
  ids: string[],
  listed: TrafficBatch['quota_versions'],
  previous: QuotaSnapshots
): TrafficBatch {
  if (!listed) return { ids };
  const versions: Record<string, string> = Object.create(null);
  for (const id of ids) {
    if (Object.prototype.hasOwnProperty.call(listed, id)) {
      versions[id] = previous.get(id)?.quota_observation_version ?? listed[id];
    }
  }
  return Object.keys(versions).length ? { ids, quota_versions: versions } : { ids };
}

// Keep only deltas from the listing. A matching version reuses the same object,
// so updating RPM does not cause quota windows or details to be parsed again.
export function quotaSnapshots(
  items: TrafficSnapshot[],
  listed: Record<string, string>,
  previous: QuotaSnapshots
): QuotaSnapshots {
  const next = new Map<string, CredentialQuotaSource>();
  for (const item of items) {
    const { id, quota_observation_enabled: enabled, quota_observation_version: version } = item;
    if (!Object.prototype.hasOwnProperty.call(listed, id)) continue;
    if (item.quota_unchanged === true) {
      const prior = previous.get(id);
      if (prior) next.set(id, prior);
      continue;
    }
    if (typeof enabled !== 'boolean' || !isQuotaVersion(version)) continue;
    const observation = enabled
      ? normalizeCodexQuotaObservation(item.quota_observation)
      : undefined;
    // A missing payload explicitly clears the balance. Never acknowledge malformed data.
    if (enabled && item.quota_observation != null && !observation) continue;
    next.set(id, {
      quota_observation_enabled: enabled,
      quota_observation_version: version,
      quota_observation: observation,
    });
  }
  return next;
}
