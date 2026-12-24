import { readOAuthSettings } from '@/utils/oauthSettings';
import { readResponseModelRewrite } from '@/utils/responseModelRewrite';
import { readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import type { VisualConfigValues } from '@/types/visualConfig';
import {
  parseFixedErrorCooldowns,
  parseNonRetryableErrors,
  parseErrorResponseRewrites,
} from './errors';
import { parseAuthModelExclusions } from './exclusions';
import { asRecord, parseIntegerList, type YamlDocument } from './yaml';

export function readErrorPolicy(
  document: YamlDocument,
  parsed: Record<string, unknown>,
  preciseParsed: Record<string, unknown>,
  oauthRequestScopedErrors: VisualConfigValues['oauthRequestScopedErrors']
) {
  return {
    cooldownPersist: parsed['save-cooldown-status'] === true,
    cooldownSeconds: String(parsed['transient-error-cooldown-seconds'] ?? 0),
    cooldownScopes: Object.fromEntries(
      Object.entries(asRecord(parsed['model-level-cooling']) ?? {}).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean'
      )
    ),
    noCooldownStatusCodes:
      parsed['no-cooldown-status-codes'] === undefined
        ? DEFAULT_VISUAL_VALUES.noCooldownStatusCodes
        : parseIntegerList(parsed['no-cooldown-status-codes']),
    fixedErrorCooldowns: parseFixedErrorCooldowns(
      parsed['fixed-error-cooldowns'] ?? parsed.fixedErrorCooldowns
    ),
    errorResponseRewrites: parseErrorResponseRewrites(
      preciseParsed['error-response-rewrites'] ?? preciseParsed.errorResponseRewrites
    ),
    responseModelRewrite: readResponseModelRewrite(preciseParsed['response-model-rewrite']),
    nonRetryableErrors: parseNonRetryableErrors(
      Object.prototype.hasOwnProperty.call(parsed, 'non-retryable-errors')
        ? parsed['non-retryable-errors']
        : parsed.nonRetryableErrors
    ),
    oauthSettings: readOAuthSettings(readMergedYamlField(document, ['oauth-settings'])),
    oauthRequestScopedErrors,
    authModelExclusions: parseAuthModelExclusions(
      readMergedYamlField(document, ['auth-model-exclusions', 'authModelExclusions'])
    ),
  };
}
