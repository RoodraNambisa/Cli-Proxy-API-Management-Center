import serverDefaults from '@/contracts/server-defaults.json';
import type { VisualConfigValidationErrors } from '@/types/visualConfig';

const capture = serverDefaults.requestCapture;
const defaultMemoryMiB = capture['max-memory-mib'];
const maxMemoryMiB = 16_384;

// Only the server ceilings belong to the document. A session is always started manually.
export const captureLimits = [
  {
    field: 'requestCaptureMaxDurationSeconds',
    key: 'max-duration-seconds',
    max: 86_400,
    defaultValue: capture['max-duration-seconds'],
  },
  {
    field: 'requestCaptureMaxRetentionSeconds',
    key: 'max-retention-seconds',
    max: 86_400,
    defaultValue: capture['max-retention-seconds'],
  },
  {
    field: 'requestCaptureMaxRecords',
    key: 'max-records',
    max: 100_000,
    defaultValue: capture['max-records'],
  },
  {
    field: 'requestCaptureMaxMemoryMiB',
    key: 'max-memory-mib',
    max: maxMemoryMiB,
    defaultValue: defaultMemoryMiB,
  },
  {
    field: 'requestCaptureMaxRecordKiB',
    key: 'max-record-kib',
    max: null,
    defaultValue: capture['max-record-kib'],
  },
  {
    field: 'requestCaptureMaxInFlight',
    key: 'max-in-flight',
    max: 100_000,
    defaultValue: capture['max-in-flight'],
  },
] as const;

type CaptureLimit = (typeof captureLimits)[number];
export type CaptureField = CaptureLimit['field'];
export type CaptureValues = { requestCaptureAllowed: boolean } & Record<CaptureField, string>;
export const captureFields = [
  'requestCaptureAllowed',
  ...captureLimits.map(({ field }) => field),
] as const;

export function supportsRequestCapture(raw?: Record<string, unknown>) {
  return raw?.['request-capture-supported'] === true;
}

export function readCaptureValues(policy?: Record<string, unknown> | null): CaptureValues {
  const limits = {} as Record<CaptureField, string>;
  for (const { field, key, defaultValue } of captureLimits) {
    // Show an explicit zero as written, including for limits that resolve to server defaults.
    limits[field] = String(policy?.[key] ?? defaultValue);
  }
  const allowed = policy?.allowed;
  // yaml.v3 also recognizes the legacy boolean spelling of an unquoted scalar.
  const disabled =
    allowed === false || (typeof allowed === 'string' && /^(false|off|no|n)$/i.test(allowed));
  return { requestCaptureAllowed: !disabled, ...limits };
}

export function captureMaximum(limit: CaptureLimit, values: CaptureValues) {
  if (limit.max !== null) return limit.max;
  const memory = Number(values.requestCaptureMaxMemoryMiB);
  return (
    (Number.isInteger(memory) && memory > 0 && memory <= maxMemoryMiB ? memory : defaultMemoryMiB) *
    1024
  );
}

export function captureValidationErrors(values: CaptureValues) {
  const errors: VisualConfigValidationErrors = {};
  for (const limit of captureLimits) {
    const value = values[limit.field].trim();
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      errors[limit.field] = 'non_negative_integer';
    } else if (Number(value) > captureMaximum(limit, values)) {
      errors[limit.field] = 'request_capture_range';
    }
  }
  return errors;
}

export function requireValidCaptureValues(values: CaptureValues) {
  const errors = captureValidationErrors(values);
  const invalid = captureLimits.find(({ field }) => errors[field]);
  if (invalid) {
    throw new Error(
      `remote-management.request-capture.${invalid.key} · 0–${captureMaximum(invalid, values)}`
    );
  }
}
