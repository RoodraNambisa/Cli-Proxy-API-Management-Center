import { historyKeys, type StorageFields, type StorageSource } from '@/domain/config/observabilityDefaults';
import {
  readUsageMemoryInput,
  usageMemoryMaxDetails,
  usageMemoryRetentionDays,
} from '@/domain/config/usageMemory';
import { readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { asRecord, parseBooleanValue, type YamlDocument } from './yaml';
import { readLogInteger } from '@/configuration/yaml/logPolicy';
import { captureLimits, readCaptureValues } from '@/domain/config/requestCapture';

function logLimit(document: YamlDocument, path: string, fallback: unknown) {
  const value = readLogInteger(document, path);
  return Number.isSafeInteger(value) ? value : fallback;
}

export function readStorageSource(
  document: YamlDocument,
  parsed: Record<string, unknown>,
  retention: unknown
): StorageSource {
  const requestLogRetention = asRecord(retention);
  // A late /config can change both the defaults and whether camelCase keys are active.
  // Keep only the provided scalars, including explicit false and zero, from this parse.
  const storage: StorageSource = { explicit: {}, legacy: {} };
  function readStorage<K extends keyof StorageFields>(
    field: K,
    value: unknown,
    convert: (value: unknown) => StorageFields[K],
    legacy?: unknown
  ) {
    if (value != null) storage.explicit[field] = convert(value);
    else if (legacy != null) storage.legacy[field] = convert(legacy);
  }
  readStorage('requestLog', parsed['request-log'], parseBooleanValue);
  readStorage('requestErrorLog', parsed['request-error-log'], parseBooleanValue);
  readStorage(
    'requestLogRetentionMaxTotalSizeMb',
    logLimit(
      document,
      'request-log-retention.max-total-size-mb',
      requestLogRetention?.['max-total-size-mb']
    ),
    String
  );
  readStorage(
    'requestLogRetentionDays',
    logLimit(document, 'request-log-retention.days', requestLogRetention?.days),
    String
  );
  for (const [field, key] of historyKeys) {
    if (field === 'usageStatisticsPersistenceEnabled') {
      readStorage(field, parsed[key], parseBooleanValue, parsed[field]);
    } else {
      const value =
        field === 'logsRetentionDays' || field === 'logsMaxTotalSizeMb'
          ? logLimit(document, key, parsed[key])
          : parsed[key];
      readStorage(field, value, String, parsed[field]);
    }
  }
  return storage;
}

export function readRequestCapture(document: YamlDocument, policy: unknown) {
  const capture = readCaptureValues(asRecord(policy));
  for (const { field, key } of captureLimits) {
    capture[field] = String(
      logLimit(document, 'remote-management.request-capture.' + key, capture[field])
    );
  }
  return capture;
}

export function readObservability(
  document: YamlDocument,
  parsed: Record<string, unknown>,
  errorLogsMaxFiles: unknown
) {
  const pprof = asRecord(parsed.pprof);
  const mode = String(readMergedYamlField(document, ['usage-correlation-id-mode']) ?? '')
    .trim()
    .toLowerCase();
  return {
    debug: Boolean(parsed.debug),
    commercialMode: Boolean(parsed['commercial-mode']),
    loggingToFile: Boolean(parsed['logging-to-file']),
    errorLogsMaxFiles: String(logLimit(document, 'error-logs-max-files', errorLogsMaxFiles ?? 10)),
    usageStatisticsEnabled: Boolean(parsed['usage-statistics-enabled']),
    usageStatisticsMemoryMaxDetails: readUsageMemoryInput(document, usageMemoryMaxDetails),
    usageStatisticsMemoryRetentionDays: readUsageMemoryInput(document, usageMemoryRetentionDays),
    usageCorrelationIdMode: mode === 'raw' || mode === 'off' ? mode : 'masked',
    pprofEnable: Boolean(pprof?.enable),
    pprofAddr: typeof pprof?.addr === 'string' ? pprof.addr : '',
  } as const;
}
