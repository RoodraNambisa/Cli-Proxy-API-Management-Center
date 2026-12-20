import type {
  ChatGptWebAccountInfoConfig,
  ChatGptWebAccountInfoConfigPatch,
  ChatGptWebAccountInfoSnapshot,
} from '@/types';

export type AccountInfoDraft = {
  autoRefreshEnabled: boolean;
  diagnosticsEnabled: boolean;
  rawQuotaResponseEnabled: boolean;
  periodicMinutes: string;
  workers: string;
  queueSize: string;
  ttlMinutes: string;
  jitterSeconds: string;
  maxRetries: string;
};

export type AccountInfoField = keyof AccountInfoDraft;
export type AccountInfoNumericField = Exclude<
  AccountInfoField,
  'autoRefreshEnabled' | 'diagnosticsEnabled' | 'rawQuotaResponseEnabled'
>;
export type AccountInfoValidationErrors = Partial<Record<AccountInfoNumericField, string>>;
export const ACCOUNT_INFO_FIELDS = [
  {
    field: 'periodicMinutes',
    labelKey: 'periodic_refresh_minutes',
    configKey: 'periodic-refresh-minutes',
    min: 0,
    max: 10080,
    errorKey: 'chatgpt_web.account_info.validation_periodic',
  },
  {
    field: 'workers',
    labelKey: 'refresh_workers',
    configKey: 'refresh-workers',
    min: 1,
    max: 32,
    errorKey: 'chatgpt_web.account_info.validation_workers',
  },
  {
    field: 'queueSize',
    labelKey: 'refresh_queue_size',
    configKey: 'refresh-queue-size',
    min: 0,
    max: 10000,
    errorKey: 'chatgpt_web.account_info.validation_queue_size',
  },
  {
    field: 'ttlMinutes',
    labelKey: 'refresh_ttl_minutes',
    configKey: 'refresh-ttl-minutes',
    min: 1,
    max: 1440,
    errorKey: 'chatgpt_web.account_info.validation_ttl',
  },
  {
    field: 'jitterSeconds',
    labelKey: 'recovery_jitter_seconds',
    configKey: 'recovery-jitter-seconds',
    min: 0,
    max: 300,
    errorKey: 'chatgpt_web.account_info.validation_jitter',
  },
  {
    field: 'maxRetries',
    labelKey: 'max_retries',
    configKey: 'max-retries',
    min: 0,
    max: 10,
    errorKey: 'chatgpt_web.account_info.validation_retries',
  },
] as const satisfies ReadonlyArray<{
  field: AccountInfoNumericField;
  labelKey: string;
  configKey: keyof ChatGptWebAccountInfoConfig;
  min: number;
  max: number;
  errorKey: string;
}>;

export const DEFAULT_DRAFT: AccountInfoDraft = {
  autoRefreshEnabled: true,
  diagnosticsEnabled: false,
  rawQuotaResponseEnabled: false,
  periodicMinutes: '',
  workers: '4',
  queueSize: '256',
  ttlMinutes: '15',
  jitterSeconds: '30',
  maxRetries: '3',
};

export const toDraft = (snapshot: ChatGptWebAccountInfoSnapshot): AccountInfoDraft => {
  const periodicMinutes = snapshot.config['periodic-refresh-minutes'];
  return {
    autoRefreshEnabled: snapshot.config['auto-refresh-enabled'] !== false,
    diagnosticsEnabled: snapshot.config['diagnostics-enabled'] === true,
    rawQuotaResponseEnabled: snapshot.config['raw-quota-response-enabled'] === true,
    periodicMinutes:
      typeof periodicMinutes === 'number' && periodicMinutes > 0 ? String(periodicMinutes) : '',
    workers: String(snapshot.config['refresh-workers']),
    queueSize: String(snapshot.config['refresh-queue-size']),
    ttlMinutes: String(snapshot.config['refresh-ttl-minutes']),
    jitterSeconds: String(snapshot.config['recovery-jitter-seconds']),
    maxRetries: String(snapshot.config['max-retries']),
  };
};

export const parseInteger = (value: string, min: number, max: number): number | null => {
  const normalized = value.trim();
  if (normalized === '') return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
};

export const readConfig = (
  draft: AccountInfoDraft
): {
  config: ChatGptWebAccountInfoConfig | null;
  errors: AccountInfoValidationErrors;
} => {
  const errors: AccountInfoValidationErrors = {};
  const parsed = {
    'auto-refresh-enabled': draft.autoRefreshEnabled,
    'diagnostics-enabled': draft.diagnosticsEnabled,
    'raw-quota-response-enabled': draft.rawQuotaResponseEnabled,
  } as ChatGptWebAccountInfoConfig;
  for (const definition of ACCOUNT_INFO_FIELDS) {
    const rawValue = draft[definition.field];
    const value =
      definition.field === 'periodicMinutes' && rawValue.trim() === ''
        ? 0
        : parseInteger(rawValue, definition.min, definition.max);
    if (value === null) {
      errors[definition.field] = definition.errorKey;
    } else {
      parsed[definition.configKey] = value;
    }
  }
  return {
    config: Object.keys(errors).length === 0 ? parsed : null,
    errors,
  };
};

export const buildPatch = (
  next: ChatGptWebAccountInfoConfig,
  dirtyFields: ReadonlySet<AccountInfoField>
): ChatGptWebAccountInfoConfigPatch => {
  const patch: ChatGptWebAccountInfoConfigPatch = {};
  if (dirtyFields.has('autoRefreshEnabled')) {
    patch['auto-refresh-enabled'] = next['auto-refresh-enabled'];
  }
  if (dirtyFields.has('diagnosticsEnabled')) {
    patch['diagnostics-enabled'] = next['diagnostics-enabled'];
  }
  if (dirtyFields.has('rawQuotaResponseEnabled')) {
    patch['raw-quota-response-enabled'] = next['raw-quota-response-enabled'];
  }
  for (const definition of ACCOUNT_INFO_FIELDS) {
    if (dirtyFields.has(definition.field)) {
      patch[definition.configKey] = next[definition.configKey];
    }
  }
  return patch;
};

// A background snapshot replaces only fields that the user has not edited.
export function mergeDraft(
  current: AccountInfoDraft,
  nextDraft: AccountInfoDraft,
  dirtyFields: ReadonlySet<AccountInfoField>
) {
  const merged = { ...current };
  for (const definition of ACCOUNT_INFO_FIELDS) {
    if (!dirtyFields.has(definition.field)) {
      merged[definition.field] = nextDraft[definition.field];
    }
  }
  if (!dirtyFields.has('autoRefreshEnabled')) {
    merged.autoRefreshEnabled = nextDraft.autoRefreshEnabled;
  }
  if (!dirtyFields.has('diagnosticsEnabled')) {
    merged.diagnosticsEnabled = nextDraft.diagnosticsEnabled;
  }
  if (!dirtyFields.has('rawQuotaResponseEnabled')) {
    merged.rawQuotaResponseEnabled = nextDraft.rawQuotaResponseEnabled;
  }
  return merged;
}
