import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import { resolveAuthProvider } from '@/utils/quota';
import { codexRenewalIssue } from '@/domain/credentials/codexRenewal';
import {
  getCredentialStatusNote,
  isRuntimeOnlyAuthFile,
  isXaiProvider,
  normalizeProviderKey,
  QUOTA_PROVIDER_TYPES,
  type QuotaProviderType,
} from '../constants';

const criticalStates = new Set(['dead', 'interaction_required', 'reauth_required']);
const recoveryWarnings = new Set([
  'manual_recovery_required',
  'relogin_pending',
  'reauth_required',
  'interaction_required',
]);
const healthyMessages = new Set(['ok', 'healthy', 'ready', 'success', 'available']);

function resolveQuotaType(file: AuthFileItem, filter: QuotaProviderType | null) {
  const type = resolveAuthProvider(file) as QuotaProviderType;
  if (!QUOTA_PROVIDER_TYPES.has(type)) return null;
  return type === 'codex' || !filter || filter === type ? type : null;
}

export function describeCardProvider(file: AuthFileItem, filter: QuotaProviderType | null) {
  const providerKey = normalizeProviderKey(String(file.provider ?? file.type ?? 'unknown'));
  const isRuntimeOnly = isRuntimeOnlyAuthFile(file);
  const isRetiredGeminiCli = [file.provider, file.type].some(
    (value) => normalizeProviderKey(String(value ?? '')) === 'gemini-cli'
  );
  const isXai = isXaiProvider(providerKey);
  return {
    providerKey,
    isRuntimeOnly,
    isRetiredGeminiCli,
    isXai,
    isChatGptWeb: providerKey === 'chatgpt-web',
    isRetainedCodex:
      providerKey === 'codex' &&
      (file.retained_for_dependents === true || file.deletion_state === 'retained_for_dependents'),
    showModelsButton:
      !isRetiredGeminiCli && (!isRuntimeOnly || providerKey === 'aistudio' || isXai),
    quotaType: resolveQuotaType(file, filter),
  };
}

export type CardProvider = ReturnType<typeof describeCardProvider>;

export function readLifecycle(file: AuthFileItem) {
  const state = String(file.lifecycle_state ?? '')
    .trim()
    .toLowerCase();
  const credentialMode = String(file.credential_mode ?? '')
    .trim()
    .toLowerCase();
  return {
    state,
    critical: criticalStates.has(state),
    credentialMode,
    tokenOnly: file.token_only === true || credentialMode === 'token_only',
    sourceMissing: file.source_missing === true,
  };
}

export type Lifecycle = ReturnType<typeof readLifecycle>;

export function describeWebLifecycle(file: AuthFileItem, lifecycle: Lifecycle, t: TFunction) {
  const { state, critical, sourceMissing, tokenOnly } = lifecycle;
  const recovery =
    String(file.account_info_recovery_state ?? '')
      .trim()
      .toLowerCase() || 'idle';
  const recoveryKey = `auth_files.chatgpt_web_recovery_states.${recovery}`;
  const translatedRecovery = t(recoveryKey);
  const recoveryLabel = translatedRecovery === recoveryKey ? recovery : translatedRecovery;
  const recoveryWarning = recoveryWarnings.has(recovery);
  const stateKey = `auth_files.chatgpt_web_lifecycle_${state}`;
  const translated = state ? t(stateKey) : '';
  const label = translated && translated !== stateKey ? translated : state;

  // Critical states lead both views. Recovery can override the badge alone.
  const primary = critical
    ? label
    : sourceMissing
      ? t('auth_files.chatgpt_web_source_missing_state')
      : tokenOnly
        ? t('auth_files.chatgpt_web_token_only_state')
        : label;
  return {
    lifecycle,
    recovery,
    recoveryLabel,
    heading:
      critical || sourceMissing || tokenOnly || primary
        ? primary
        : t('auth_files.chatgpt_web_lifecycle_unknown'),
    badge:
      !critical && recoveryWarning
        ? recoveryLabel
        : state || sourceMissing || tokenOnly
          ? primary
          : undefined,
    warning: sourceMissing || tokenOnly || (!!state && state !== 'active') || recoveryWarning,
    imageQuotaState: String(file.quota_state ?? 'unknown')
      .trim()
      .toLowerCase(),
  };
}

export type WebLifecycle = ReturnType<typeof describeWebLifecycle>;

function readHttpStatus(file: AuthFileItem) {
  const raw = file.lastErrorStatusCode ?? file.last_error_status_code;
  const code =
    typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : 0;
  return Number.isFinite(code) && code > 0 ? code : undefined;
}

export function describeCardHealth(
  file: AuthFileItem,
  provider: CardProvider,
  web: WebLifecycle | undefined,
  t: TFunction
) {
  const { isRetiredGeminiCli, isRuntimeOnly, isRetainedCodex } = provider;
  const renewalIssue = codexRenewalIssue(file);
  const note = getCredentialStatusNote(file);
  const healthy = healthyMessages.has(note.toLowerCase());
  const httpStatus = readHttpStatus(file);
  const warning =
    !!renewalIssue ||
    isRetiredGeminiCli ||
    isRetainedCodex ||
    !!web?.warning ||
    !!httpStatus ||
    (!!note && !healthy);

  function badgeLabel() {
    if (renewalIssue && !file.disabled) return t('codex_renewal.' + renewalIssue);
    if (isRetiredGeminiCli) return t('auth_files.health_status_unsupported');
    if (isRuntimeOnly) return t('auth_files.type_virtual') || '虚拟认证文件';
    if (isRetainedCodex) return t('auth_files.retained_codex_state');
    if (file.disabled) return t('auth_files.health_status_disabled');
    if (web?.badge !== undefined) return web.badge;
    if (warning) return t('auth_files.health_status_warning');
    return note ? t('auth_files.health_status_healthy') : t('auth_files.status_toggle_label');
  }

  const tone: 'warning' | 'virtual' | 'disabled' | 'active' = isRetiredGeminiCli
    ? 'warning'
    : isRuntimeOnly
      ? 'virtual'
      : isRetainedCodex
        ? 'warning'
        : file.disabled
          ? 'disabled'
          : warning
            ? 'warning'
            : 'active';
  const message = isRetiredGeminiCli
    ? t('auth_files.gemini_cli_unsupported')
    : renewalIssue && healthy
      ? ''
      : note;
  return { label: badgeLabel(), tone, httpStatus, message: warning ? message : '' } as const;
}

export type CardHealth = ReturnType<typeof describeCardHealth>;
