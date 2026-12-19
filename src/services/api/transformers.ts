import { storageDefaultsFor } from '@/features/config/observabilityDefaults';
import {
  supportsUsageMemoryRetention,
  usageMemoryFields,
  validUsageMemoryValue,
} from '@/features/config/usageMemory';
import { readTierFields, readTierPolicy } from '@/utils/serviceTierPolicy';
import { CODEX_IMAGE_FIELD, normalizeCodexImageMode } from '@/utils/codexImageGeneration';
import { readModelOutputFormats } from '@/features/chatgptWeb/imageOutputFormats';
import { readCodexServiceTiers } from '@/utils/codexServiceTiers';
import { normalizeCredentialWeight } from '@/utils/credentialWeight';
import { normalizeClientApiKeyGroups } from '@/utils/apiKeyGroups';
import { readCodexStreamTimeout } from '@/utils/codexStreamTimeout';
import { readCodexBooleanPolicy, readCodexRequestCompression } from '@/utils/codexPolicy';
import { codexMediaField, normalizeCodexLiveMedia, normalizeMultimedia } from '@/utils/codexLiveMedia';
import { normalizeModelDisplayName } from '@/utils/modelDisplayName';
import { normalizeModelContextLength } from '@/utils/modelContextLength';
import { normalizeModelInputModalities } from '@/utils/modelInputModalities';
import { normalizeModelThinking } from '@/utils/modelThinking';
import { normalizeModelCompatibility } from '@/utils/modelCompatibility';
import { normalizeCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import {
  normalizeOAuthRequestScopedErrors,
  normalizeRequestScopedErrors,
} from '@/utils/requestScopedErrors';
import type {
  ApiKeyEntry,
  CloakConfig,
  GeminiKeyConfig,
  ModelAlias,
  OpenAIProviderConfig,
  ProviderKeyConfig,
} from '@/types';
import {
  CODEX_CUSTOM_MODEL_GROUPS,
  normalizeCooldownStatusCode,
  normalizeCodexFingerprintMode,
  normalizeCodexSessionIdentityPoolSize,
  normalizeCodexTurnStatePolicy,
  type CodexCustomModelConfig,
  type CodexCustomModelGroup,
  type Config,
  type NativeImageEndpointConfig,
} from '@/types/config';
import { normalizeAuthModelExclusionProviders } from '@/utils/authModelExclusions';
import { buildHeaderObject } from '@/utils/headers';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const normalizeBoolean = (value: unknown): boolean | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(trimmed)) return true;
    if (['false', '0', 'no', 'n', 'off'].includes(trimmed)) return false;
  }
  return Boolean(value);
};

const normalizeNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
};

const normalizeString = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return undefined;
  return String(value);
};

const normalizeStringArray = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  return value.map((item) => String(item ?? '').trim()).filter(Boolean);
};

const normalizeIntegerArray = (value: unknown): number[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized = value.reduce<number[]>((result, item) => {
    const parsed = normalizeNumber(item);
    if (parsed === undefined || !Number.isInteger(parsed)) {
      return result;
    }
    result.push(parsed);
    return result;
  }, []);

  return normalized.length > 0 ? normalized : [];
};

const normalizeFixedErrorCooldowns = (
  value: unknown
): Config['fixedErrorCooldowns'] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized = value.reduce<NonNullable<Config['fixedErrorCooldowns']>>((result, item) => {
    if (!isRecord(item)) return result;
    const statusCode = normalizeNumber(item['status-code'] ?? item.statusCode);
    const messageContains = normalizeString(item['message-contains'] ?? item.messageContains);
    const cooldownSeconds = normalizeNumber(item['cooldown-seconds'] ?? item.cooldownSeconds);
    const scopeRaw = normalizeString(item.scope);

    result.push({
      statusCode,
      messageContains: messageContains ?? '',
      cooldownSeconds,
      scope: scopeRaw === 'auth' || scopeRaw === 'model' ? scopeRaw : (scopeRaw ?? 'model'),
    });
    return result;
  }, []);

  return normalized.length > 0 ? normalized : [];
};

const normalizeNonRetryableErrors = (value: unknown): Config['nonRetryableErrors'] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized = value.reduce<NonNullable<Config['nonRetryableErrors']>>((result, item) => {
    if (!isRecord(item)) return result;
    result.push({
      statusCode: normalizeNumber(item['status-code'] ?? item.statusCode),
      type: normalizeString(item.type),
      code: normalizeString(item.code),
      messageContains: normalizeString(item['message-contains'] ?? item.messageContains),
    });
    return result;
  }, []);

  return normalized.length > 0 ? normalized : [];
};

const normalizeErrorResponseRewrites = (
  value: unknown
): Config['errorResponseRewrites'] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized = value.reduce<NonNullable<Config['errorResponseRewrites']>>((result, item) => {
    if (!isRecord(item)) return result;
    const responseBodyRaw = Object.prototype.hasOwnProperty.call(item, 'response-body')
      ? item['response-body']
      : item.responseBody;
    const entry: NonNullable<Config['errorResponseRewrites']>[number] = {
      statusCode: normalizeNumber(item['status-code'] ?? item.statusCode),
      messageContains: normalizeString(item['message-contains'] ?? item.messageContains),
      responseStatusCode: normalizeNumber(item['response-status-code'] ?? item.responseStatusCode),
    };
    const sources = normalizeStringArray(item.sources);
    const authPriorities = normalizeIntegerArray(item['auth-priorities'] ?? item.authPriorities);
    if (sources !== undefined) entry.sources = sources;
    if (authPriorities !== undefined) entry.authPriorities = authPriorities;
    if (isRecord(responseBodyRaw)) entry.responseBody = responseBodyRaw;
    result.push(entry);
    return result;
  }, []);

  return normalized.length > 0 ? normalized : [];
};

const normalizeAuthModelExclusions = (
  value: unknown
): Config['authModelExclusions'] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized = value.reduce<NonNullable<Config['authModelExclusions']>>((result, item) => {
    if (!isRecord(item)) return result;
    const providers = normalizeStringArray(item.providers);
    const entry: NonNullable<Config['authModelExclusions']>[number] = {
      models: normalizeStringArray(item.models),
      priorities: normalizeIntegerArray(item.priorities),
      keywordContains: normalizeStringArray(item['keyword-contains'] ?? item.keywordContains),
      disableImageGeneration: normalizeBoolean(
        item['disable-image-generation'] ?? item.disableImageGeneration
      ),
      disableImageGenerationPriorities: normalizeIntegerArray(
        item['disable-image-generation-priorities'] ?? item.disableImageGenerationPriorities
      ),
    };
    if (providers !== undefined) {
      entry.providers = normalizeAuthModelExclusionProviders(providers);
    }
    result.push(entry);
    return result;
  }, []);

  return normalized.length > 0 ? normalized : [];
};

const normalizeRoutingPriorityOverrides = (
  value: unknown
): Config['routingPriorityOverrides'] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized = value.reduce<NonNullable<Config['routingPriorityOverrides']>>(
    (result, item) => {
      if (!isRecord(item)) return result;
      const priority = normalizeNumber(item.priority);
      if (priority === undefined || !Number.isSafeInteger(priority)) return result;

      const strategy = normalizeString(item.strategy);
      const maxRetryCredentialsRaw = Object.prototype.hasOwnProperty.call(
        item,
        'max-retry-credentials'
      )
        ? item['max-retry-credentials']
        : item.maxRetryCredentials;
      const fillFirstRangeRaw = Object.prototype.hasOwnProperty.call(item, 'fill-first-range')
        ? item['fill-first-range']
        : item.fillFirstRange;
      const fillFirstPerAuthRpmRaw = Object.prototype.hasOwnProperty.call(
        item,
        'fill-first-per-auth-rpm'
      )
        ? item['fill-first-per-auth-rpm']
        : item.fillFirstPerAuthRpm;
      const perAuthRequestLimitRaw = Object.prototype.hasOwnProperty.call(
        item,
        'per-auth-request-limit'
      )
        ? item['per-auth-request-limit']
        : item.perAuthRequestLimit;
      const perAuthRequestWindowMinutesRaw = Object.prototype.hasOwnProperty.call(
        item,
        'per-auth-request-window-minutes'
      )
        ? item['per-auth-request-window-minutes']
        : item.perAuthRequestWindowMinutes;
      const entry: NonNullable<Config['routingPriorityOverrides']>[number] = { priority };
      const tier = readTierPolicy(item['service-tier-policy'] ?? item.serviceTierPolicy);
      if (tier) entry.serviceTierPolicy = tier;

      if (strategy) {
        entry.strategy = strategy;
      }
      if (maxRetryCredentialsRaw === null) {
        entry.maxRetryCredentials = null;
      } else {
        const maxRetryCredentials = normalizeNumber(maxRetryCredentialsRaw);
        if (
          maxRetryCredentials !== undefined &&
          Number.isSafeInteger(maxRetryCredentials) &&
          maxRetryCredentials >= 0
        ) {
          entry.maxRetryCredentials = maxRetryCredentials;
        }
      }
      if (fillFirstRangeRaw === null) {
        entry.fillFirstRange = null;
      } else {
        const fillFirstRange = normalizeNumber(fillFirstRangeRaw);
        if (
          fillFirstRange !== undefined &&
          Number.isSafeInteger(fillFirstRange) &&
          fillFirstRange >= 1
        ) {
          entry.fillFirstRange = fillFirstRange;
        }
      }
      if (fillFirstPerAuthRpmRaw === null) {
        entry.fillFirstPerAuthRpm = null;
      } else {
        const fillFirstPerAuthRpm = normalizeNumber(fillFirstPerAuthRpmRaw);
        if (
          fillFirstPerAuthRpm !== undefined &&
          Number.isSafeInteger(fillFirstPerAuthRpm) &&
          fillFirstPerAuthRpm >= 0
        ) {
          entry.fillFirstPerAuthRpm = fillFirstPerAuthRpm;
        }
      }
      if (perAuthRequestLimitRaw === null) {
        entry.perAuthRequestLimit = null;
      } else {
        const perAuthRequestLimit = normalizeNumber(perAuthRequestLimitRaw);
        if (
          perAuthRequestLimit !== undefined &&
          Number.isSafeInteger(perAuthRequestLimit) &&
          perAuthRequestLimit >= 0
        ) {
          entry.perAuthRequestLimit = perAuthRequestLimit;
        }
      }
      if (perAuthRequestWindowMinutesRaw === null) {
        entry.perAuthRequestWindowMinutes = null;
      } else {
        const perAuthRequestWindowMinutes = normalizeNumber(perAuthRequestWindowMinutesRaw);
        if (
          perAuthRequestWindowMinutes !== undefined &&
          Number.isSafeInteger(perAuthRequestWindowMinutes) &&
          perAuthRequestWindowMinutes >= 1
        ) {
          entry.perAuthRequestWindowMinutes = perAuthRequestWindowMinutes;
        }
      }
      const subscriptionOverridesRaw = item['subscription-overrides'] ?? item.subscriptionOverrides;
      if (Array.isArray(subscriptionOverridesRaw)) {
        const subscriptionOverrides = subscriptionOverridesRaw.reduce<
          NonNullable<typeof entry.subscriptionOverrides>
        >((subscriptionResult, subscriptionItem) => {
          if (!isRecord(subscriptionItem)) return subscriptionResult;
          const planTypes = normalizeStringArray(
            subscriptionItem['plan-types'] ?? subscriptionItem.planTypes
          );
          const credentials = normalizeStringArray(subscriptionItem.credentials);
          if (
            !planTypes?.length &&
            !normalizeStringArray(subscriptionItem.providers)?.length &&
            !credentials?.length
          )
            return subscriptionResult;

          const subscriptionEntry: NonNullable<typeof entry.subscriptionOverrides>[number] = {
            planTypes: planTypes ?? [],
          };
          if (credentials?.length) subscriptionEntry.credentials = credentials;
          const providers = normalizeStringArray(subscriptionItem.providers);
          if (providers?.length) {
            subscriptionEntry.providers = providers;
          }
          const subscriptionLimitRaw = Object.prototype.hasOwnProperty.call(
            subscriptionItem,
            'per-auth-request-limit'
          )
            ? subscriptionItem['per-auth-request-limit']
            : subscriptionItem.perAuthRequestLimit;
          if (subscriptionLimitRaw === null) {
            subscriptionEntry.perAuthRequestLimit = null;
          } else {
            const subscriptionLimit = normalizeNumber(subscriptionLimitRaw);
            if (
              subscriptionLimit !== undefined &&
              Number.isSafeInteger(subscriptionLimit) &&
              subscriptionLimit >= 0
            ) {
              subscriptionEntry.perAuthRequestLimit = subscriptionLimit;
            }
          }
          const subscriptionWindowRaw = Object.prototype.hasOwnProperty.call(
            subscriptionItem,
            'per-auth-request-window-minutes'
          )
            ? subscriptionItem['per-auth-request-window-minutes']
            : subscriptionItem.perAuthRequestWindowMinutes;
          if (subscriptionWindowRaw === null) {
            subscriptionEntry.perAuthRequestWindowMinutes = null;
          } else {
            const subscriptionWindow = normalizeNumber(subscriptionWindowRaw);
            if (
              subscriptionWindow !== undefined &&
              Number.isSafeInteger(subscriptionWindow) &&
              subscriptionWindow >= 1
            ) {
              subscriptionEntry.perAuthRequestWindowMinutes = subscriptionWindow;
            }
          }
          subscriptionResult.push(subscriptionEntry);
          return subscriptionResult;
        }, []);
        if (subscriptionOverrides.length > 0) {
          entry.subscriptionOverrides = subscriptionOverrides;
        }
      }

      result.push(entry);
      return result;
    },
    []
  );

  return normalized.length > 0 ? normalized : [];
};

const normalizeNativeImageEndpoint = (value: unknown): NativeImageEndpointConfig | undefined => {
  if (!isRecord(value)) return undefined;

  return {
    enabled: normalizeBoolean(value.enabled),
    models: normalizeStringArray(value.models),
    paramRules: normalizeStringArray(value['param-rules'] ?? value.paramRules),
    unsupportedModelStatusCode: normalizeNumber(
      value['unsupported-model-status-code'] ?? value.unsupportedModelStatusCode
    ),
    unsupportedModelMessage: normalizeString(
      value['unsupported-model-message'] ?? value.unsupportedModelMessage
    ),
  };
};

const normalizeRequestBodyAudit = (value: unknown): Config['requestBodyAudit'] | undefined => {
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

const normalizeRequestBodyRelease = (value: unknown): Config['requestBodyRelease'] | undefined => {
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

const normalizeCodexCustomModelGroups = (value: unknown): CodexCustomModelGroup[] => {
  if (!Array.isArray(value)) return [];

  const requested = new Set(
    value
      .map((item) =>
        String(item ?? '')
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
  );

  return CODEX_CUSTOM_MODEL_GROUPS.filter((group) => requested.has(group));
};

const normalizeCodexCustomModels = (value: unknown): CodexCustomModelConfig[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const indexById = new Map<string, number>();
  const models: CodexCustomModelConfig[] = [];

  value.forEach((item) => {
    if (!isRecord(item)) return;

    const id = String(item.id ?? '').trim();
    if (!id) return;

    const groups = normalizeCodexCustomModelGroups(item.groups);
    if (groups.length === 0) return;

    const displayNameRaw = item['display-name'] ?? item.displayName;
    const displayName = normalizeString(displayNameRaw)?.trim() || undefined;
    const key = id.toLowerCase();
    const existingIndex = indexById.get(key);

    if (existingIndex !== undefined) {
      const existing = models[existingIndex];
      const merged = new Set<CodexCustomModelGroup>(existing.groups);
      groups.forEach((group) => merged.add(group));
      existing.groups = CODEX_CUSTOM_MODEL_GROUPS.filter((group) => merged.has(group));
      if (!existing.displayName && displayName) {
        existing.displayName = displayName;
      }
      return;
    }

    indexById.set(key, models.length);
    models.push({
      id,
      displayName,
      groups,
    });
  });

  return models;
};

const normalizeModelAliases = (
  models: unknown,
  options: {
    preserveMatchingAliases?: boolean;
    supportsCompatibility?: boolean;
    supportsInputModalities?: boolean;
  } = {}
): ModelAlias[] => {
  if (!Array.isArray(models)) return [];
  return models
    .map((item) => {
      if (item === undefined || item === null) return null;
      if (typeof item === 'string') {
        const trimmed = item.trim();
        return trimmed ? ({ name: trimmed } satisfies ModelAlias) : null;
      }
      if (!isRecord(item)) return null;

      const name = item.name || item.id || item.model;
      if (!name) return null;
      const alias = item.alias || item.display_name;
      const displayName = normalizeModelDisplayName(
        Object.prototype.hasOwnProperty.call(item, 'display-name')
          ? item['display-name']
          : item.displayName
      );
      const priority = item.priority ?? item['priority'];
      const maxContextLength = normalizeModelContextLength(
        Object.prototype.hasOwnProperty.call(item, 'max-context-length')
          ? item['max-context-length']
          : item.maxContextLength
      );
      const testModel = item['test-model'] ?? item.testModel;
      const entry: ModelAlias = { ...item, name: String(name) };
      for (const key of [
        'id',
        'model',
        'alias',
        'display_name',
        'display-name',
        'displayName',
        'max-context-length',
        'maxContextLength',
        'priority',
        'test-model',
        'testModel',
      ]) {
        delete entry[key];
      }
      if (displayName !== undefined) entry.displayName = displayName;
      if (maxContextLength !== undefined) entry.maxContextLength = maxContextLength;
      if (options.supportsInputModalities) {
        const modalities = normalizeModelInputModalities(
          Object.prototype.hasOwnProperty.call(item, 'input-modalities')
            ? item['input-modalities']
            : item.inputModalities
        );
        delete entry['input-modalities'];
        delete entry.inputModalities;
        if (modalities !== undefined) entry.inputModalities = modalities;
      }
      const thinking = normalizeModelThinking(item.thinking);
      delete entry.thinking;
      if (thinking !== undefined) entry.thinking = thinking;
      if (options.supportsCompatibility !== false) {
        const isCompat = normalizeModelCompatibility(
          Object.prototype.hasOwnProperty.call(item, 'is-compat')
            ? item['is-compat']
            : item.isCompat
        );
        delete entry['is-compat'];
        delete entry.isCompat;
        if (isCompat !== undefined) entry.isCompat = isCompat;
      }
      if (alias && (options.preserveMatchingAliases || alias !== name)) {
        entry.alias = String(alias);
      }
      if (priority !== undefined) {
        const parsed = Number(priority);
        if (Number.isFinite(parsed)) {
          entry.priority = parsed;
        }
      }
      if (testModel) {
        entry.testModel = String(testModel);
      }
      return entry;
    })
    .filter(Boolean) as ModelAlias[];
};

const normalizeHeaders = (headers: unknown) => {
  if (!headers || typeof headers !== 'object') return undefined;
  const normalized = buildHeaderObject(
    Array.isArray(headers)
      ? (headers as Array<{ key: string; value: string }>)
      : (headers as Record<string, string | undefined | null>)
  );
  return Object.keys(normalized).length ? normalized : undefined;
};

const normalizeExcludedModels = (input: unknown): string[] => {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\n,]/)
      : [];
  const seen = new Set<string>();
  const normalized: string[] = [];

  rawList.forEach((item) => {
    const trimmed = String(item ?? '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    normalized.push(trimmed);
  });

  return normalized;
};

const normalizePrefix = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : undefined;
};

const normalizeAuthIndex = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : undefined;
};

const normalizeRequestRetryOverride = (record: Record<string, unknown> | null) =>
  normalizeCredentialRequestRetry(
    record && Object.prototype.hasOwnProperty.call(record, 'request-retry')
      ? record['request-retry']
      : record?.requestRetry
  );

const normalizeErrorRulesOverride = (record: Record<string, unknown> | null) =>
  normalizeRequestScopedErrors(
    record && Object.prototype.hasOwnProperty.call(record, 'request-scoped-errors')
      ? record['request-scoped-errors']
      : record?.requestScopedErrors
  );

const normalizeApiKeyEntry = (entry: unknown): ApiKeyEntry | null => {
  if (entry === undefined || entry === null) return null;
  const record = isRecord(entry) ? entry : null;
  const apiKey =
    record?.['api-key'] ??
    record?.apiKey ??
    record?.key ??
    (typeof entry === 'string' ? entry : '');
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return null;

  const proxyUrl = record ? (record['proxy-url'] ?? record.proxyUrl) : undefined;
  const headers = record ? normalizeHeaders(record.headers) : undefined;
  const authIndex = normalizeAuthIndex(
    record?.['auth-index'] ?? record?.authIndex ?? record?.['auth_index']
  );

  const result: ApiKeyEntry = {
    ...providerManagement(record),
    apiKey: trimmed,
    weight: normalizeCredentialWeight(record?.weight),
    proxyUrl: proxyUrl ? String(proxyUrl) : undefined,
    headers,
  };
  if (record && result.management) {
    if ('priority' in record) result.management.priority = record.priority;
    if ('models' in record) result.management.models = record.models;
  }
  if (authIndex) result.authIndex = authIndex;
  return result;
};

const normalizeProviderKeyConfig = (
  item: unknown,
  modelOptions: { preserveMatchingAliases?: boolean } = {}
): ProviderKeyConfig | null => {
  if (item === undefined || item === null) return null;
  const record = isRecord(item) ? item : null;
  const apiKey = record?.['api-key'] ?? record?.apiKey ?? (typeof item === 'string' ? item : '');
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return null;

  const config: ProviderKeyConfig = {
    ...providerManagement(record),
    apiKey: trimmed,
    weight: normalizeCredentialWeight(record?.weight),
  };
  config.proxyRegion = isRecord(record?.['proxy-region'])
    ? (record!['proxy-region'] as import('@/features/proxyIp/ProxyRegionFields').ProxyRegion)
    : undefined;
  config.requestRetry = normalizeRequestRetryOverride(record);
  config.requestScopedErrors = normalizeErrorRulesOverride(record);
  const priority = record?.priority ?? record?.['priority'];
  if (priority !== undefined && priority !== null && String(priority).trim() !== '') {
    const parsed = Number(priority);
    if (Number.isFinite(parsed)) {
      config.priority = parsed;
    }
  }
  const prefix = normalizePrefix(record?.prefix ?? record?.['prefix']);
  if (prefix) config.prefix = prefix;
  const baseUrl = record ? (record['base-url'] ?? record.baseUrl) : undefined;
  const proxyUrl = record ? (record['proxy-url'] ?? record.proxyUrl) : undefined;
  if (baseUrl) config.baseUrl = String(baseUrl);
  const websockets = normalizeBoolean(record?.websockets ?? record?.['websockets']);
  if (websockets !== undefined) config.websockets = websockets;
  if (proxyUrl) config.proxyUrl = String(proxyUrl);
  const headers = normalizeHeaders(record?.headers);
  if (headers) config.headers = headers;
  const models = normalizeModelAliases(record?.models, modelOptions);
  if (models.length) config.models = models;
  const excludedModels = normalizeExcludedModels(
    record?.['excluded-models'] ??
      record?.excludedModels ??
      record?.['excluded_models'] ??
      record?.excluded_models
  );
  if (excludedModels.length) config.excludedModels = excludedModels;
  const authIndex = normalizeAuthIndex(
    record?.['auth-index'] ?? record?.authIndex ?? record?.['auth_index']
  );
  if (authIndex) config.authIndex = authIndex;

  const cloakRaw = record?.cloak;
  if (isRecord(cloakRaw)) {
    const cloak: CloakConfig = {};
    const mode = cloakRaw.mode ?? cloakRaw['mode'];
    if (typeof mode === 'string' && mode.trim()) {
      cloak.mode = mode.trim();
    }
    const strictMode = normalizeBoolean(
      cloakRaw['strict-mode'] ?? cloakRaw.strictMode ?? cloakRaw.strict_mode
    );
    if (strictMode !== undefined) {
      cloak.strictMode = strictMode;
    }
    const sensitiveWords = normalizeExcludedModels(
      cloakRaw['sensitive-words'] ?? cloakRaw.sensitiveWords ?? cloakRaw.sensitive_words
    );
    if (sensitiveWords.length) {
      cloak.sensitiveWords = sensitiveWords;
    }
    if (Object.keys(cloak).length) {
      config.cloak = cloak;
    }
  }

  return config;
};

const normalizeGeminiKeyConfig = (item: unknown): GeminiKeyConfig | null => {
  if (item === undefined || item === null) return null;
  const record = isRecord(item) ? item : null;
  let apiKey = record?.['api-key'] ?? record?.apiKey;
  if (!apiKey && typeof item === 'string') {
    apiKey = item;
  }
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return null;

  const config: GeminiKeyConfig = {
    ...providerManagement(record),
    apiKey: trimmed,
    weight: normalizeCredentialWeight(record?.weight),
  };
  config.requestRetry = normalizeRequestRetryOverride(record);
  config.requestScopedErrors = normalizeErrorRulesOverride(record);
  const priority = record?.priority ?? record?.['priority'];
  if (priority !== undefined && priority !== null && String(priority).trim() !== '') {
    const parsed = Number(priority);
    if (Number.isFinite(parsed)) {
      config.priority = parsed;
    }
  }
  const prefix = normalizePrefix(record?.prefix ?? record?.['prefix']);
  if (prefix) config.prefix = prefix;
  const baseUrl = record ? (record['base-url'] ?? record.baseUrl ?? record['base_url']) : undefined;
  if (baseUrl) config.baseUrl = String(baseUrl);
  const proxyUrl = record
    ? (record['proxy-url'] ?? record.proxyUrl ?? record['proxy_url'])
    : undefined;
  if (proxyUrl) config.proxyUrl = String(proxyUrl);
  const models = normalizeModelAliases(record?.models);
  if (models.length) config.models = models;
  const headers = normalizeHeaders(record?.headers);
  if (headers) config.headers = headers;
  const excludedModels = normalizeExcludedModels(
    record?.['excluded-models'] ?? record?.excludedModels
  );
  if (excludedModels.length) config.excludedModels = excludedModels;
  const authIndex = normalizeAuthIndex(
    record?.['auth-index'] ?? record?.authIndex ?? record?.['auth_index']
  );
  if (authIndex) config.authIndex = authIndex;
  return config;
};

const normalizeCodexAlphaSearch = (value: unknown): boolean | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw new Error('alpha-search must be a boolean');
  return value;
};

const normalizeCodexKeyConfig = (item: unknown, codex = true): ProviderKeyConfig | null => {
  const config = normalizeProviderKeyConfig(item);
  if (!config) return null;
  const raw = isRecord(item)
    ? Object.prototype.hasOwnProperty.call(item, 'alpha-search')
      ? item['alpha-search']
      : item.alphaSearch
    : undefined;
  const alphaSearch = normalizeCodexAlphaSearch(raw);
  if (alphaSearch !== undefined) config.alphaSearch = alphaSearch;
  if (codex && isRecord(item)) {
    const mode = normalizeCodexImageMode(item[CODEX_IMAGE_FIELD] ?? item.disableImageGeneration);
    if (mode !== null) config.disableImageGeneration = mode;
  }
  return config;
};

const normalizeOpenAIProvider = (provider: unknown): OpenAIProviderConfig | null => {
  if (!isRecord(provider)) return null;
  const name = provider.name || provider.id;
  const baseUrl = provider['base-url'] ?? provider.baseUrl;
  if (!name || !baseUrl) return null;

  let apiKeyEntries: ApiKeyEntry[] = [];
  if (Array.isArray(provider['api-key-entries'])) {
    apiKeyEntries = provider['api-key-entries']
      .map((entry) => normalizeApiKeyEntry(entry))
      .filter(Boolean) as ApiKeyEntry[];
  } else if (Array.isArray(provider['api-keys'])) {
    apiKeyEntries = provider['api-keys']
      .map((key) => normalizeApiKeyEntry({ 'api-key': key }))
      .filter(Boolean) as ApiKeyEntry[];
  }

  const headers = normalizeHeaders(provider.headers);
  const models = normalizeModelAliases(provider.models, {
    supportsCompatibility: false,
    supportsInputModalities: true,
  });
  const priority = provider.priority ?? provider['priority'];
  const testModel = provider['test-model'] ?? provider.testModel;

  const result: OpenAIProviderConfig = {
    ...providerManagement(provider),
    name: String(name),
    requestRetry: normalizeRequestRetryOverride(provider),
    requestScopedErrors: normalizeErrorRulesOverride(provider),
    baseUrl: String(baseUrl),
    apiKeyEntries,
  };

  const prefix = normalizePrefix(provider.prefix ?? provider['prefix']);
  if (prefix) result.prefix = prefix;
  if (headers) result.headers = headers;
  if (models.length) result.models = models;
  if (priority !== undefined) result.priority = Number(priority);
  if (testModel) result.testModel = String(testModel);
  const authIndex = normalizeAuthIndex(
    provider['auth-index'] ?? provider.authIndex ?? provider['auth_index']
  );
  if (authIndex) result.authIndex = authIndex;
  return result;
};

export function readOauthProviderMap(
  payload: unknown,
  field: 'oauth-excluded-models' | 'oauth-model-alias'
): Record<string, unknown> | undefined {
  if (!isRecord(payload)) return undefined;
  const alternate = field === 'oauth-excluded-models' ? 'oauthExcludedModels' : 'oauthModelAlias';
  // A present but empty wrapper means no configuration, not a provider name.
  for (const key of [field, alternate, 'items']) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) continue;
    const value = payload[key];
    return isRecord(value) ? value : undefined;
  }
  return payload;
}

export const normalizeOauthExcluded = (payload: unknown): Record<string, string[]> | undefined => {
  const source = readOauthProviderMap(payload, 'oauth-excluded-models');
  if (!source) return undefined;
  const map: Record<string, string[]> = {};
  Object.entries(source).forEach(([provider, models]) => {
    const key = provider.trim();
    if (!key || (!Array.isArray(models) && typeof models !== 'string')) return;
    const normalized = normalizeExcludedModels(models);
    map[key.toLowerCase()] = normalized;
  });
  return map;
};

/**
 * Normalize the /config response.
 */
export const normalizeConfigResponse = (raw: unknown): Config => {
  const config: Config = { raw: isRecord(raw) ? raw : {} };
  if (!isRecord(raw)) {
    return config;
  }

  if (raw['runtime-role'] === 'sentinel-solver' || raw['runtime-role'] === 'proxy')
    config.runtimeRole = raw['runtime-role'];
  if (isRecord(raw['sentinel-solver']))
    config.sentinelSolver = raw['sentinel-solver'] as unknown as Config['sentinelSolver'];

  config.debug = normalizeBoolean(raw.debug);
  const proxyUrl = raw['proxy-url'] ?? raw.proxyUrl;
  config.proxyUrl =
    typeof proxyUrl === 'string'
      ? proxyUrl
      : proxyUrl === undefined || proxyUrl === null
        ? undefined
        : String(proxyUrl);
  const requestRetry = raw['request-retry'] ?? raw.requestRetry;
  config.requestRetry = normalizeNumber(requestRetry);
  const maxRetryCredentials = raw['max-retry-credentials'] ?? raw.maxRetryCredentials;
  config.maxRetryCredentials = normalizeNumber(maxRetryCredentials);
  const maxRetryInterval = raw['max-retry-interval'] ?? raw.maxRetryInterval;
  config.maxRetryInterval = normalizeNumber(maxRetryInterval);

  const quota = raw['quota-exceeded'] ?? raw.quotaExceeded;
  if (isRecord(quota)) {
    config.quotaExceeded = {
      antigravityCredits: normalizeBoolean(
        quota['antigravity-credits'] ?? quota.antigravityCredits
      ),
    };
  }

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
  const legacy: Record<string, unknown> = defaults.canonicalKeysOnly ? {} : raw;
  config.usageStatisticsPersistenceEnabled = normalizeBoolean(
    raw['usage-statistics-persistence-enabled'] ??
      legacy.usageStatisticsPersistenceEnabled ??
      defaults.usageStatisticsPersistenceEnabled
  );
  config.usageStatisticsPersistIntervalSeconds = normalizeNumber(
    raw['usage-statistics-persist-interval-seconds'] ?? legacy.usageStatisticsPersistIntervalSeconds
  );
  config.usageStatisticsDetailRetentionDays = normalizeNumber(
    raw['usage-statistics-detail-retention-days'] ??
      legacy.usageStatisticsDetailRetentionDays ??
      defaults.usageStatisticsDetailRetentionDays
  );
  config.usageStatisticsMaxStorageMegabytes = normalizeNumber(
    raw['usage-statistics-max-storage-megabytes'] ??
      legacy.usageStatisticsMaxStorageMegabytes ??
      defaults.usageStatisticsMaxStorageMegabytes
  );
  config.requestLog = normalizeBoolean(
    raw['request-log'] ?? legacy.requestLog ?? defaults.requestLog
  );
  config.requestBodyRelease = normalizeRequestBodyRelease(
    raw['request-body-release'] ?? raw.requestBodyRelease
  );
  config.requestBodyAudit = normalizeRequestBodyAudit(
    raw['request-body-audit'] ?? raw.requestBodyAudit
  );
  config.loggingToFile = normalizeBoolean(raw['logging-to-file'] ?? legacy.loggingToFile);
  config.logsMaxTotalSizeMb = normalizeNumber(
    raw['logs-max-total-size-mb'] ?? legacy.logsMaxTotalSizeMb ?? defaults.logsMaxTotalSizeMb
  );
  config.logsRetentionDays = normalizeNumber(
    raw['logs-retention-days'] ?? legacy.logsRetentionDays ?? defaults.logsRetentionDays
  );
  config.wsAuth = normalizeBoolean(raw['ws-auth'] ?? raw.wsAuth);
  config.forceModelPrefix = normalizeBoolean(raw['force-model-prefix'] ?? raw.forceModelPrefix);
  config.noCooldownStatusCodes = normalizeIntegerArray(
    raw['no-cooldown-status-codes'] ?? raw.noCooldownStatusCodes
  );
  config.fixedErrorCooldowns = normalizeFixedErrorCooldowns(
    raw['fixed-error-cooldowns'] ?? raw.fixedErrorCooldowns
  );
  config.errorResponseRewrites = normalizeErrorResponseRewrites(
    raw['error-response-rewrites'] ?? raw.errorResponseRewrites
  );
  config.nonRetryableErrors = normalizeNonRetryableErrors(
    raw['non-retryable-errors'] ?? raw.nonRetryableErrors
  );
  config.oauthRequestScopedErrors = normalizeOAuthRequestScopedErrors(
    Object.prototype.hasOwnProperty.call(raw, 'oauth-request-scoped-errors')
      ? raw['oauth-request-scoped-errors']
      : raw.oauthRequestScopedErrors
  );
  config.authModelExclusions = normalizeAuthModelExclusions(
    raw['auth-model-exclusions'] ?? raw.authModelExclusions
  );
  config.disabledImageGenerationToolFallback = normalizeBoolean(
    raw['disabled-image-generation-tool-fallback'] ?? raw.disabledImageGenerationToolFallback
  );
  config.disabledImageGenerationToolAction = normalizeString(
    raw['disabled-image-generation-tool-action'] ?? raw.disabledImageGenerationToolAction
  );
  const disabledImageGenerationToolError =
    raw['disabled-image-generation-tool-error'] ?? raw.disabledImageGenerationToolError;
  if (isRecord(disabledImageGenerationToolError)) {
    config.disabledImageGenerationToolError = {
      statusCode: normalizeNumber(
        disabledImageGenerationToolError['status-code'] ??
          disabledImageGenerationToolError.statusCode
      ),
      message: normalizeString(disabledImageGenerationToolError.message),
      type: normalizeString(disabledImageGenerationToolError.type),
      code: normalizeString(disabledImageGenerationToolError.code),
    };
  }
  const remoteManagement = raw['remote-management'] ?? raw.remoteManagement;
  if (isRecord(remoteManagement)) {
    const authFilesPagination =
      remoteManagement['auth-files-pagination'] ?? remoteManagement.authFilesPagination;
    const liveLogs = remoteManagement['live-logs'] ?? remoteManagement.liveLogs;
    const diagnostics = remoteManagement.diagnostics;
    config.remoteManagement = {
      allowRemote: normalizeBoolean(
        remoteManagement['allow-remote'] ?? remoteManagement.allowRemote
      ),
      secretKey: normalizeString(remoteManagement['secret-key'] ?? remoteManagement.secretKey),
      disableControlPanel: normalizeBoolean(
        remoteManagement['disable-control-panel'] ?? remoteManagement.disableControlPanel
      ),
      accessPath: normalizeString(remoteManagement['access-path'] ?? remoteManagement.accessPath),
      panelGithubRepository: normalizeString(
        remoteManagement['panel-github-repository'] ??
          remoteManagement.panelGithubRepository ??
          remoteManagement['panel-repo'] ??
          remoteManagement.panelRepo
      ),
      ...(isRecord(authFilesPagination)
        ? {
            authFilesPagination: {
              enabled: normalizeBoolean(
                authFilesPagination.enabled ?? authFilesPagination['enabled']
              ),
            },
          }
        : {}),
      ...(isRecord(liveLogs)
        ? {
            liveLogs: {
              enabled: normalizeBoolean(liveLogs.enabled ?? liveLogs['enabled']),
            },
          }
        : {}),
      ...(isRecord(diagnostics)
        ? {
            diagnostics: {
              detailLevel: normalizeString(diagnostics['detail-level'] ?? diagnostics.detailLevel),
            },
          }
        : {}),
    };
  }
  if (raw.multimedia != null) config.multimedia = normalizeMultimedia(raw.multimedia);
  const codex = raw.codex;
  if (isRecord(codex)) {
    const liveEnabled = Object.prototype.hasOwnProperty.call(codex, 'live-enabled')
      ? codex['live-enabled']
      : codex.liveEnabled;
    if (liveEnabled != null && typeof liveEnabled !== 'boolean') {
      throw new Error('codex.live-enabled must be a boolean');
    }
    config.codex = {
      baseUrl: normalizeString(codex['base-url'] ?? codex.baseUrl),
      allowClientServiceTier: readCodexBooleanPolicy(
        codex,
        'allow-client-service-tier',
        'allowClientServiceTier'
      ),
      upstreamRequestCompression: readCodexRequestCompression(codex),
      serviceTierRules: readCodexServiceTiers(codex['service-tier-rules']).map(
        ({ models, tiers, defaultTier }) => ({ models, tiers, default: defaultTier })
      ),
      liveEnabled: liveEnabled ?? false,
      liveMediaRelay: normalizeCodexLiveMedia(
        codexMediaField(codex, 'live-media-relay', 'liveMediaRelay')
      ),
      optimizeMultiAgentV2: readCodexBooleanPolicy(
        codex,
        'optimize-multi-agent-v2',
        'optimizeMultiAgentV2'
      ),
      passthroughPromptCacheKey: readCodexBooleanPolicy(
        codex,
        'passthrough-prompt-cache-key',
        'passthroughPromptCacheKey'
      ),
      streamBootstrapTimeout: readCodexStreamTimeout(codex),
      responseSteering:
        'response-steering' in codex || 'responseSteering' in codex
          ? readCodexBooleanPolicy(codex, 'response-steering', 'responseSteering')
          : undefined,
      streamBootstrapBuffering: readCodexBooleanPolicy(
        codex,
        'stream-bootstrap-buffering',
        'streamBootstrapBuffering'
      ),
      estimateClaudeInputTokens: readCodexBooleanPolicy(
        codex,
        'estimate-claude-input-tokens',
        'estimateClaudeInputTokens'
      ),
      autoCookie: readCodexBooleanPolicy(codex, 'auto-cookie', 'autoCookie'),
      autoCookieOverride: readCodexBooleanPolicy(
        codex,
        'auto-cookie-override',
        'autoCookieOverride'
      ),
      observeQuota: readCodexBooleanPolicy(codex, 'observe-quota', 'observeQuota'),
      orphanDelegationCompatibility: readCodexBooleanPolicy(
        codex,
        'orphan-delegation-compatibility',
        'orphanDelegationCompatibility'
      ),
      identityConfuse: normalizeBoolean(codex['identity-confuse'] ?? codex.identityConfuse),
      identityConfuseRequireSessionAffinity:
        codex['identity-confuse-require-session-affinity'] !== false,
      identityConfuseRestoreResponse: codex['identity-confuse-restore-response'] !== false,
      spoofSessionIdentity: normalizeBoolean(
        codex['spoof-session-identity'] ?? codex.spoofSessionIdentity
      ),
      turnStatePolicy: normalizeCodexTurnStatePolicy(
        codex['turn-state-policy'] ?? codex.turnStatePolicy
      ),
      enforceSoftwareIdentity:
        codex['enforce-software-identity'] === undefined &&
        codex.enforceSoftwareIdentity === undefined
          ? true
          : normalizeBoolean(codex['enforce-software-identity'] ?? codex.enforceSoftwareIdentity),
    };
  }
  const codexFingerprint = raw['codex-fingerprint'] ?? raw.codexFingerprint;
  if (isRecord(codexFingerprint)) {
    config.codexFingerprint = {
      ja3: normalizeBoolean(codexFingerprint.ja3 ?? codexFingerprint.JA3),
      forceHTTP1: normalizeBoolean(
        codexFingerprint['force-http1'] ??
          codexFingerprint.forceHTTP1 ??
          codexFingerprint.forceHttp1
      ),
      imagesForceHTTP1: normalizeBoolean(
        codexFingerprint['images-force-http1'] ??
          codexFingerprint.imagesForceHTTP1 ??
          codexFingerprint.imagesForceHttp1
      ),
      sessionIdentityPoolSize: normalizeCodexSessionIdentityPoolSize(
        codexFingerprint['session-identity-pool-size'] ?? codexFingerprint.sessionIdentityPoolSize
      ),
      defaultMode: normalizeCodexFingerprintMode(
        codexFingerprint['default-mode'] ?? codexFingerprint.defaultMode
      ),
    };
  }
  if (isRecord(raw.xai)) config.xai = { ...raw.xai };

  const codexHeaderDefaults = raw['codex-header-defaults'] ?? raw.codexHeaderDefaults;
  if (isRecord(codexHeaderDefaults)) {
    config.codexHeaderDefaults = {
      userAgent: normalizeString(
        codexHeaderDefaults['user-agent'] ?? codexHeaderDefaults.userAgent
      ),
      betaFeatures: normalizeString(
        codexHeaderDefaults['beta-features'] ?? codexHeaderDefaults.betaFeatures
      ),
      originator: normalizeString(codexHeaderDefaults.originator),
    };
  }
  const pprof = raw.pprof;
  if (isRecord(pprof)) {
    const management = pprof.management;
    config.pprof = {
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
  const authMaintenance = raw['auth-maintenance'] ?? raw.authMaintenance;
  if (isRecord(authMaintenance)) {
    config.authMaintenance = {
      enable: normalizeBoolean(authMaintenance.enable),
      scanIntervalSeconds: normalizeNumber(
        authMaintenance['scan-interval-seconds'] ?? authMaintenance.scanIntervalSeconds
      ),
      deleteIntervalSeconds: normalizeNumber(
        authMaintenance['delete-interval-seconds'] ?? authMaintenance.deleteIntervalSeconds
      ),
      deleteStatusCodes: normalizeIntegerArray(
        authMaintenance['delete-status-codes'] ?? authMaintenance.deleteStatusCodes
      ),
      deleteQuotaExceeded: normalizeBoolean(
        authMaintenance['delete-quota-exceeded'] ?? authMaintenance.deleteQuotaExceeded
      ),
      quotaStrikeThreshold: normalizeNumber(
        authMaintenance['quota-strike-threshold'] ?? authMaintenance.quotaStrikeThreshold
      ),
      disableQuotaExceeded: normalizeBoolean(
        authMaintenance['disable-quota-exceeded'] ?? authMaintenance.disableQuotaExceeded
      ),
      disableQuotaStrikeThreshold: normalizeNumber(
        authMaintenance['disable-quota-strike-threshold'] ??
          authMaintenance.disableQuotaStrikeThreshold
      ),
    };
  }
  const streaming = raw.streaming;
  if (isRecord(streaming)) {
    config.streaming = {
      keepaliveSeconds: normalizeNumber(
        streaming['keepalive-seconds'] ?? streaming.keepaliveSeconds
      ),
      bootstrapRetries: normalizeNumber(
        streaming['bootstrap-retries'] ?? streaming.bootstrapRetries
      ),
      enableStreamFlush: normalizeBoolean(
        streaming['enable-stream-flush'] ?? streaming.enableStreamFlush
      ),
      streamFlushIntervalMs: normalizeNumber(
        streaming['stream-flush-interval-ms'] ??
          streaming.streamFlushIntervalMs ??
          streaming.streamFlushIntervalMS
      ),
      streamFlushMinBytes: normalizeNumber(
        streaming['stream-flush-min-bytes'] ?? streaming.streamFlushMinBytes
      ),
      trustUpstreamSSE: normalizeBoolean(
        streaming['trust-upstream-sse'] ?? streaming.trustUpstreamSSE ?? streaming.trustUpstreamSse
      ),
    };
  }
  const images = raw.images;
  if (isRecord(images)) {
    const codexModel = images['codex-model'] ?? images.codexModel;
    const imageModel = images['image-model'] ?? images.imageModel;
    const native = isRecord(images.native) ? images.native : undefined;
    const nativeGenerations = normalizeNativeImageEndpoint(native?.generations);
    const nativeEdits = normalizeNativeImageEndpoint(native?.edits);
    const chatgptWeb = isRecord(images['chatgpt-web'])
      ? images['chatgpt-web']
      : isRecord(images.chatgptWeb)
        ? images.chatgptWeb
        : undefined;
    config.images = {
      imageModels: normalizeStringArray(images['image-models'] ?? images.imageModels),
      codexModel:
        typeof codexModel === 'string'
          ? codexModel
          : codexModel === undefined || codexModel === null
            ? undefined
            : String(codexModel),
      imageModel:
        typeof imageModel === 'string'
          ? imageModel
          : imageModel === undefined || imageModel === null
            ? undefined
            : String(imageModel),
      enableFreePlanImageModel: normalizeBoolean(
        images['enable-free-plan-image-model'] ?? images.enableFreePlanImageModel
      ),
      codexRequestTimeoutSeconds: normalizeNumber(
        images['codex-request-timeout-seconds'] ?? images.codexRequestTimeoutSeconds
      ),
      enableNAggregation: normalizeBoolean(
        images['enable-n-aggregation'] ?? images.enableNAggregation
      ),
      enableStreamFlush: normalizeBoolean(
        images['enable-stream-flush'] ?? images.enableStreamFlush
      ),
      unsupportedStatusCode: normalizeNumber(
        images['unsupported-status-code'] ?? images.unsupportedStatusCode
      ),
      overrideUnsupportedParams: normalizeBoolean(
        images['override-unsupported-params'] ?? images.overrideUnsupportedParams
      ),
      overrideResponseFormatUrl: normalizeBoolean(
        images['override-response-format-url'] ??
          images.overrideResponseFormatUrl ??
          images.overrideResponseFormatURL
      ),
      responseFormatUrlDataUrl: normalizeBoolean(
        images['response-format-url-data-url'] ??
          images.responseFormatUrlDataUrl ??
          images.responseFormatURLDataURL
      ),
      overrideTransparentBackground: normalizeBoolean(
        images['override-transparent-background'] ?? images.overrideTransparentBackground
      ),
      overrideInputFidelity: normalizeBoolean(
        images['override-input-fidelity'] ?? images.overrideInputFidelity
      ),
      streamFlushIntervalMs: normalizeNumber(
        images['stream-flush-interval-ms'] ??
          images.streamFlushIntervalMs ??
          images.streamFlushIntervalMS
      ),
      streamFlushMinBytes: normalizeNumber(
        images['stream-flush-min-bytes'] ?? images.streamFlushMinBytes
      ),
      chatgptWeb: chatgptWeb
        ? {
            imageModels: normalizeStringArray(chatgptWeb['image-models'] ?? chatgptWeb.imageModels),
            modelOutputFormats:
              (chatgptWeb['model-output-formats'] ?? chatgptWeb.modelOutputFormats) === undefined
                ? undefined
                : readModelOutputFormats(
                    chatgptWeb['model-output-formats'] ?? chatgptWeb.modelOutputFormats
                  ),
            upstreamModel:
              typeof (chatgptWeb['upstream-model'] ?? chatgptWeb.upstreamModel) === 'string'
                ? String(chatgptWeb['upstream-model'] ?? chatgptWeb.upstreamModel)
                : undefined,
            reasoningMode:
              typeof (chatgptWeb['reasoning-mode'] ?? chatgptWeb.reasoningMode) === 'string'
                ? String(chatgptWeb['reasoning-mode'] ?? chatgptWeb.reasoningMode)
                : undefined,
            sanitizeErrorResponses: normalizeBoolean(
              chatgptWeb['sanitize-error-responses'] ?? chatgptWeb.sanitizeErrorResponses
            ),
            autoCleanupLibraryOnFull: normalizeBoolean(
              chatgptWeb['auto-cleanup-library-on-full'] ?? chatgptWeb.autoCleanupLibraryOnFull
            ),
            normalizeMismatchedImageMime: normalizeBoolean(
              chatgptWeb['normalize-mismatched-image-mime'] ??
                chatgptWeb.normalizeMismatchedImageMime
            ),
            gifAllowAspectRatioMismatch: normalizeBoolean(
              chatgptWeb['gif-allow-aspect-ratio-mismatch'] ??
                chatgptWeb.gifAllowAspectRatioMismatch
            ),
            gifAspectRatioMaxErrorPercent: normalizeNumber(
              chatgptWeb['gif-aspect-ratio-max-error-percent'] ??
                chatgptWeb.gifAspectRatioMaxErrorPercent
            ),
            normalizeRemoteImageMime: normalizeBoolean(
              chatgptWeb['normalize-remote-image-mime'] ?? chatgptWeb.normalizeRemoteImageMime
            ),
            pollStallBreakerEnabled: normalizeBoolean(
              chatgptWeb['poll-stall-breaker-enabled'] ?? chatgptWeb.pollStallBreakerEnabled
            ),
            pollStallSeconds: normalizeNumber(
              chatgptWeb['poll-stall-seconds'] ?? chatgptWeb.pollStallSeconds
            ),
            requestTimeoutSeconds: normalizeNumber(
              chatgptWeb['request-timeout-seconds'] ?? chatgptWeb.requestTimeoutSeconds
            ),
            bootstrapTimeoutSeconds: normalizeNumber(
              chatgptWeb['bootstrap-timeout-seconds'] ?? chatgptWeb.bootstrapTimeoutSeconds
            ),
            bootstrapRetries: normalizeNumber(
              chatgptWeb['bootstrap-retries'] ?? chatgptWeb.bootstrapRetries
            ),
          }
        : undefined,
      native:
        nativeGenerations || nativeEdits
          ? {
              generations: nativeGenerations,
              edits: nativeEdits,
            }
          : undefined,
    };
  }
  const routing = raw.routing;
  const strategyRaw = isRecord(routing)
    ? (routing.strategy ?? routing['strategy'])
    : (raw['routing-strategy'] ?? raw.routingStrategy);
  if (strategyRaw !== undefined && strategyRaw !== null) {
    config.routingStrategy = String(strategyRaw);
  }
  if (isRecord(routing)) {
    const cooldown = routing.cooldown;
    if (isRecord(cooldown) && cooldown['status-code'] != null) {
      config.routingCooldownStatusCode = normalizeCooldownStatusCode(cooldown['status-code']);
    }
    const fillFirstRange = normalizeNumber(routing['fill-first-range'] ?? routing.fillFirstRange);
    if (
      fillFirstRange !== undefined &&
      Number.isSafeInteger(fillFirstRange) &&
      fillFirstRange >= 1
    ) {
      config.routingFillFirstRange = fillFirstRange;
    }
    const fillFirstPerAuthRpm = normalizeNumber(
      routing['fill-first-per-auth-rpm'] ?? routing.fillFirstPerAuthRpm
    );
    if (
      fillFirstPerAuthRpm !== undefined &&
      Number.isSafeInteger(fillFirstPerAuthRpm) &&
      fillFirstPerAuthRpm >= 0
    ) {
      config.routingFillFirstPerAuthRpm = fillFirstPerAuthRpm;
    }
    const perAuthRequestLimit = normalizeNumber(
      routing['per-auth-request-limit'] ?? routing.perAuthRequestLimit
    );
    if (
      perAuthRequestLimit !== undefined &&
      Number.isSafeInteger(perAuthRequestLimit) &&
      perAuthRequestLimit >= 0
    ) {
      config.routingPerAuthRequestLimit = perAuthRequestLimit;
    }
    const perAuthRequestWindowMinutes = normalizeNumber(
      routing['per-auth-request-window-minutes'] ?? routing.perAuthRequestWindowMinutes
    );
    if (
      perAuthRequestWindowMinutes !== undefined &&
      Number.isSafeInteger(perAuthRequestWindowMinutes) &&
      perAuthRequestWindowMinutes >= 1
    ) {
      config.routingPerAuthRequestWindowMinutes = perAuthRequestWindowMinutes;
    }
    config.routingPriorityOverrides = normalizeRoutingPriorityOverrides(
      routing['priority-overrides'] ?? routing.priorityOverrides
    );
    config.routingSessionAffinity = normalizeBoolean(
      routing['session-affinity'] ?? routing.sessionAffinity
    );
    const useHistoryRaw = Object.prototype.hasOwnProperty.call(
      routing,
      'session-affinity-use-history'
    )
      ? routing['session-affinity-use-history']
      : routing.sessionAffinityUseHistory;
    config.routingSessionAffinityUseHistory =
      useHistoryRaw == null ? true : normalizeBoolean(useHistoryRaw);
    config.routingSessionAffinityAcrossPriorities = normalizeBoolean(
      Object.prototype.hasOwnProperty.call(routing, 'session-affinity-across-priorities')
        ? routing['session-affinity-across-priorities']
        : routing.sessionAffinityAcrossPriorities
    );
    config.routingSessionAffinitySubagents = normalizeBoolean(
      Object.prototype.hasOwnProperty.call(routing, 'session-affinity-subagents')
        ? routing['session-affinity-subagents']
        : routing.sessionAffinitySubagents
    );
    config.routingSessionAffinityLCP = normalizeBoolean(
      Object.prototype.hasOwnProperty.call(routing, 'session-affinity-lcp')
        ? routing['session-affinity-lcp']
        : routing.sessionAffinityLCP
    );
    const failoverRaw = routing['session-affinity-failover'] ?? routing.sessionAffinityFailover;
    config.routingSessionAffinityFailover =
      failoverRaw === undefined || failoverRaw === null ? true : normalizeBoolean(failoverRaw);
    config.routingSessionAffinityTTL = normalizeString(
      routing['session-affinity-ttl'] ?? routing.sessionAffinityTTL
    );
  }
  const apiKeysRaw = raw['api-keys'] ?? raw.apiKeys;
  if (Array.isArray(apiKeysRaw)) {
    config.apiKeys = apiKeysRaw.map((key) => String(key)).filter((key) => key.trim() !== '');
  }
  if ('api-key-groups' in raw || 'apiKeyGroups' in raw) {
    config.apiKeyGroups = normalizeClientApiKeyGroups(raw['api-key-groups'] ?? raw.apiKeyGroups);
  }

  const geminiList = raw['gemini-api-key'] ?? raw.geminiApiKey ?? raw.geminiApiKeys;
  if (Array.isArray(geminiList)) {
    config.geminiApiKeys = geminiList
      .map((item) => normalizeGeminiKeyConfig(item))
      .filter(Boolean) as GeminiKeyConfig[];
  }

  const interactionsList =
    raw['interactions-api-key'] ?? raw.interactionsApiKey ?? raw.interactionsApiKeys;
  if (Array.isArray(interactionsList)) {
    config.interactionsApiKeys = interactionsList
      .map((item) => normalizeGeminiKeyConfig(item))
      .filter(Boolean) as GeminiKeyConfig[];
  }

  const codexList = raw['codex-api-key'] ?? raw.codexApiKey ?? raw.codexApiKeys;
  if (Array.isArray(codexList)) {
    config.codexApiKeys = codexList
      .map((item) => normalizeCodexKeyConfig(item))
      .filter(Boolean) as ProviderKeyConfig[];
  }
  const xaiList = raw['xai-api-key'] ?? raw.xaiApiKey ?? raw.xaiApiKeys;
  if (Array.isArray(xaiList)) {
    config.xaiApiKeys = xaiList
      .map((item) => normalizeCodexKeyConfig(item, false))
      .filter(Boolean) as ProviderKeyConfig[];
  }

  const claudeList = raw['claude-api-key'] ?? raw.claudeApiKey ?? raw.claudeApiKeys;
  if (Array.isArray(claudeList)) {
    config.claudeApiKeys = claudeList
      .map((item) => normalizeProviderKeyConfig(item))
      .filter(Boolean) as ProviderKeyConfig[];
  }

  const vertexList = raw['vertex-api-key'] ?? raw.vertexApiKey ?? raw.vertexApiKeys;
  if (Array.isArray(vertexList)) {
    config.vertexApiKeys = vertexList
      .map((item) => normalizeProviderKeyConfig(item, { preserveMatchingAliases: true }))
      .filter(Boolean) as ProviderKeyConfig[];
  }

  const openaiList =
    raw['openai-compatibility'] ?? raw.openaiCompatibility ?? raw.openAICompatibility;
  if (Array.isArray(openaiList)) {
    config.openaiCompatibility = openaiList
      .map((item) => normalizeOpenAIProvider(item))
      .filter(Boolean) as OpenAIProviderConfig[];
  }

  const oauthExcluded = normalizeOauthExcluded(
    Object.prototype.hasOwnProperty.call(raw, 'oauth-excluded-models')
      ? raw['oauth-excluded-models']
      : raw.oauthExcludedModels
  );
  if (oauthExcluded) {
    config.oauthExcludedModels = oauthExcluded;
  }

  const codexCustomModels = normalizeCodexCustomModels(
    raw['codex-custom-models'] ?? raw.codexCustomModels
  );
  if (codexCustomModels) {
    config.codexCustomModels = codexCustomModels;
  }

  return config;
};

export {
  normalizeCodexAlphaSearch,
  normalizeCodexKeyConfig,
  normalizeApiKeyEntry,
  normalizeGeminiKeyConfig,
  normalizeModelAliases,
  normalizeOpenAIProvider,
  normalizeProviderKeyConfig,
  normalizeHeaders,
  normalizeExcludedModels,
  normalizeCodexCustomModels,
};

function providerManagement(record: Record<string, unknown> | null) {
  if (!record) return {};
  const keys = [
    'credential-id',
    'credential-runtime-id',
    'credential-index',
    'fill-order-scope',
    'channel-name',
    'models-mode',
    'models-endpoint',
    'connection-pool',
    'disabled',
  ];
  return {
    disabled: typeof record.disabled === 'boolean' ? record.disabled : undefined,
    ...('service-tier-policy' in record || 'service-tier-models' in record ? {serviceTiers:readTierFields(record)} : {}),
    credentialId: typeof record['credential-id'] === 'string' ? record['credential-id'] : undefined,
    revision: typeof record.revision === 'string' ? record.revision : undefined,
    channelName: typeof record['channel-name'] === 'string' ? record['channel-name'] : undefined,
    management: Object.fromEntries(
      keys.filter((key) => key in record).map((key) => [key, record[key]])
    ),
  };
}
