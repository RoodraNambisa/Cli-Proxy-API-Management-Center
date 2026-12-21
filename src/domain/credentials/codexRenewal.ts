import type {
  AuthFileItem,
  CodexRenewalFields,
  CodexRenewalState,
  CodexRecoveryStage,
} from '@/types/authFile';
import { parseTimestampMs } from '@/utils/timestamp';

const verdicts = [
  'codex_reauthorize_supported',
  'requires_sign_in',
  'adopted',
  'inference_verified',
  'renewal_verified',
] as const;
const dates = ['access_token_expires_at', 'next_refresh_after', 'renewal_verified_at'] as const;
const states = new Set<CodexRenewalState>([
  'sign_in_required',
  'expired_sign_in_required',
  'retry_scheduled',
  'awaiting_first_renewal',
  'renewal_verified',
  'refresh_outcome_unknown',
]);
const stages = new Set<CodexRecoveryStage>([
  'sign_in_required',
  'quota_blocked',
  'loaded',
  'inference_verified',
  'renewal_verified',
  'refresh_outcome_unknown',
]);

export const codexRenewalKeys = new Set<string>([
  ...verdicts,
  ...dates,
  'renewal_state',
  'recovery_stage',
  'refresh_error',
  'next_action',
]);

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const code = (value: unknown) =>
  /^[a-z][a-z0-9_.-]{0,63}$/i.test(text(value)) ? text(value) : undefined;

export function renewalTimestamp(value: unknown) {
  const input = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  const ms = typeof input === 'number' && input < 1e12 ? input * 1000 : parseTimestampMs(input);
  return Number.isFinite(ms) && ms > 0 && ms <= 8.64e15 ? ms : undefined;
}

// Only read the management summary, never token metadata or OAuth payloads.
export function normalizeCodexRenewal(entry: CodexRenewalFields): CodexRenewalFields {
  const fields: CodexRenewalFields = {};
  for (const key of verdicts) {
    if (typeof entry[key] === 'boolean') fields[key] = entry[key];
  }
  for (const key of dates) {
    if (renewalTimestamp(entry[key])) fields[key] = entry[key];
  }
  if (entry.renewal_state && states.has(entry.renewal_state))
    fields.renewal_state = entry.renewal_state;
  if (entry.recovery_stage && stages.has(entry.recovery_stage))
    fields.recovery_stage = entry.recovery_stage;
  if (entry.next_action === 'sign_in') fields.next_action = entry.next_action;
  const raw = entry.refresh_error;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const error: NonNullable<CodexRenewalFields['refresh_error']> = {};
    const id = code(raw.code);
    const stage = code(raw.stage);
    const message = text(raw.message);
    const status = raw.http_status;
    if (id) error.code = id;
    if (stage) error.stage = stage;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status < 600)
      error.http_status = status;
    // Do not render raw provider responses, callback URLs or token-shaped data.
    if (
      message &&
      message.length <= 256 &&
      !/https?:|bearer\s|(?:(?:access|refresh|id)[_-]?)?token\s*[:=]|sk-[\w-]{6,}|(?:cookie|api[_-]?key|authorization)\s*[:=]|[?&](?:code|state)=|[\r\n{}]|[\w-]{48}/i.test(
        message
      )
    )
      error.message = message;
    if (Object.keys(error).length) fields.refresh_error = error;
  }
  return fields;
}

const enabled = (value: unknown) => value === true || text(value).toLowerCase() === 'true';

export function isCodexOAuthFile(file: AuthFileItem) {
  if (
    text(file.provider ?? file.type).toLowerCase() !== 'codex' ||
    file.config_ref ||
    file.entry_kind === 'api' ||
    enabled(file.runtime_only ?? file.runtimeOnly) ||
    file.retired ||
    file.retained_for_dependents ||
    file.deletion_state === 'retained_for_dependents' ||
    enabled(file.using_api ?? file.usingApi)
  )
    return false;
  const mode = text(file.auth_mode ?? file.authMode).toLowerCase();
  const kind = text(file.auth_kind ?? file.authKind)
    .toLowerCase()
    .replace(/[-_]/g, '');
  return (!mode || mode === 'oauth') && (!kind || kind === 'oauth');
}

export function codexSignInRequired(file: AuthFileItem) {
  return (
    isCodexOAuthFile(file) &&
    (file.requires_sign_in === true ||
      file.next_action === 'sign_in' ||
      file.renewal_state === 'expired_sign_in_required' ||
      file.renewal_state === 'sign_in_required' ||
      file.recovery_stage === 'sign_in_required')
  );
}

// Do not infer a terminal verdict from a clock comparison or an HTTP error.
export function codexRenewalIssue(file: AuthFileItem) {
  if (!isCodexOAuthFile(file)) return;
  if (
    file.renewal_state === 'refresh_outcome_unknown' ||
    file.recovery_stage === 'refresh_outcome_unknown'
  )
    return 'refresh_outcome_unknown';
  if (codexSignInRequired(file))
    return file.renewal_state === 'expired_sign_in_required'
      ? 'expired_sign_in_required'
      : 'sign_in_required';
  if (file.recovery_stage === 'quota_blocked') return 'quota_blocked';
  if (file.renewal_state === 'retry_scheduled') return 'retry_scheduled';
}

const validTargetField = (value: string, limit: number) =>
  !!value &&
  value === value.trim() &&
  !/[\r\n\0]/.test(value) &&
  new TextEncoder().encode(value).length <= limit;

export function validVerificationModel(model: string) {
  return !/\p{Cc}/u.test(model) && new TextEncoder().encode(model.trim()).length <= 256;
}

export type CodexTarget = { name: string } | { auth_index: string };

export function codexTarget(file: AuthFileItem): CodexTarget | undefined {
  if (file.codex_reauthorize_supported !== true || !isCodexOAuthFile(file)) return;
  const name = file.name;
  if (typeof name === 'string' && name) {
    if (
      !validTargetField(name, 512) ||
      name.includes('\\') ||
      name.split('/').some((part) => !part || part === '.' || part === '..')
    )
      return;
    return { name };
  }
  const raw = file.auth_index ?? file.authIndex;
  const index =
    typeof raw === 'number' && Number.isSafeInteger(raw)
      ? String(raw)
      : typeof raw === 'string'
        ? raw
        : '';
  if (validTargetField(index, 128)) return { auth_index: index };
}
