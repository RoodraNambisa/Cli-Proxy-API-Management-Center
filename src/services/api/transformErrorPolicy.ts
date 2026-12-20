import type {
  AuthModelExclusionConfig,
  Config,
  ErrorResponseRewriteConfig,
  FixedErrorCooldownConfig,
  NonRetryableErrorConfig,
} from '@/types/config';
import { normalizeOAuthRequestScopedErrors } from '@/utils/requestScopedErrors';
import { normalizeAuthModelExclusionProviders } from '@/utils/authModelExclusions';
import * as scalars from './transformScalars';

const {
  isRecord,
  normalizeBoolean,
  normalizeIntegerArray,
  normalizeNumber,
  normalizeString,
  normalizeStringArray,
  preferredField,
} = scalars;

type Rule = Record<string, unknown>;
type ErrorPolicy = Pick<
  Config,
  | 'noCooldownStatusCodes'
  | 'fixedErrorCooldowns'
  | 'errorResponseRewrites'
  | 'nonRetryableErrors'
  | 'oauthRequestScopedErrors'
  | 'authModelExclusions'
>;

function normalizeRules<T>(value: unknown, convert: (item: Rule) => T): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rules: T[] = [];
  for (const item of value) {
    if (isRecord(item)) rules.push(convert(item));
  }
  return rules;
}

function fixedCooldown(item: Rule): FixedErrorCooldownConfig {
  return {
    statusCode: normalizeNumber(item['status-code'] ?? item.statusCode),
    messageContains: normalizeString(item['message-contains'] ?? item.messageContains) ?? '',
    cooldownSeconds: normalizeNumber(item['cooldown-seconds'] ?? item.cooldownSeconds),
    scope: normalizeString(item.scope) ?? 'model',
  };
}

function nonRetryableError(item: Rule): NonRetryableErrorConfig {
  return {
    statusCode: normalizeNumber(item['status-code'] ?? item.statusCode),
    type: normalizeString(item.type),
    code: normalizeString(item.code),
    messageContains: normalizeString(item['message-contains'] ?? item.messageContains),
  };
}

function responseRewrite(item: Rule): ErrorResponseRewriteConfig {
  const body = preferredField(item, 'response-body', 'responseBody');
  const entry: ErrorResponseRewriteConfig = {
    statusCode: normalizeNumber(item['status-code'] ?? item.statusCode),
    messageContains: normalizeString(item['message-contains'] ?? item.messageContains),
    responseStatusCode: normalizeNumber(item['response-status-code'] ?? item.responseStatusCode),
  };
  const sources = normalizeStringArray(item.sources);
  const priorities = normalizeIntegerArray(item['auth-priorities'] ?? item.authPriorities);
  if (sources !== undefined) entry.sources = sources;
  if (priorities !== undefined) entry.authPriorities = priorities;
  if (isRecord(body)) entry.responseBody = body;
  return entry;
}

function modelExclusion(item: Rule): AuthModelExclusionConfig {
  const providers = normalizeStringArray(item.providers);
  const entry: AuthModelExclusionConfig = {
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
  if (providers !== undefined) entry.providers = normalizeAuthModelExclusionProviders(providers);
  return entry;
}

export function applyErrorPolicy(raw: Record<string, unknown>, config: ErrorPolicy) {
  config.noCooldownStatusCodes = normalizeIntegerArray(
    raw['no-cooldown-status-codes'] ?? raw.noCooldownStatusCodes
  );
  config.fixedErrorCooldowns = normalizeRules(
    raw['fixed-error-cooldowns'] ?? raw.fixedErrorCooldowns,
    fixedCooldown
  );
  config.errorResponseRewrites = normalizeRules(
    raw['error-response-rewrites'] ?? raw.errorResponseRewrites,
    responseRewrite
  );
  config.nonRetryableErrors = normalizeRules(
    raw['non-retryable-errors'] ?? raw.nonRetryableErrors,
    nonRetryableError
  );
  config.oauthRequestScopedErrors = normalizeOAuthRequestScopedErrors(
    preferredField(raw, 'oauth-request-scoped-errors', 'oauthRequestScopedErrors')
  );
  config.authModelExclusions = normalizeRules(
    raw['auth-model-exclusions'] ?? raw.authModelExclusions,
    modelExclusion
  );
}
