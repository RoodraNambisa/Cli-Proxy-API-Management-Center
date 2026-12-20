import { readClientTools } from '@/utils/codexClientTools';
import { readCodexServiceTiers } from '@/utils/codexServiceTiers';
import { readTimeContext } from '@/features/proxyIp/settings';
import { readCodexBaseUrl } from '@/utils/codexUpstream';
import { readResponseGuard } from '@/utils/codexResponseGuard';
import { readCodexState } from '@/utils/codexStateOverride';
import { readCodexQuotaAutoDisable } from '@/utils/codexQuotaAutoDisable';
import { readCodexStreamTimeout } from '@/utils/codexStreamTimeout';
import { readCodexBooleanPolicy, readCodexRequestCompression } from '@/utils/codexPolicy';
import { readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import {
  normalizeCodexFingerprintMode,
  normalizeCodexSessionIdentityPoolSize,
  normalizeCodexTurnStatePolicy,
} from '@/types/config';
import { asRecord, parseBooleanValue, type YamlDocument } from './yaml';

// Resolve the merged maps once. These policy keys have strict types and must
// be checked before evaluating defaults in other sections.
export function readProviderPolicies(document: YamlDocument) {
  const codex = asRecord(readMergedYamlField(document, ['codex']));
  const modelSources = asRecord(readMergedYamlField(document, ['models']));
  return {
    codex,
    modelSources,
    baseUrl: readCodexBaseUrl(codex?.['base-url'] ?? codex?.baseUrl),
    allowClientServiceTier: readCodexBooleanPolicy(
      codex,
      'allow-client-service-tier',
      'allowClientServiceTier'
    ),
    upstreamRequestCompression: readCodexRequestCompression(codex),
    liveEnabled: readCodexBooleanPolicy(codex, 'live-enabled', 'liveEnabled'),
    passthroughPromptCacheKey: readCodexBooleanPolicy(
      codex,
      'passthrough-prompt-cache-key',
      'passthroughPromptCacheKey'
    ),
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
    observeQuota: readCodexBooleanPolicy(codex, 'observe-quota', 'observeQuota'),
    orphanDelegationCompatibility: readCodexBooleanPolicy(
      codex,
      'orphan-delegation-compatibility',
      'orphanDelegationCompatibility'
    ),
    optimizeMultiAgentV2: readCodexBooleanPolicy(
      codex,
      'optimize-multi-agent-v2',
      'optimizeMultiAgentV2'
    ),
  };
}

type ProviderPolicies = ReturnType<typeof readProviderPolicies>;

export function readProviders(
  document: YamlDocument,
  parsed: Record<string, unknown>,
  policies: ProviderPolicies
) {
  const { codex, modelSources } = policies;
  const modelCatalogSource = typeof modelSources?.catalog === 'string' ? modelSources.catalog : '';
  const codexCatalogSource =
    typeof modelSources?.['codex-catalog'] === 'string' ? modelSources['codex-catalog'] : '';
  const devinCatalogSource =
    typeof modelSources?.['devin-catalog'] === 'string' ? modelSources['devin-catalog'] : '';
  return {
    proxyUrl: typeof parsed['proxy-url'] === 'string' ? parsed['proxy-url'] : '',
    forceModelPrefix: Boolean(parsed['force-model-prefix']),
    codexIdentityConfuse: Boolean(codex?.['identity-confuse'] ?? codex?.identityConfuse),
    codexIdentityConfuseRequireSessionAffinity:
      codex?.['identity-confuse-require-session-affinity'] !== false,
    codexIdentityConfuseRestoreResponse: codex?.['identity-confuse-restore-response'] !== false,
    modelCatalogSource,
    codexCatalogSource,
    devinCatalogSource,
    codexClientTools: readClientTools(readMergedYamlField(document, ['client'])),
    codexBaseUrl: policies.baseUrl,
    codexAllowClientServiceTier: policies.allowClientServiceTier,
    codexServiceTierRules: readCodexServiceTiers(codex?.['service-tier-rules']),
  };
}

export function readCodexRuntime(policies: ProviderPolicies) {
  const { codex } = policies;
  return {
    codexPassthroughPromptCacheKey: policies.passthroughPromptCacheKey,
    codexStreamBootstrapBuffering: policies.streamBootstrapBuffering,
    codexStreamBootstrapTimeout: readCodexStreamTimeout(codex) ?? '',
    codexResponseSteering: readCodexBooleanPolicy(codex, 'response-steering', 'responseSteering'),
    codexEstimateClaudeInputTokens: policies.estimateClaudeInputTokens,
    codexObserveQuota: policies.observeQuota,
    codexTimeContext: readTimeContext(codex?.['time-context']),
    codexAutoCookie: codex?.['auto-cookie'] === true,
    codexAutoCookieOverride: codex?.['auto-cookie-override'] !== false,
    codexStateOverride: readCodexState(codex?.['state-override']),
    codexResponseGuard: readResponseGuard(codex?.['response-guard']),
    codexQuotaAutoDisable: readCodexQuotaAutoDisable(codex?.['quota-auto-disable']),
    codexOrphanDelegationCompatibility: policies.orphanDelegationCompatibility,
    codexOptimizeMultiAgentV2: policies.optimizeMultiAgentV2,
    codexSpoofSessionIdentity: Boolean(
      codex?.['spoof-session-identity'] ?? codex?.spoofSessionIdentity
    ),
    codexTurnStatePolicy: normalizeCodexTurnStatePolicy(
      codex?.['turn-state-policy'] ?? codex?.turnStatePolicy
    ),
    codexEnforceSoftwareIdentity:
      codex?.['enforce-software-identity'] === undefined &&
      codex?.enforceSoftwareIdentity === undefined
        ? true
        : parseBooleanValue(codex?.['enforce-software-identity'] ?? codex?.enforceSoftwareIdentity),
  };
}

export function readCodexIdentity(parsed: Record<string, unknown>) {
  const codexFingerprint = asRecord(parsed['codex-fingerprint'] ?? parsed.codexFingerprint);
  const codexHeaderDefaults = asRecord(
    parsed['codex-header-defaults'] ?? parsed.codexHeaderDefaults
  );
  const codexFingerprintJA3 = Boolean(codexFingerprint?.ja3 ?? codexFingerprint?.JA3);
  const codexFingerprintForceHTTP1 = codexFingerprintJA3
    ? false
    : Boolean(
        codexFingerprint?.['force-http1'] ??
        codexFingerprint?.forceHTTP1 ??
        codexFingerprint?.forceHttp1
      );
  const codexFingerprintImagesForceHTTP1 = codexFingerprintJA3
    ? false
    : Boolean(
        codexFingerprint?.['images-force-http1'] ??
        codexFingerprint?.imagesForceHTTP1 ??
        codexFingerprint?.imagesForceHttp1
      );
  const codexFingerprintDefaultMode = normalizeCodexFingerprintMode(
    codexFingerprint?.['default-mode'] ?? codexFingerprint?.defaultMode
  );
  const codexFingerprintSessionIdentityPoolSize = String(
    normalizeCodexSessionIdentityPoolSize(
      codexFingerprint?.['session-identity-pool-size'] ?? codexFingerprint?.sessionIdentityPoolSize
    )
  );
  return {
    codexFingerprintJA3,
    codexFingerprintForceHTTP1,
    codexFingerprintImagesForceHTTP1,
    codexFingerprintSessionIdentityPoolSize,
    codexFingerprintDefaultMode,
    codexHeaderDefaultsUserAgent:
      typeof codexHeaderDefaults?.['user-agent'] === 'string'
        ? codexHeaderDefaults['user-agent']
        : typeof codexHeaderDefaults?.userAgent === 'string'
          ? codexHeaderDefaults.userAgent
          : '',
    codexHeaderDefaultsBetaFeatures:
      typeof codexHeaderDefaults?.['beta-features'] === 'string'
        ? codexHeaderDefaults['beta-features']
        : typeof codexHeaderDefaults?.betaFeatures === 'string'
          ? codexHeaderDefaults.betaFeatures
          : '',
    codexHeaderDefaultsOriginator:
      typeof codexHeaderDefaults?.originator === 'string' ? codexHeaderDefaults.originator : '',
  };
}
