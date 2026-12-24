import { storageDefaultsFor } from '@/domain/config/observabilityDefaults';
import {
  supportsUsageMemoryRetention,
  usageMemoryFields,
  validUsageMemoryValue,
} from '@/domain/config/usageMemory';
import type { Config, PprofConfig } from '@/types/config';
import * as scalars from './transformScalars';

const { isRecord, normalizeBoolean, normalizeNumber, normalizeString, normalizeStringArray } =
  scalars;

export const normalizeRequestBodyAudit = (
  value: unknown
): Config['requestBodyAudit'] | undefined => {
  if (!isRecord(value)) return undefined;
  const error = isRecord(value.error) ? value.error : {};
  const statusCode = normalizeNumber(error['status-code'] ?? error.statusCode);
  const maxBodyBytes = normalizeNumber(value['max-body-bytes'] ?? value.maxBodyBytes);

  return {
    enable: normalizeBoolean(value.enable),
    keywords: normalizeStringArray(value.keywords) ?? [],
    keywordsBase64: normalizeStringArray(value['keywords-base64'] ?? value.keywordsBase64) ?? [],
    caseSensitive: normalizeBoolean(value['case-sensitive'] ?? value.caseSensitive),
    maxBodyBytes:
      maxBodyBytes !== undefined && Number.isFinite(maxBodyBytes) && maxBodyBytes > 0
        ? Math.trunc(maxBodyBytes)
        : 0,
    rejectOversize: normalizeBoolean(value['reject-oversize'] ?? value.rejectOversize ?? true),
    error: {
      statusCode:
        statusCode !== undefined && statusCode >= 100 && statusCode <= 599
          ? Math.trunc(statusCode)
          : 400,
      message: normalizeString(error.message) ?? '',
      type: normalizeString(error.type) ?? '',
      code: normalizeString(error.code) ?? '',
    },
  };
};

export const normalizeRequestBodyRelease = (
  value: unknown
): Config['requestBodyRelease'] | undefined => {
  if (!isRecord(value)) return undefined;
  const afterSeconds = normalizeNumber(value['after-seconds'] ?? value.afterSeconds);
  const minBodyBytes = normalizeNumber(value['min-body-bytes'] ?? value.minBodyBytes);

  return {
    enable: normalizeBoolean(value.enable) ?? false,
    logOnly: normalizeBoolean(value['log-only'] ?? value.logOnly) ?? false,
    afterSeconds:
      afterSeconds !== undefined && Number.isFinite(afterSeconds) && afterSeconds > 0
        ? Math.trunc(afterSeconds)
        : 0,
    minBodyBytes:
      minBodyBytes !== undefined && Number.isFinite(minBodyBytes) && minBodyBytes > 0
        ? Math.trunc(minBodyBytes)
        : 0,
  };
};

type ObservabilityFields = Pick<
  Config,
  | Extract<keyof Config, `usageStatistics${string}`>
  | 'requestLog'
  | 'requestBodyRelease'
  | 'requestBodyAudit'
  | 'loggingToFile'
  | 'logsMaxTotalSizeMb'
  | 'logsRetentionDays'
>;

export function applyObservability(raw: Record<string, unknown>, config: ObservabilityFields) {
  config.usageStatisticsEnabled = normalizeBoolean(
    raw['usage-statistics-enabled'] ?? raw.usageStatisticsEnabled
  );
  if (supportsUsageMemoryRetention(raw)) {
    for (const { field, key, max, defaultValue } of usageMemoryFields) {
      const value = normalizeNumber(raw[key] ?? raw[field]);
      config[field] = validUsageMemoryValue(value, max) && value > 0 ? value : defaultValue;
    }
  }
  const defaults = storageDefaultsFor(raw);
  const legacy = defaults.canonicalKeysOnly ? undefined : raw;
  config.usageStatisticsPersistenceEnabled = normalizeBoolean(
    raw['usage-statistics-persistence-enabled'] ??
      legacy?.usageStatisticsPersistenceEnabled ??
      defaults.usageStatisticsPersistenceEnabled
  );
  config.usageStatisticsPersistIntervalSeconds = normalizeNumber(
    raw['usage-statistics-persist-interval-seconds'] ??
      legacy?.usageStatisticsPersistIntervalSeconds
  );
  config.usageStatisticsDetailRetentionDays = normalizeNumber(
    raw['usage-statistics-detail-retention-days'] ??
      legacy?.usageStatisticsDetailRetentionDays ??
      defaults.usageStatisticsDetailRetentionDays
  );
  config.usageStatisticsMaxStorageMegabytes = normalizeNumber(
    raw['usage-statistics-max-storage-megabytes'] ??
      legacy?.usageStatisticsMaxStorageMegabytes ??
      defaults.usageStatisticsMaxStorageMegabytes
  );
  config.requestLog = normalizeBoolean(
    raw['request-log'] ?? legacy?.requestLog ?? defaults.requestLog
  );
  config.requestBodyRelease = normalizeRequestBodyRelease(
    raw['request-body-release'] ?? raw.requestBodyRelease
  );
  config.requestBodyAudit = normalizeRequestBodyAudit(
    raw['request-body-audit'] ?? raw.requestBodyAudit
  );
  config.loggingToFile = normalizeBoolean(raw['logging-to-file'] ?? legacy?.loggingToFile);
  config.logsMaxTotalSizeMb = normalizeNumber(
    raw['logs-max-total-size-mb'] ?? legacy?.logsMaxTotalSizeMb ?? defaults.logsMaxTotalSizeMb
  );
  config.logsRetentionDays = normalizeNumber(
    raw['logs-retention-days'] ?? legacy?.logsRetentionDays ?? defaults.logsRetentionDays
  );
}

export function normalizePprof(pprof: Record<string, unknown>): PprofConfig {
  const management = pprof.management;
  return {
    enable: normalizeBoolean(pprof.enable),
    addr: normalizeString(pprof.addr),
    management: isRecord(management)
      ? {
          profiles: normalizeStringArray(management.profiles),
          formats: normalizeStringArray(management.formats),
          goToolAvailable: normalizeBoolean(
            management['go_tool_available'] ?? management.goToolAvailable
          ),
          graphvizAvailable: normalizeBoolean(
            management['graphviz_available'] ?? management.graphvizAvailable
          ),
          maxSeconds: normalizeNumber(management['max_seconds'] ?? management.maxSeconds),
        }
      : undefined,
  };
}
