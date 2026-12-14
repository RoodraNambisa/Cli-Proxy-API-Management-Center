import type { Config } from '@/types/config';

export function supportsLogManagementV2(raw?: Config['raw']) {
  return raw?.['log-management-v2-supported'] === true;
}

function limit(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function readLogManagementConfig(raw: Config['raw'] = {}) {
  const commercial = raw['commercial-mode'];
  const active = raw['commercial-mode-active'];
  const commercialMode = typeof commercial === 'boolean' ? commercial : undefined;
  const logManagementV2Supported = supportsLogManagementV2(raw);
  const retention = raw['request-log-retention'];
  const policy: Record<string, unknown> =
    logManagementV2Supported &&
    retention &&
    typeof retention === 'object' &&
    !Array.isArray(retention)
      ? (retention as Record<string, unknown>)
      : {};
  return {
    commercialMode,
    commercialModeActive: typeof active === 'boolean' ? active : commercialMode,
    logManagementV2Supported,
    requestErrorLog: !logManagementV2Supported || raw['request-error-log'] !== false,
    errorLogsMaxFiles: limit(raw['error-logs-max-files'], 10),
    requestLogRetention: {
      maxTotalSizeMb: limit(policy['max-total-size-mb'], 0),
      days: limit(policy.days, 0),
    },
  } satisfies Config;
}
