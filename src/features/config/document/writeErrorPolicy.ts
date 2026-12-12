import { serializeOAuthSettings } from '@/utils/oauthSettings';
import {
  responseModelRewriteEqual,
  responseModelRewriteError,
  writeResponseModelRewrite,
} from '@/utils/responseModelRewrite';
import { writeAuthModelExclusionsYaml } from '@/utils/authModelExclusionsYaml';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { serializeOAuthRequestScopedErrors } from '@/utils/requestScopedErrors';
import { isMap } from 'yaml';
import { asRecord, deleteIfMapEmpty, setIntListFromTextInDoc } from './yaml';
import {
  serializeFixedErrorCooldownsForYaml,
  serializeNonRetryableErrorsForYaml,
  serializeErrorResponseRewritesForYaml,
} from './errors';
import { serializeAuthModelExclusionsForYaml } from './exclusions';
import type { WriteContext } from './writeContext';

// Leave unchanged providers in the current document, including their comments and extensions.
function writeProviderRules(
  doc: WriteContext['doc'],
  key: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  output: Record<string, unknown> = after
) {
  const node = doc.get(key, true);
  detachErrorRuleAliases(doc, node);
  if (!isMap(node) || node.has('<<')) {
    // An explicit empty map also shadows rules inherited through a YAML merge.
    doc.set(key, output);
    return;
  }
  for (const provider of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[provider]) === JSON.stringify(after[provider])) continue;
    if (Object.prototype.hasOwnProperty.call(after, provider))
      node.set(provider, doc.createNode(output[provider]));
    else node.delete(provider);
  }
}

export function writeErrorPolicy({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  if (dirtyFields.has('cooldownPersist')) doc.set('save-cooldown-status', values.cooldownPersist);
  if (dirtyFields.has('cooldownSeconds'))
    doc.set('transient-error-cooldown-seconds', Number(values.cooldownSeconds));
  if (dirtyFields.has('cooldownScopes')) {
    const key = 'model-level-cooling';
    const node = doc.get(key, true);
    if (!isMap(node)) {
      const existing = node || doc.has('<<') ? asRecord(readMergedYamlField(doc, [key])) : null;
      doc.set(key, doc.createNode(existing ?? {}));
    }
    const before = baselineValues.cooldownScopes;
    const after = values.cooldownScopes;
    for (const provider of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (before[provider] === after[provider]) continue;
      if (Object.prototype.hasOwnProperty.call(after, provider))
        doc.setIn([key, provider], after[provider]);
      else doc.deleteIn([key, provider]);
    }
    deleteIfMapEmpty(doc, [key]);
  }
  if (dirtyFields.has('noCooldownStatusCodes')) {
    setIntListFromTextInDoc(doc, ['no-cooldown-status-codes'], values.noCooldownStatusCodes, {
      preserveEmpty: doc.has('no-cooldown-status-codes'),
    });
  }
  if (dirtyFields.has('fixedErrorCooldowns')) {
    if (values.fixedErrorCooldowns.length > 0)
      doc.set(
        'fixed-error-cooldowns',
        serializeFixedErrorCooldownsForYaml(values.fixedErrorCooldowns)
      );
    else doc.delete('fixed-error-cooldowns');
    doc.delete('fixedErrorCooldowns');
  }
  if (dirtyFields.has('errorResponseRewrites')) {
    if (values.errorResponseRewrites.length > 0)
      doc.set(
        'error-response-rewrites',
        serializeErrorResponseRewritesForYaml(values.errorResponseRewrites)
      );
    else doc.delete('error-response-rewrites');
    doc.delete('errorResponseRewrites');
  }
  if (dirtyFields.has('nonRetryableErrors')) {
    doc.set('non-retryable-errors', serializeNonRetryableErrorsForYaml(values.nonRetryableErrors));
    doc.delete('nonRetryableErrors');
  }
  if (dirtyFields.has('responseModelRewrite')) {
    const key = 'response-model-rewrite';
    const before = baselineValues.responseModelRewrite;
    const after = values.responseModelRewrite;
    const node = doc.get(key, true);
    const enabledChanged = before.enabled !== after.enabled;
    if (
      enabledChanged &&
      responseModelRewriteEqual({ ...before, enabled: after.enabled }, after) &&
      (isMap(node) || (!node && !doc.has('<<')))
    ) {
      if (responseModelRewriteError(after)) throw new Error('Invalid response-model-rewrite rules');
      if (isMap(node) && node.anchor) detachErrorRuleAliases(doc, node);
      doc.setIn([key, 'enabled'], after.enabled);
    } else {
      // Reuse rule normalization, but keep the current YAML siblings and their comments.
      writeResponseModelRewrite(doc, after);
      const output = asRecord(doc.get(key));
      if (output && isMap(node)) {
        node.set('rules', doc.createNode(output.rules));
        if (enabledChanged) node.set('enabled', after.enabled);
        doc.set(key, node);
      } else if (output && !enabledChanged && !node && !doc.has('<<')) {
        delete output.enabled;
      }
    }
  }
  if (dirtyFields.has('authModelExclusions')) {
    writeAuthModelExclusionsYaml(
      doc,
      serializeAuthModelExclusionsForYaml(values.authModelExclusions),
      values.authModelExclusions.map((rule) => rule.sourceIndex)
    );
  }
  if (dirtyFields.has('oauthSettings')) {
    writeProviderRules(
      doc,
      'oauth-settings',
      serializeOAuthSettings(baselineValues.oauthSettings),
      serializeOAuthSettings(values.oauthSettings)
    );
  }
  if (dirtyFields.has('oauthRequestScopedErrors')) {
    detachErrorRuleAliases(doc, doc.get('oauthRequestScopedErrors', true));
    writeProviderRules(
      doc,
      'oauth-request-scoped-errors',
      baselineValues.oauthRequestScopedErrors,
      values.oauthRequestScopedErrors,
      serializeOAuthRequestScopedErrors(values.oauthRequestScopedErrors) ?? {}
    );
    doc.delete('oauthRequestScopedErrors');
  }
}
