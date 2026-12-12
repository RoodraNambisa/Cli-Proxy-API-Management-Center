import { writeCodexServiceTiers, codexServiceTiersEqual } from '@/utils/codexServiceTiers';
import { normalizeCodexBaseUrl } from '@/utils/codexUpstream';
import { writeResponseGuard, responseGuardEqual } from '@/utils/codexResponseGuard';
import { writeCodexState, codexStateEqual } from '@/utils/codexStateOverride';
import {
  codexQuotaAutoDisableEqual,
  writeCodexQuotaAutoDisable,
} from '@/utils/codexQuotaAutoDisable';
import { writeGrokConfig } from '@/utils/grokConfig';
import { codexLiveMediaEqual, writeCodexLiveMediaYaml } from '@/utils/codexLiveMedia';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import { isMap } from 'yaml';
import {
  DEFAULT_CODEX_FINGERPRINT_MODE,
  DEFAULT_CODEX_SESSION_IDENTITY_POOL_SIZE,
  DEFAULT_CODEX_TURN_STATE_POLICY,
} from '@/types/config';
import {
  asRecord,
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { catalogSourceFields } from '@/features/config/document/modelCatalog';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeProviders({ doc, values, baselineValues }: WriteContext) {
  writeGrokConfig(doc, values.grok, baselineValues.grok);
  setStringInDoc(doc, ['proxy-url'], values.proxyUrl);
  setBooleanInDoc(doc, ['force-model-prefix'], values.forceModelPrefix);
  setIntFromStringInDoc(doc, ['request-retry'], values.requestRetry);
  setIntFromStringInDoc(doc, ['max-retry-credentials'], values.maxRetryCredentials);
  setIntFromStringInDoc(doc, ['max-retry-interval'], values.maxRetryInterval);
  const changedSources = catalogSourceFields.filter(
    ([field]) => values[field] !== baselineValues[field]
  );
  if (changedSources.length) {
    const models = doc.getIn(['models'], true);
    if (isMap(models)) {
      detachErrorRuleAliases(doc, models);
    } else {
      // YAML merges are shallow. A new root models map shadows all inherited keys.
      const inherited = asRecord(readMergedYamlField(doc, ['models']));
      doc.setIn(['models'], doc.createNode(inherited ?? {}));
    }
    for (const [field, key] of changedSources) {
      doc.setIn(['models', key], values[field].trim());
    }
  }
  const inheritedCodex = asRecord(readMergedYamlField(doc, ['codex']));
  const tierRulesChanged = !codexServiceTiersEqual(
    values.codexServiceTierRules,
    baselineValues.codexServiceTierRules
  );
  const serviceTierChanged =
    values.codexAllowClientServiceTier !== baselineValues.codexAllowClientServiceTier;
  const steeringChanged = values.codexResponseSteering !== baselineValues.codexResponseSteering;
  const timeoutChanged =
    values.codexStreamBootstrapTimeout !== baselineValues.codexStreamBootstrapTimeout;
  const compressionChanged =
    values.codexUpstreamRequestCompression !== baselineValues.codexUpstreamRequestCompression;
  const guardChanged = !responseGuardEqual(
    values.codexResponseGuard,
    baselineValues.codexResponseGuard
  );
  const stateChanged = !codexStateEqual(
    values.codexStateOverride,
    baselineValues.codexStateOverride
  );
  const quotaDisableChanged = !codexQuotaAutoDisableEqual(
    values.codexQuotaAutoDisable,
    baselineValues.codexQuotaAutoDisable
  );
  const mediaChanged = !codexLiveMediaEqual(
    values.codexLiveMediaRelay,
    baselineValues.codexLiveMediaRelay
  );
  if (JSON.stringify(values.codexTimeContext) !== JSON.stringify(baselineValues.codexTimeContext)) {
    for (const [key, value] of Object.entries(values.codexTimeContext)) {
      if (value !== baselineValues.codexTimeContext[key as keyof typeof values.codexTimeContext])
        doc.setIn(['codex', 'time-context', key], value);
    }
  }
  if (
    docHas(doc, ['codex']) ||
    inheritedCodex ||
    values.codexBaseUrl ||
    values.codexBaseUrl !== baselineValues.codexBaseUrl ||
    tierRulesChanged ||
    serviceTierChanged ||
    compressionChanged ||
    timeoutChanged ||
    steeringChanged ||
    values.codexLiveEnabled ||
    mediaChanged ||
    quotaDisableChanged ||
    stateChanged ||
    guardChanged ||
    values.codexIdentityConfuse ||
    values.codexIdentityConfuseRequireSessionAffinity !==
      baselineValues.codexIdentityConfuseRequireSessionAffinity ||
    values.codexIdentityConfuseRestoreResponse !==
      baselineValues.codexIdentityConfuseRestoreResponse ||
    values.codexPassthroughPromptCacheKey ||
    values.codexStreamBootstrapBuffering ||
    values.codexEstimateClaudeInputTokens ||
    values.codexObserveQuota ||
    values.codexAutoCookie ||
    values.codexAutoCookie !== baselineValues.codexAutoCookie ||
    values.codexAutoCookieOverride !== baselineValues.codexAutoCookieOverride ||
    values.codexOrphanDelegationCompatibility ||
    values.codexOptimizeMultiAgentV2 ||
    values.codexSpoofSessionIdentity ||
    values.codexTurnStatePolicy !== DEFAULT_CODEX_TURN_STATE_POLICY ||
    !values.codexEnforceSoftwareIdentity
  ) {
    const codexNode = doc.getIn(['codex'], true);
    detachErrorRuleAliases(doc, codexNode);
    if (inheritedCodex && (!isMap(codexNode) || codexNode.has('<<'))) {
      doc.setIn(['codex'], doc.createNode(inheritedCodex));
    }
    ensureMapInDoc(doc, ['codex']);
    if (tierRulesChanged) writeCodexServiceTiers(doc, values.codexServiceTierRules);
    if (serviceTierChanged) {
      doc.setIn(['codex', 'allow-client-service-tier'], values.codexAllowClientServiceTier);
      doc.deleteIn(['codex', 'allowClientServiceTier']);
    }
    if (compressionChanged) {
      doc.setIn(['codex', 'upstream-request-compression'], values.codexUpstreamRequestCompression);
      doc.deleteIn(['codex', 'upstreamRequestCompression']);
    }
    if (
      values.codexBaseUrl ||
      values.codexBaseUrl !== baselineValues.codexBaseUrl ||
      docHas(doc, ['codex', 'base-url']) ||
      docHas(doc, ['codex', 'baseUrl'])
    ) {
      doc.setIn(
        ['codex', 'base-url'],
        normalizeCodexBaseUrl(values.codexBaseUrl) ?? values.codexBaseUrl
      );
      doc.deleteIn(['codex', 'baseUrl']);
    }
    doc.setIn(['codex', 'live-enabled'], values.codexLiveEnabled);
    doc.deleteIn(['codex', 'liveEnabled']);
    if (guardChanged) writeResponseGuard(doc, values.codexResponseGuard);
    if (stateChanged) writeCodexState(doc, values.codexStateOverride);
    if (
      values.codexAutoCookie ||
      values.codexAutoCookie !== baselineValues.codexAutoCookie ||
      docHas(doc, ['codex', 'auto-cookie'])
    )
      doc.setIn(['codex', 'auto-cookie'], values.codexAutoCookie);
    if (
      values.codexAutoCookie ||
      values.codexAutoCookieOverride !== baselineValues.codexAutoCookieOverride ||
      docHas(doc, ['codex', 'auto-cookie-override'])
    )
      doc.setIn(['codex', 'auto-cookie-override'], values.codexAutoCookieOverride);
    if (quotaDisableChanged) writeCodexQuotaAutoDisable(doc, values.codexQuotaAutoDisable);
    if (mediaChanged) writeCodexLiveMediaYaml(doc, values.codexLiveMediaRelay);
    doc.setIn(['codex', 'identity-confuse'], values.codexIdentityConfuse);
    if (
      values.codexIdentityConfuseRequireSessionAffinity !==
      baselineValues.codexIdentityConfuseRequireSessionAffinity
    )
      doc.setIn(
        ['codex', 'identity-confuse-require-session-affinity'],
        values.codexIdentityConfuseRequireSessionAffinity
      );
    if (
      values.codexIdentityConfuseRestoreResponse !==
      baselineValues.codexIdentityConfuseRestoreResponse
    )
      doc.setIn(
        ['codex', 'identity-confuse-restore-response'],
        values.codexIdentityConfuseRestoreResponse
      );

    doc.setIn(['codex', 'passthrough-prompt-cache-key'], values.codexPassthroughPromptCacheKey);
    doc.deleteIn(['codex', 'passthroughPromptCacheKey']);
    doc.setIn(['codex', 'stream-bootstrap-buffering'], values.codexStreamBootstrapBuffering);
    doc.deleteIn(['codex', 'streamBootstrapBuffering']);
    if (steeringChanged) {
      doc.setIn(['codex', 'response-steering'], values.codexResponseSteering);
      doc.deleteIn(['codex', 'responseSteering']);
    }
    if (timeoutChanged) {
      const timeout = values.codexStreamBootstrapTimeout.trim();
      if (timeout) doc.setIn(['codex', 'stream-bootstrap-timeout'], timeout);
      else doc.deleteIn(['codex', 'stream-bootstrap-timeout']);
      doc.deleteIn(['codex', 'streamBootstrapTimeout']);
    }
    doc.setIn(['codex', 'estimate-claude-input-tokens'], values.codexEstimateClaudeInputTokens);
    doc.deleteIn(['codex', 'estimateClaudeInputTokens']);
    doc.setIn(['codex', 'observe-quota'], values.codexObserveQuota);
    doc.deleteIn(['codex', 'observeQuota']);
    doc.setIn(
      ['codex', 'orphan-delegation-compatibility'],
      values.codexOrphanDelegationCompatibility
    );
    doc.deleteIn(['codex', 'orphanDelegationCompatibility']);
    doc.setIn(['codex', 'optimize-multi-agent-v2'], values.codexOptimizeMultiAgentV2);
    doc.deleteIn(['codex', 'optimizeMultiAgentV2']);
    doc.setIn(['codex', 'spoof-session-identity'], values.codexSpoofSessionIdentity);
    doc.setIn(['codex', 'turn-state-policy'], values.codexTurnStatePolicy);
    doc.setIn(['codex', 'enforce-software-identity'], values.codexEnforceSoftwareIdentity);
    deleteIfMapEmpty(doc, ['codex']);
  }
  if (
    docHas(doc, ['codex-fingerprint']) ||
    values.codexFingerprintJA3 ||
    values.codexFingerprintForceHTTP1 ||
    values.codexFingerprintImagesForceHTTP1 ||
    values.codexFingerprintSessionIdentityPoolSize !==
      String(DEFAULT_CODEX_SESSION_IDENTITY_POOL_SIZE) ||
    values.codexFingerprintDefaultMode !== DEFAULT_CODEX_FINGERPRINT_MODE
  ) {
    const codexFingerprintForceHTTP1 = values.codexFingerprintJA3
      ? false
      : values.codexFingerprintForceHTTP1;
    const codexFingerprintImagesForceHTTP1 = values.codexFingerprintJA3
      ? false
      : values.codexFingerprintImagesForceHTTP1;
    ensureMapInDoc(doc, ['codex-fingerprint']);
    doc.setIn(['codex-fingerprint', 'ja3'], values.codexFingerprintJA3);
    doc.deleteIn(['codex-fingerprint', 'browser-headers']);
    doc.deleteIn(['codex-fingerprint', 'stabilize-per-account']);
    doc.setIn(['codex-fingerprint', 'force-http1'], codexFingerprintForceHTTP1);
    doc.setIn(['codex-fingerprint', 'images-force-http1'], codexFingerprintImagesForceHTTP1);
    setIntFromStringInDoc(
      doc,
      ['codex-fingerprint', 'session-identity-pool-size'],
      values.codexFingerprintSessionIdentityPoolSize
    );
    doc.deleteIn(['codex-fingerprint', 'sessionIdentityPoolSize']);
    doc.setIn(['codex-fingerprint', 'default-mode'], values.codexFingerprintDefaultMode);
    doc.deleteIn(['codex-fingerprint', 'defaultMode']);
    deleteIfMapEmpty(doc, ['codex-fingerprint']);
  }
  if (
    docHas(doc, ['codex-header-defaults']) ||
    values.codexHeaderDefaultsUserAgent.trim() ||
    values.codexHeaderDefaultsBetaFeatures.trim() ||
    values.codexHeaderDefaultsOriginator.trim()
  ) {
    ensureMapInDoc(doc, ['codex-header-defaults']);
    setStringInDoc(
      doc,
      ['codex-header-defaults', 'user-agent'],
      values.codexHeaderDefaultsUserAgent
    );
    setStringInDoc(
      doc,
      ['codex-header-defaults', 'beta-features'],
      values.codexHeaderDefaultsBetaFeatures
    );
    setStringInDoc(
      doc,
      ['codex-header-defaults', 'originator'],
      values.codexHeaderDefaultsOriginator
    );
    deleteIfMapEmpty(doc, ['codex-header-defaults']);
  }
}
