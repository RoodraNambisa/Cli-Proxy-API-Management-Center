import { serializeOAuthSettings } from '@/utils/oauthSettings';
import { responseModelRewriteEqual, writeResponseModelRewrite } from '@/utils/responseModelRewrite';
import { writeAuthModelExclusionsYaml } from '@/utils/authModelExclusionsYaml';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { serializeOAuthRequestScopedErrors } from '@/utils/requestScopedErrors';
import { isMap } from 'yaml';
import { asRecord, docHas, setIntListFromTextInDoc } from '@/features/config/document/yaml';
import {
  areFixedErrorCooldownsEqual,
  serializeFixedErrorCooldownsForYaml,
  serializeNonRetryableErrorsForYaml,
  areNonRetryableErrorsEqual,
  serializeErrorResponseRewritesForYaml,
  areErrorResponseRewritesEqual,
} from '@/features/config/document/errors';
import { serializeAuthModelExclusionsForYaml } from '@/features/config/document/exclusions';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeErrorPolicy({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  if (dirtyFields.has('cooldownPersist'))
    doc.setIn(['save-cooldown-status'], values.cooldownPersist);
  if (dirtyFields.has('cooldownSeconds'))
    doc.setIn(['transient-error-cooldown-seconds'], Number(values.cooldownSeconds));
  if (dirtyFields.has('cooldownScopes')) {
    const path = ['model-level-cooling'];
    const existing = asRecord(readMergedYamlField(doc, path)) ?? {};
    const node = doc.getIn(path, true);
    if (!isMap(node) || node.has('<<')) doc.setIn(path, doc.createNode(existing));
    for (const provider of new Set([
      ...Object.keys(existing),
      ...Object.keys(values.cooldownScopes),
    ])) {
      if (Object.prototype.hasOwnProperty.call(values.cooldownScopes, provider))
        doc.setIn([...path, provider], values.cooldownScopes[provider]);
      else doc.deleteIn([...path, provider]);
    }
  }
  if (docHas(doc, ['no-cooldown-status-codes']) || values.noCooldownStatusCodes.trim()) {
    setIntListFromTextInDoc(doc, ['no-cooldown-status-codes'], values.noCooldownStatusCodes, {
      preserveEmpty: docHas(doc, ['no-cooldown-status-codes']),
    });
  }
  if (
    !areFixedErrorCooldownsEqual(values.fixedErrorCooldowns, baselineValues.fixedErrorCooldowns)
  ) {
    if (values.fixedErrorCooldowns.length > 0) {
      doc.setIn(
        ['fixed-error-cooldowns'],
        serializeFixedErrorCooldownsForYaml(values.fixedErrorCooldowns)
      );
    } else if (docHas(doc, ['fixed-error-cooldowns'])) {
      doc.deleteIn(['fixed-error-cooldowns']);
    }
  }
  if (
    !areErrorResponseRewritesEqual(
      values.errorResponseRewrites,
      baselineValues.errorResponseRewrites
    )
  ) {
    if (values.errorResponseRewrites.length > 0) {
      doc.setIn(
        ['error-response-rewrites'],
        serializeErrorResponseRewritesForYaml(values.errorResponseRewrites)
      );
    } else if (docHas(doc, ['error-response-rewrites'])) {
      doc.deleteIn(['error-response-rewrites']);
    }
  }
  if (!areNonRetryableErrorsEqual(values.nonRetryableErrors, baselineValues.nonRetryableErrors)) {
    doc.setIn(
      ['non-retryable-errors'],
      serializeNonRetryableErrorsForYaml(values.nonRetryableErrors)
    );
  }
  if (
    !responseModelRewriteEqual(values.responseModelRewrite, baselineValues.responseModelRewrite)
  ) {
    writeResponseModelRewrite(doc, values.responseModelRewrite);
  }
  if (docHas(doc, ['auth-model-exclusions']) || values.authModelExclusions.length > 0) {
    writeAuthModelExclusionsYaml(
      doc,
      serializeAuthModelExclusionsForYaml(values.authModelExclusions),
      values.authModelExclusions.map((rule) => rule.sourceIndex)
    );
  }
  if (dirtyFields.has('oauthSettings')) {
    detachErrorRuleAliases(doc, doc.getIn(['oauth-settings'], true));
    doc.setIn(['oauth-settings'], serializeOAuthSettings(values.oauthSettings));
  }
  if (
    JSON.stringify(values.oauthRequestScopedErrors) !==
    JSON.stringify(baselineValues.oauthRequestScopedErrors)
  ) {
    // An explicit empty map also shadows rules inherited through a YAML merge.
    detachErrorRuleAliases(doc, doc.getIn(['oauth-request-scoped-errors'], true));
    detachErrorRuleAliases(doc, doc.getIn(['oauthRequestScopedErrors'], true));
    doc.setIn(
      ['oauth-request-scoped-errors'],
      serializeOAuthRequestScopedErrors(values.oauthRequestScopedErrors) ?? {}
    );
    doc.deleteIn(['oauthRequestScopedErrors']);
  }
}
