import type { Config } from '@/types/config';

export const defaultStorage = {
  requestLog: false,
  requestErrorLog: false,
  requestLogRetentionMaxTotalSizeMb: 1024,
  requestLogRetentionDays: 3,
  logsMaxTotalSizeMb: 2048,
  logsRetentionDays: 7,
  usageStatisticsPersistenceEnabled: false,
  usageStatisticsDetailRetentionDays: 30,
  usageStatisticsMaxStorageMegabytes: 512,
};

export type StorageDefaults = typeof defaultStorage;

// Servers predating observability-defaults recorded HTTP errors and Usage snapshots.
// The effective /config settings may include overrides, so they cannot fill YAML gaps.
export const legacyStorage: StorageDefaults = {
  requestLog: false,
  requestErrorLog: true,
  requestLogRetentionMaxTotalSizeMb: 0,
  requestLogRetentionDays: 0,
  logsMaxTotalSizeMb: 0,
  logsRetentionDays: 0,
  usageStatisticsPersistenceEnabled: true,
  usageStatisticsDetailRetentionDays: 0,
  usageStatisticsMaxStorageMegabytes: 0,
};

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function storageDefaultsFor(raw?: Config['raw']): StorageDefaults {
  const policy = record(raw?.['observability-defaults']);
  if (!policy) return legacyStorage;
  const requests = record(policy['request-log-retention']);
  const flag = (value: unknown, fallback: boolean) =>
    typeof value === 'boolean' ? value : fallback;
  const limit = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  return {
    requestLog: flag(policy['request-log'], legacyStorage.requestLog),
    requestErrorLog: flag(policy['request-error-log'], legacyStorage.requestErrorLog),
    requestLogRetentionMaxTotalSizeMb: limit(requests?.['max-total-size-mb'], 0),
    requestLogRetentionDays: limit(requests?.days, 0),
    logsMaxTotalSizeMb: limit(policy['logs-max-total-size-mb'], 0),
    logsRetentionDays: limit(policy['logs-retention-days'], 0),
    usageStatisticsPersistenceEnabled: flag(
      policy['usage-statistics-persistence-enabled'],
      legacyStorage.usageStatisticsPersistenceEnabled
    ),
    usageStatisticsDetailRetentionDays: limit(policy['usage-statistics-detail-retention-days'], 0),
    usageStatisticsMaxStorageMegabytes: limit(policy['usage-statistics-max-storage-megabytes'], 0),
  };
}

export function storageFields(defaults: StorageDefaults) {
  return {
    requestLog: defaults.requestLog,
    requestErrorLog: defaults.requestErrorLog,
    requestLogRetentionMaxTotalSizeMb: String(defaults.requestLogRetentionMaxTotalSizeMb),
    requestLogRetentionDays: String(defaults.requestLogRetentionDays),
    logsMaxTotalSizeMb: String(defaults.logsMaxTotalSizeMb),
    logsRetentionDays: String(defaults.logsRetentionDays),
    usageStatisticsPersistenceEnabled: defaults.usageStatisticsPersistenceEnabled,
    usageStatisticsDetailRetentionDays: String(defaults.usageStatisticsDetailRetentionDays),
    usageStatisticsMaxStorageMegabytes: String(defaults.usageStatisticsMaxStorageMegabytes),
  };
}
