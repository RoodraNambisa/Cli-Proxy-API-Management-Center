import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import {
  parseDisabledImageGenerationToolAction,
  parseDisabledImageGenerationToolError,
} from './images';
import { asRecord, parseBooleanValue, parseIntegerList } from './yaml';

export function readMaintenance(parsed: Record<string, unknown>) {
  const quotaExceeded = asRecord(parsed['quota-exceeded']);
  const authMaintenance = asRecord(parsed['auth-maintenance']);
  return {
    disabledImageGenerationToolFallback: parseBooleanValue(
      parsed['disabled-image-generation-tool-fallback'] ??
        parsed.disabledImageGenerationToolFallback
    ),
    disabledImageGenerationToolAction: parseDisabledImageGenerationToolAction(
      parsed['disabled-image-generation-tool-action'] ?? parsed.disabledImageGenerationToolAction
    ),
    disabledImageGenerationToolError: parseDisabledImageGenerationToolError(
      parsed['disabled-image-generation-tool-error'] ?? parsed.disabledImageGenerationToolError
    ),
    wsAuth: Boolean(parsed['ws-auth']),

    quotaAntigravityCredits: Boolean(quotaExceeded?.['antigravity-credits'] ?? true),

    authMaintenance: {
      enable: Boolean(authMaintenance?.enable),
      scanIntervalSeconds:
        authMaintenance?.['scan-interval-seconds'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.scanIntervalSeconds
          : String(authMaintenance['scan-interval-seconds'] ?? ''),
      deleteIntervalSeconds:
        authMaintenance?.['delete-interval-seconds'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.deleteIntervalSeconds
          : String(authMaintenance['delete-interval-seconds'] ?? ''),
      deleteStatusCodes:
        authMaintenance?.['delete-status-codes'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.deleteStatusCodes
          : parseIntegerList(authMaintenance['delete-status-codes']),
      deleteQuotaExceeded: Boolean(authMaintenance?.['delete-quota-exceeded']),
      quotaStrikeThreshold:
        authMaintenance?.['quota-strike-threshold'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.quotaStrikeThreshold
          : String(authMaintenance['quota-strike-threshold'] ?? ''),
      disableQuotaExceeded: Boolean(authMaintenance?.['disable-quota-exceeded']),
      disableQuotaStrikeThreshold:
        authMaintenance?.['disable-quota-strike-threshold'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.disableQuotaStrikeThreshold
          : String(authMaintenance['disable-quota-strike-threshold'] ?? ''),
    },
  };
}
