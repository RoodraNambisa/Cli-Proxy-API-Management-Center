import serverDefaults from '@/contracts/server-defaults.json';
import type { Config } from '@/types/config';

const defaults = serverDefaults.observability;
export const defaultStorage = {
  canonicalKeysOnly: true,
  logManagementV2Supported: true,
  requestLog: defaults['request-log'],
  requestErrorLog: defaults['request-error-log'],
  requestLogRetentionMaxTotalSizeMb: defaults['request-log-retention']['max-total-size-mb'],
  requestLogRetentionDays: defaults['request-log-retention'].days,
  logsMaxTotalSizeMb: defaults['logs-max-total-size-mb'],
  logsRetentionDays: defaults['logs-retention-days'],
  usageStatisticsPersistenceEnabled: defaults['usage-statistics-persistence-enabled'],
  usageStatisticsDetailRetentionDays: defaults['usage-statistics-detail-retention-days'],
  usageStatisticsMaxStorageMegabytes: defaults['usage-statistics-max-storage-megabytes'],
};

export type StorageDefaults = typeof defaultStorage;

// Servers predating observability-defaults recorded HTTP errors and Usage snapshots.
// The effective /config settings may include overrides, so they cannot fill YAML gaps.
export const legacyStorage: StorageDefaults = {
  canonicalKeysOnly: false,
  logManagementV2Supported: false,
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

export function supportsLogManagementV2(raw?: Config['raw']) {
  return raw?.['log-management-v2-supported'] === true;
}

export function storageDefaultsFor(raw?: Config['raw']): StorageDefaults {
  const policy = record(raw?.['observability-defaults']);
  const logManagementV2Supported = supportsLogManagementV2(raw);
  if (!policy) return { ...legacyStorage, logManagementV2Supported };
  const requests = record(policy['request-log-retention']);
  const flag = (value: unknown, fallback: boolean) =>
    typeof value === 'boolean' ? value : fallback;
  const limit = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  return {
    canonicalKeysOnly: true,
    logManagementV2Supported,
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

export type StorageFields = ReturnType<typeof storageFields>;
export type StorageSource = {
  explicit: Partial<StorageFields>;
  legacy: Partial<StorageFields>;
};

export const historyKeys = [
  ['logsMaxTotalSizeMb', 'logs-max-total-size-mb'],
  ['logsRetentionDays', 'logs-retention-days'],
  ['usageStatisticsPersistenceEnabled', 'usage-statistics-persistence-enabled'],
  ['usageStatisticsPersistIntervalSeconds', 'usage-statistics-persist-interval-seconds'],
  ['usageStatisticsDetailRetentionDays', 'usage-statistics-detail-retention-days'],
  ['usageStatisticsMaxStorageMegabytes', 'usage-statistics-max-storage-megabytes'],
] as const;

export function storageFields(defaults: StorageDefaults) {
  return {
    requestLog: defaults.requestLog,
    requestErrorLog: defaults.requestErrorLog,
    requestLogRetentionMaxTotalSizeMb: String(defaults.requestLogRetentionMaxTotalSizeMb),
    requestLogRetentionDays: String(defaults.requestLogRetentionDays),
    logsMaxTotalSizeMb: String(defaults.logsMaxTotalSizeMb),
    logsRetentionDays: String(defaults.logsRetentionDays),
    usageStatisticsPersistenceEnabled: defaults.usageStatisticsPersistenceEnabled,
    usageStatisticsPersistIntervalSeconds: '',
    usageStatisticsDetailRetentionDays: String(defaults.usageStatisticsDetailRetentionDays),
    usageStatisticsMaxStorageMegabytes: String(defaults.usageStatisticsMaxStorageMegabytes),
  };
}

export function resolveStorage(source: StorageSource, defaults: StorageDefaults) {
  return {
    ...storageFields(defaults),
    ...(!defaults.canonicalKeysOnly && source.legacy),
    ...source.explicit,
  };
}
