import { maskApiKey } from '../format';
import type { KeyStats, KeyStatBucket, UsageDetail } from './types';
import { getApisRecord, visitUsageRecords } from './records';
import { normalizeUsageSourceId, normalizeAuthIndex } from './sources';

function countOutcome(buckets: Record<string, KeyStatBucket>, key: string | null, failed: boolean) {
  if (!key) return;
  const bucket = (buckets[key] ??= { success: 0, failure: 0 });
  if (failed) bucket.failure++;
  else bucket.success++;
}

function emptyStats(): KeyStats {
  return { bySource: Object.create(null), byAuthIndex: Object.create(null) };
}

export function computeKeyStats(
  usageData: unknown,
  masker: (val: string) => string = maskApiKey
): KeyStats {
  const stats = emptyStats();
  const apis = getApisRecord(usageData);
  if (apis) {
    visitUsageRecords(apis, (detail) => {
      countOutcome(
        stats.bySource,
        normalizeUsageSourceId(detail.source, masker),
        detail.failed === true
      );
      countOutcome(
        stats.byAuthIndex,
        normalizeAuthIndex(detail.auth_index),
        detail.failed === true
      );
    });
  }
  return stats;
}

export function computeKeyStatsFromDetails(usageDetails: UsageDetail[]): KeyStats {
  const stats = emptyStats();
  for (const detail of usageDetails) {
    // Collected rows already carry the normalized source key.
    countOutcome(stats.bySource, detail.source, detail.failed === true);
    countOutcome(stats.byAuthIndex, normalizeAuthIndex(detail.auth_index), detail.failed === true);
  }
  return stats;
}
