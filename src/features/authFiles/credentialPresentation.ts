import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import { parseTimestampMs } from '@/utils/timestamp';
import {
  getAuthFileIcon,
  getCredentialStatusNote,
  getTypeLabel,
  isRuntimeOnlyAuthFile,
  normalizeProviderKey,
  parseDisableCoolingValue,
  parsePriorityValue,
  type ResolvedTheme,
} from './constants';
import { codexRenewalIssue, codexSignInRequired, codexTarget } from '@/domain/credentials/codexRenewal';

export function codexPlanLabel(plan: string | null, t: TFunction) {
  if (!plan) return '';
  const key = 'codex_quota.plan_' + plan;
  const translated = t(key);
  return translated && translated !== key
    ? translated
    : plan.replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function describeCredentials(
  files: AuthFileItem[],
  theme: ResolvedTheme,
  t: TFunction,
  asOf: number
) {
  const labels = new Set<string>();
  const duplicate = new Set<string>();
  const suffixes = new Set<string>();
  const ambiguousSuffixes = new Set<string>();
  const entries = files.map((file, index) => {
    const authIndex = normalizeAuthIndex(file.auth_index ?? file.authIndex);
    const rowKey = JSON.stringify([
      file.name,
      file.credential_uid,
      file.config_ref?.id,
      authIndex ?? index,
    ]);
    const ref = file.config_ref;
    const provider = normalizeProviderKey(
      String(
        ref?.kind === 'interactions'
          ? 'gemini'
          : (ref?.kind ?? file.provider ?? file.type ?? 'unknown')
      )
    );
    const icon = getAuthFileIcon(provider, theme);
    const providerLabel = ref ? t('api_credentials.kinds.' + ref.kind) : getTypeLabel(t, provider);
    const label = ref
      ? file.display_name || ref.parent_name || providerLabel
      : file.name || authIndex || providerLabel;
    const shortName =
      !ref && file.email && label.startsWith('codex-') && label.includes(file.email)
        ? file.email
        : label;
    if (labels.has(shortName)) duplicate.add(shortName);
    labels.add(shortName);
    const identity = authIndex || ref?.id || '';
    const suffix = identity.slice(-8);
    if (suffixes.has(suffix)) ambiguousSuffixes.add(suffix);
    suffixes.add(suffix);
    return {
      file,
      ref,
      provider,
      providerLabel,
      icon,
      rowKey,
      authIndex,
      label,
      shortName,
      identity,
      suffix,
    };
  });
  return entries.map((row) => {
    const needsId =
      duplicate.has(row.shortName) ||
      (row.ref && (!row.file.display_name || /-apikey$/i.test(row.label)));
    const identifier = !needsId
      ? ''
      : ambiguousSuffixes.has(row.suffix)
        ? row.identity
        : row.suffix;
    const name = identifier ? row.label + ' · ' + identifier : row.label;
    return {
      ...row,
      name,
      identifier,
      status: rowStatus(row.file, t, asOf),
      priority: parsePriorityValue(row.file.priority) ?? 0,
      needsSignIn: codexSignInRequired(row.file) && !!codexTarget(row.file),
      source: t(
        row.ref || row.file.entry_kind === 'api'
          ? 'api_credentials.source_api'
          : 'api_credentials.source_file'
      ),
    };
  });
}

function rowStatus(file: AuthFileItem, t: TFunction, asOf: number) {
  const message = getCredentialStatusNote(file);
  const code = Number(
    file.lastErrorStatusCode ?? file.last_error_status_code ?? file.last_error?.http_status
  );
  const recovery = file.account_info_recovery_state;
  const disabled = file.disabled === true;
  const cooldown =
    parseDisableCoolingValue(file.cooldownActive ?? file.cooldown_active) &&
    parseTimestampMs(file.cooldownUntil ?? file.cooldown_until) > asOf;
  const issue = () => {
    if (
      file.retired ||
      [file.provider, file.type].some((v) => normalizeProviderKey(String(v)) === 'gemini-cli')
    )
      return t('auth_files.health_status_unsupported');
    if (file.retained_for_dependents || file.deletion_state === 'retained_for_dependents')
      return t('auth_files.retained_codex_state');
    const renewal = codexRenewalIssue(file);
    if (renewal) return t('codex_renewal.' + renewal);
    if (code > 0) return 'HTTP ' + code;
    if (cooldown) return t('credential_desk.cooldown');
    if (recovery && recovery !== 'idle')
      return t('auth_files.chatgpt_web_recovery_states.' + recovery, { defaultValue: recovery });
    if (file.source_missing) return t('auth_files.chatgpt_web_source_missing_state');
    if (file.lifecycle_state && file.lifecycle_state !== 'active')
      return t('auth_files.chatgpt_web_lifecycle_' + file.lifecycle_state, {
        defaultValue: file.lifecycle_state,
      });
    if (
      file.unavailable ||
      file.status === 'error' ||
      (message && !/^(ok|healthy|ready|success|available)$/i.test(message))
    )
      return t('credential_desk.problem');
    return '';
  };
  const warning = issue();
  const label = file.config_ref?.parent_disabled
    ? t('credential_desk.parent_disabled')
    : disabled
      ? t('auth_files.health_status_disabled')
      : warning ||
        (isRuntimeOnlyAuthFile(file) ? t('auth_files.type_virtual') : t('common.enabled'));
  return {
    label,
    warning,
    title: [label, disabled ? warning : '', message].filter(Boolean).join(' · '),
  };
}

export type CredentialRow = ReturnType<typeof describeCredentials>[number];
