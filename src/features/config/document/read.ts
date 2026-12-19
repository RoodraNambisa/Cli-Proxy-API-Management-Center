import {
  defaultStorage,
  historyKeys,
  resolveStorage,
  type StorageDefaults,
  type StorageFields,
  type StorageSource,
} from '../observabilityDefaults';
import {
  readUsageMemoryInput,
  usageMemoryMaxDetails,
  usageMemoryRetentionDays,
} from '../usageMemory';
import { requireSettingsRoot } from './yaml';
import { logPolicyNode, readLogInteger } from './logPolicyYaml';
import { captureLimits, readCaptureValues } from './requestCapture';
import { parseEditableStream } from './stream';
import { readTierPolicy } from '@/utils/serviceTierPolicy';
import { readOAuthSettings } from '@/utils/oauthSettings';
import { readImageRefillRetries, readImageReturnPartial } from '@/features/chatgptWeb/imageRefill';
import { readImageAggregationConcurrency } from '@/features/chatgptWeb/imageAggregation';
import {
  readImageUsageMode,
  readImageUsageModelProfiles,
} from '@/features/chatgptWeb/imageUsageProfiles';
import { readGIFRatioException, readGIFRatioTolerance } from '@/features/chatgptWeb/gifAspectRatio';
import { readModelOutputFormats } from '@/features/chatgptWeb/imageOutputFormats';
import { readNetwork } from '@/features/network/settings';
import { emptyQueue, type QueueSettings } from '@/features/traffic/types';
import { readCredentialUsageCost, readTrafficVisibility } from '@/features/traffic/visibility';
import { readReplacementRules } from '@/utils/payloadReplace';
import { readClientTools } from '@/utils/codexClientTools';
import { readCodexServiceTiers } from '@/utils/codexServiceTiers';
import { readTLSTrustAnchors } from '@/features/chatgptWeb/tlsTrustAnchors';
import { readTimeContext } from '@/features/proxyIp/settings';
import { readCodexBaseUrl } from '@/utils/codexUpstream';
import { readResponseGuard } from '@/utils/codexResponseGuard';
import { readCodexState } from '@/utils/codexStateOverride';
import { readCodexQuotaAutoDisable } from '@/utils/codexQuotaAutoDisable';
import { readGrokConfig } from '@/utils/grokConfig';
import { readResponseModelRewrite } from '@/utils/responseModelRewrite';
import { normalizeClientApiKeyGroups } from '@/utils/apiKeyGroups';
import { normalizeMultimedia, readLiveMedia } from '@/utils/codexLiveMedia';
import { readCooldownMap } from '@/utils/routingYaml';
import { readCodexStreamTimeout } from '@/utils/codexStreamTimeout';
import { readCodexBooleanPolicy, readCodexRequestCompression } from '@/utils/codexPolicy';
import { readMergedYamlField, readOAuthErrorRulesYaml } from '@/utils/requestScopedErrorsYaml';
import { normalizeOAuthRequestScopedErrors } from '@/utils/requestScopedErrors';
import { isAlias, isMap, isScalar, isSeq, type Scalar, visit } from 'yaml';
import type { VisualConfigValues } from '@/types/visualConfig';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  COOLDOWN_STATUS_PATH,
  normalizeCooldownStatusCode,
  normalizeCodexFingerprintMode,
  normalizeCodexSessionIdentityPoolSize,
  normalizeCodexTurnStatePolicy,
} from '@/types/config';
import {
  asRecord,
  parseBooleanValue,
  parseIntegerList,
  parseStringList,
  parseIntegerStringList,
} from '@/features/config/document/yaml';
import { readApiKeyGroups, resolveApiKeysText } from '@/features/config/document/apiKeys';
import {
  parseChatGPTWebRemoteImageDownloadMode,
  parseNativeImagesConfig,
  parseDisabledImageGenerationToolAction,
  parseDisabledImageGenerationToolError,
} from '@/features/config/document/images';
import { parseCodexCustomModels } from '@/features/config/document/modelCatalog';
import {
  parseFixedErrorCooldowns,
  parseNonRetryableErrors,
  parseErrorResponseRewrites,
} from '@/features/config/document/errors';
import {
  normalizeRoutingPriorityOverrideStrategy,
  parseRoutingPriorityOverrides,
} from '@/features/config/document/routing';
import { parseAuthModelExclusions } from '@/features/config/document/exclusions';
import {
  parsePayloadRules,
  parsePayloadFilterRules,
  parseRawPayloadRules,
} from '@/features/config/document/payload';

function ordinaryValue({ value, source }: Scalar): unknown {
  if (typeof value !== 'bigint') return value;
  // BigInt has no negative zero.
  return value === 0n && source?.startsWith('-') ? -0 : Number(value);
}

export type VisualDocumentValues = VisualConfigValues & {
  legacySessionAffinity?: boolean;
  storageDefaults?: StorageDefaults;
};

export type VisualDraft = {
  values: Omit<VisualDocumentValues, keyof StorageFields>;
  storage: StorageSource;
};

export function readVisualDocument(
  yamlContent: string,
  storageDefaults = defaultStorage
): VisualDocumentValues {
  const { values, storage } = readVisualDraft(yamlContent);
  return { ...values, ...resolveStorage(storage, storageDefaults), storageDefaults };
}

export function readVisualDraft(yamlContent: string): VisualDraft {
  const { doc: document, first } = parseEditableStream(yamlContent);

  requireSettingsRoot(document);
  // Give ordinary form fields the same merge semantics as the specialized
  // readers. Opaque extension maps may use << as a plain string key.
  if (first.includes('<<')) {
    let hasMerge = false;
    visit(document, {
      Map(_, map) {
        const source = map.get('<<', true);
        if (isAlias(source) || isMap(source) || isSeq(source)) hasMerge = true;
      },
    });
    if (hasMerge) document.setSchema('1.2', { merge: true });
  }
  // Capture precision-sensitive values before switching this local tree to ordinary numbers.
  const preciseParsed = asRecord(document.toJS()) ?? {};
  const codexLiveMediaRelay = readLiveMedia(document, preciseParsed);
  const status = readCooldownMap(document) && logPolicyNode(document, COOLDOWN_STATUS_PATH);
  const cooldownCode =
    status === undefined || (isScalar(status) && status.value === null)
      ? 0
      : normalizeCooldownStatusCode(readLogInteger(document, COOLDOWN_STATUS_PATH));
  const multimedia = normalizeMultimedia(preciseParsed.multimedia, 'yaml');
  visit(document, {
    Scalar(_, node) {
      if (typeof node.value === 'bigint') node.value = ordinaryValue(node);
    },
  });
  const parsed = asRecord(document.toJS()) ?? {};
  const apiKeyGroups = normalizeClientApiKeyGroups(readApiKeyGroups(document));
  // Resolve aliases/merges for this map without changing legacy field readers.
  const oauthRequestScopedErrors =
    normalizeOAuthRequestScopedErrors(readOAuthErrorRulesYaml(document)) ?? {};
  const tls = asRecord(parsed.tls);
  const remoteManagement = asRecord(parsed['remote-management']);
  const codex = asRecord(readMergedYamlField(document, ['codex']));
  const modelSources = asRecord(readMergedYamlField(document, ['models']));
  const modelCatalogSource = typeof modelSources?.catalog === 'string' ? modelSources.catalog : '';
  const codexCatalogSource =
    typeof modelSources?.['codex-catalog'] === 'string' ? modelSources['codex-catalog'] : '';
  const devinCatalogSource =
    typeof modelSources?.['devin-catalog'] === 'string' ? modelSources['devin-catalog'] : '';
  const codexBaseUrl = readCodexBaseUrl(codex?.['base-url'] ?? codex?.baseUrl);
  const codexAllowClientServiceTier = readCodexBooleanPolicy(
    codex,
    'allow-client-service-tier',
    'allowClientServiceTier'
  );
  const codexUpstreamRequestCompression = readCodexRequestCompression(codex);
  const codexLiveEnabled =
    codex && Object.prototype.hasOwnProperty.call(codex, 'live-enabled')
      ? codex['live-enabled']
      : codex?.liveEnabled;
  if (codexLiveEnabled != null && typeof codexLiveEnabled !== 'boolean') {
    throw new Error('codex.live-enabled must be a boolean');
  }
  const codexPassthroughPromptCacheKey = readCodexBooleanPolicy(
    codex,
    'passthrough-prompt-cache-key',
    'passthroughPromptCacheKey'
  );
  const codexFingerprint = asRecord(parsed['codex-fingerprint'] ?? parsed.codexFingerprint);
  const codexStreamBootstrapBuffering = readCodexBooleanPolicy(
    codex,
    'stream-bootstrap-buffering',
    'streamBootstrapBuffering'
  );
  const codexEstimateClaudeInputTokens = readCodexBooleanPolicy(
    codex,
    'estimate-claude-input-tokens',
    'estimateClaudeInputTokens'
  );
  const codexObserveQuota = readCodexBooleanPolicy(codex, 'observe-quota', 'observeQuota');
  const codexHeaderDefaults = asRecord(
    parsed['codex-header-defaults'] ?? parsed.codexHeaderDefaults
  );
  const codexOrphanDelegationCompatibility = readCodexBooleanPolicy(
    codex,
    'orphan-delegation-compatibility',
    'orphanDelegationCompatibility'
  );
  const codexOptimizeMultiAgentV2 = readCodexBooleanPolicy(
    codex,
    'optimize-multi-agent-v2',
    'optimizeMultiAgentV2'
  );
  const chatgptWeb = asRecord(parsed['chatgpt-web'] ?? parsed.chatgptWeb);
  const chatgptWebAutoDeleteDeadPrioritiesRaw =
    chatgptWeb && Object.prototype.hasOwnProperty.call(chatgptWeb, 'auto-delete-dead-priorities')
      ? chatgptWeb['auto-delete-dead-priorities']
      : chatgptWeb?.autoDeleteDeadPriorities;
  const quotaExceeded = asRecord(parsed['quota-exceeded']);
  const authMaintenance = asRecord(parsed['auth-maintenance']);
  const images = asRecord(parsed.images);
  const imagesChatGPTWeb = asRecord(images?.['chatgpt-web'] ?? images?.chatgptWeb);
  const imageReasoningMode =
    imagesChatGPTWeb && Object.prototype.hasOwnProperty.call(imagesChatGPTWeb, 'reasoning-mode')
      ? imagesChatGPTWeb['reasoning-mode']
      : imagesChatGPTWeb?.reasoningMode;
  if (imageReasoningMode !== undefined && typeof imageReasoningMode !== 'string') {
    throw new Error('images.chatgpt-web.reasoning-mode must be a string');
  }
  const pprof = asRecord(parsed.pprof);
  const routing = asRecord(readMergedYamlField(document, ['routing']));
  const payload = asRecord(readMergedYamlField(document, ['payload']));
  const streaming = asRecord(parsed.streaming);
  const legacyImagesOverrideUnsupportedParams = Boolean(
    images?.['override-unsupported-params'] ?? images?.overrideUnsupportedParams
  );
  const imagesOverrideResponseFormatUrl =
    images?.['override-response-format-url'] === undefined &&
    images?.overrideResponseFormatUrl === undefined &&
    images?.overrideResponseFormatURL === undefined
      ? legacyImagesOverrideUnsupportedParams
      : Boolean(
          images?.['override-response-format-url'] ??
          images?.overrideResponseFormatUrl ??
          images?.overrideResponseFormatURL
        );
  const imagesResponseFormatUrlDataUrl =
    images?.['response-format-url-data-url'] === undefined &&
    images?.responseFormatUrlDataUrl === undefined &&
    images?.responseFormatURLDataURL === undefined
      ? DEFAULT_VISUAL_VALUES.images.responseFormatUrlDataUrl
      : Boolean(
          images?.['response-format-url-data-url'] ??
          images?.responseFormatUrlDataUrl ??
          images?.responseFormatURLDataURL
        );
  const imagesOverrideTransparentBackground =
    images?.['override-transparent-background'] === undefined &&
    images?.overrideTransparentBackground === undefined
      ? legacyImagesOverrideUnsupportedParams
      : Boolean(
          images?.['override-transparent-background'] ?? images?.overrideTransparentBackground
        );
  const imagesOverrideInputFidelity =
    images?.['override-input-fidelity'] === undefined && images?.overrideInputFidelity === undefined
      ? legacyImagesOverrideUnsupportedParams
      : Boolean(images?.['override-input-fidelity'] ?? images?.overrideInputFidelity);
  const imagesEnableFreePlanImageModel =
    images?.['enable-free-plan-image-model'] === undefined &&
    images?.enableFreePlanImageModel === undefined
      ? DEFAULT_VISUAL_VALUES.images.enableFreePlanImageModel
      : Boolean(images?.['enable-free-plan-image-model'] ?? images?.enableFreePlanImageModel);
  const imagesEnableStreamFlush =
    images?.['enable-stream-flush'] === undefined && images?.enableStreamFlush === undefined
      ? DEFAULT_VISUAL_VALUES.images.enableStreamFlush
      : Boolean(images?.['enable-stream-flush'] ?? images?.enableStreamFlush);
  const routingSessionAffinityFailoverRaw =
    routing?.['session-affinity-failover'] ??
    routing?.sessionAffinityFailover ??
    routing?.['sessionAffinityFailover'];
  const routingSessionAffinityAcrossPriorities =
    routing && Object.prototype.hasOwnProperty.call(routing, 'session-affinity-across-priorities')
      ? routing['session-affinity-across-priorities']
      : routing?.sessionAffinityAcrossPriorities;
  if (
    routingSessionAffinityAcrossPriorities != null &&
    typeof routingSessionAffinityAcrossPriorities !== 'boolean'
  ) {
    throw new Error('routing.session-affinity-across-priorities must be a boolean');
  }
  const routingSessionAffinityCapacitySpillover =
    routing && Object.prototype.hasOwnProperty.call(routing, 'session-affinity-capacity-spillover')
      ? routing['session-affinity-capacity-spillover']
      : routing?.sessionAffinityCapacitySpillover;
  if (
    routingSessionAffinityCapacitySpillover != null &&
    typeof routingSessionAffinityCapacitySpillover !== 'boolean'
  ) {
    throw new Error('routing.session-affinity-capacity-spillover must be a boolean');
  }
  const routingSessionAffinitySubagents =
    routing && Object.prototype.hasOwnProperty.call(routing, 'session-affinity-subagents')
      ? routing['session-affinity-subagents']
      : routing?.sessionAffinitySubagents;
  if (
    routingSessionAffinitySubagents != null &&
    typeof routingSessionAffinitySubagents !== 'boolean'
  ) {
    throw new Error('routing.session-affinity-subagents must be a boolean');
  }
  const routingSessionAffinityLCP =
    routing && Object.prototype.hasOwnProperty.call(routing, 'session-affinity-lcp')
      ? routing['session-affinity-lcp']
      : routing?.sessionAffinityLCP;
  if (routingSessionAffinityLCP != null && typeof routingSessionAffinityLCP !== 'boolean') {
    throw new Error('routing.session-affinity-lcp must be a boolean');
  }
  const routingSessionAffinityUseHistory =
    routing && Object.prototype.hasOwnProperty.call(routing, 'session-affinity-use-history')
      ? routing['session-affinity-use-history']
      : routing?.sessionAffinityUseHistory;
  if (
    routingSessionAffinityUseHistory != null &&
    typeof routingSessionAffinityUseHistory !== 'boolean'
  ) {
    throw new Error('routing.session-affinity-use-history must be a boolean');
  }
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
  const authFilesPagination = asRecord(remoteManagement?.['auth-files-pagination']);
  const requestLogRetention = asRecord(preciseParsed['request-log-retention']);
  const logLimit = (path: string, fallback: unknown) => {
    const value = readLogInteger(document, path);
    return Number.isSafeInteger(value) ? value : fallback;
  };
  // A late /config can change both the defaults and whether camelCase keys are active.
  // Keep only the provided scalars, including explicit false and zero, from this parse.
  const storage: StorageSource = { explicit: {}, legacy: {} };
  function readStorage<K extends keyof StorageFields>(
    field: K,
    value: unknown,
    convert: (value: unknown) => StorageFields[K],
    legacy?: unknown
  ) {
    if (value != null) storage.explicit[field] = convert(value);
    else if (legacy != null) storage.legacy[field] = convert(legacy);
  }
  readStorage('requestLog', parsed['request-log'], parseBooleanValue);
  readStorage('requestErrorLog', parsed['request-error-log'], parseBooleanValue);
  readStorage(
    'requestLogRetentionMaxTotalSizeMb',
    logLimit('request-log-retention.max-total-size-mb', requestLogRetention?.['max-total-size-mb']),
    String
  );
  readStorage(
    'requestLogRetentionDays',
    logLimit('request-log-retention.days', requestLogRetention?.days),
    String
  );
  for (const [field, key] of historyKeys) {
    if (field === 'usageStatisticsPersistenceEnabled') {
      readStorage(field, parsed[key], parseBooleanValue, parsed[field]);
    } else {
      const value =
        field === 'logsRetentionDays' || field === 'logsMaxTotalSizeMb'
          ? logLimit(key, parsed[key])
          : parsed[key];
      readStorage(field, value, String, parsed[field]);
    }
  }
  const capture = readCaptureValues(asRecord(remoteManagement?.['request-capture']));
  for (const { field, key } of captureLimits) {
    capture[field] = String(logLimit('remote-management.request-capture.' + key, capture[field]));
  }
  const liveLogs = asRecord(remoteManagement?.['live-logs'] ?? remoteManagement?.liveLogs);
  const diagnostics = asRecord(remoteManagement?.diagnostics);
  const detailLevel = diagnostics?.['detail-level'] ?? diagnostics?.detailLevel;
  const diagnosticsDetailLevel =
    typeof detailLevel === 'string' && detailLevel.trim().toLowerCase() === 'full'
      ? 'full'
      : 'safe';

  const legacySessionAffinity = routing?.['claude-code-session-affinity'] === true;
  const newValues: VisualDraft['values'] = {
    grok: readGrokConfig(readMergedYamlField(document, ['xai'])),
    host: typeof parsed.host === 'string' ? parsed.host : '',
    port: String(parsed.port ?? ''),

    tlsEnable: Boolean(tls?.enable),
    tlsCert: typeof tls?.cert === 'string' ? tls.cert : '',
    tlsKey: typeof tls?.key === 'string' ? tls.key : '',

    rmAllowRemote: Boolean(remoteManagement?.['allow-remote']),
    rmSecretKey:
      typeof remoteManagement?.['secret-key'] === 'string' ? remoteManagement['secret-key'] : '',
    rmDisableControlPanel: Boolean(remoteManagement?.['disable-control-panel']),
    rmAuthFilesPagination: Boolean(authFilesPagination?.enabled),
    rmLiveLogs: Boolean(liveLogs?.enabled),
    ...capture,
    rmDiagnosticsDetailLevel: diagnosticsDetailLevel,
    rmAccessPath:
      typeof remoteManagement?.['access-path'] === 'string'
        ? remoteManagement['access-path']
        : typeof remoteManagement?.accessPath === 'string'
          ? remoteManagement.accessPath
          : '',
    rmPanelRepo:
      typeof remoteManagement?.['panel-github-repository'] === 'string'
        ? remoteManagement['panel-github-repository']
        : typeof remoteManagement?.['panel-repo'] === 'string'
          ? remoteManagement['panel-repo']
          : '',

    authDir: typeof parsed['auth-dir'] === 'string' ? parsed['auth-dir'] : '',
    apiKeysText: resolveApiKeysText(parsed, document),
    apiKeyNames: Object.fromEntries(
      apiKeyGroups.filter((group) => group.name).map((group) => [group.apiKey, group.name!])
    ),
    codexCustomModels: parseCodexCustomModels(
      parsed['codex-custom-models'] ?? parsed.codexCustomModels
    ),

    debug: Boolean(parsed.debug),
    commercialMode: Boolean(parsed['commercial-mode']),
    loggingToFile: Boolean(parsed['logging-to-file']),
    errorLogsMaxFiles: String(
      logLimit('error-logs-max-files', preciseParsed['error-logs-max-files'] ?? 10)
    ),
    usageStatisticsEnabled: Boolean(parsed['usage-statistics-enabled']),
    usageStatisticsMemoryMaxDetails: readUsageMemoryInput(document, usageMemoryMaxDetails),
    usageStatisticsMemoryRetentionDays: readUsageMemoryInput(document, usageMemoryRetentionDays),
    usageCorrelationIdMode: (() => {
      const mode = String(readMergedYamlField(document, ['usage-correlation-id-mode']) ?? '')
        .trim()
        .toLowerCase();
      return mode === 'raw' || mode === 'off' ? mode : 'masked';
    })(),
    pprofEnable: Boolean(pprof?.enable),
    pprofAddr: typeof pprof?.addr === 'string' ? pprof.addr : '',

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
    codexBaseUrl,
    codexAllowClientServiceTier,
    codexServiceTierRules: readCodexServiceTiers(codex?.['service-tier-rules']),
    videoBindingTTL: String(parsed['video-result-auth-cache-ttl'] || '3h'),
    network: readNetwork(document, preciseParsed, codex ?? undefined),
    codexUpstreamRequestCompression,
    codexLiveEnabled: codexLiveEnabled ?? false,
    multimediaCodexVideo: multimedia.codexVideo,
    multimediaLiveSessions: multimedia.liveSessions,
    codexLiveMediaRelay,
    codexPassthroughPromptCacheKey: codexPassthroughPromptCacheKey ?? false,
    codexStreamBootstrapBuffering: codexStreamBootstrapBuffering ?? false,
    codexStreamBootstrapTimeout: readCodexStreamTimeout(codex) ?? '',
    codexResponseSteering: readCodexBooleanPolicy(codex, 'response-steering', 'responseSteering'),
    codexEstimateClaudeInputTokens: codexEstimateClaudeInputTokens ?? false,
    codexObserveQuota: codexObserveQuota ?? false,
    codexTimeContext: readTimeContext(codex?.['time-context']),
    codexAutoCookie: codex?.['auto-cookie'] === true,
    codexAutoCookieOverride: codex?.['auto-cookie-override'] !== false,
    codexStateOverride: readCodexState(codex?.['state-override']),
    codexResponseGuard: readResponseGuard(codex?.['response-guard']),
    codexQuotaAutoDisable: readCodexQuotaAutoDisable(codex?.['quota-auto-disable']),
    codexOrphanDelegationCompatibility: codexOrphanDelegationCompatibility ?? false,
    codexOptimizeMultiAgentV2: codexOptimizeMultiAgentV2 ?? false,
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
    chatgptWebAutoRelogin: Boolean(chatgptWeb?.['auto-relogin'] ?? chatgptWeb?.autoRelogin),
    chatgptWebAutoReloginWorkers: String(
      chatgptWeb?.['auto-relogin-workers'] ??
        chatgptWeb?.autoReloginWorkers ??
        DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginWorkers
    ),
    chatgptWebAutoReloginQueueSize: String(
      chatgptWeb?.['auto-relogin-queue-size'] ??
        chatgptWeb?.autoReloginQueueSize ??
        DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginQueueSize
    ),
    chatgptWebManualReloginConcurrency: String(
      chatgptWeb?.['manual-relogin-concurrency'] ??
        chatgptWeb?.manualReloginConcurrency ??
        DEFAULT_VISUAL_VALUES.chatgptWebManualReloginConcurrency
    ),
    chatgptWebApi798AutoLoginEnabled: Boolean(
      chatgptWeb?.['api798-auto-login-enabled'] ?? chatgptWeb?.api798AutoLoginEnabled
    ),
    chatgptWebSessionCookieRefreshOnTokenFailure: Boolean(
      chatgptWeb?.['session-cookie-refresh-on-token-failure'] ??
      chatgptWeb?.sessionCookieRefreshOnTokenFailure
    ),
    chatgptWebTLSTrustAnchorsEnabled: readTLSTrustAnchors(
      chatgptWeb?.['tls-trust-anchors-enabled']
    ),
    chatgptWebForceSessionRefreshOnImport:
      (chatgptWeb?.['force-session-refresh-on-import'] ??
        chatgptWeb?.forceSessionRefreshOnImport) !== false,
    chatgptWebAutoDeleteDeadAuths: parseBooleanValue(
      chatgptWeb?.['auto-delete-dead-auths'] ?? chatgptWeb?.autoDeleteDeadAuths
    ),
    chatgptWebInvalidPasskeyResponseAsDead: parseBooleanValue(
      chatgptWeb?.['invalid-passkey-response-as-dead'] ?? chatgptWeb?.invalidPasskeyResponseAsDead
    ),
    chatgptWebAutoDeleteDeadPriorities: parseIntegerStringList(
      chatgptWebAutoDeleteDeadPrioritiesRaw
    ),
    chatgptWebImageUpstreamModel:
      typeof imagesChatGPTWeb?.['upstream-model'] === 'string'
        ? imagesChatGPTWeb['upstream-model']
        : typeof imagesChatGPTWeb?.upstreamModel === 'string'
          ? imagesChatGPTWeb.upstreamModel
          : DEFAULT_VISUAL_VALUES.chatgptWebImageUpstreamModel,
    chatgptWebImageReasoningMode: (imageReasoningMode ?? 'auto').trim().toLowerCase() || 'auto',
    chatgptWebModelOutputFormats: readModelOutputFormats(
      imagesChatGPTWeb?.['model-output-formats']
    ),
    chatgptWebImageUsageProfile: readImageUsageMode(
      asRecord(chatgptWeb?.['image-usage'])?.['estimation-profile']
    ),
    chatgptWebImageUsageModelProfiles: readImageUsageModelProfiles(
      asRecord(chatgptWeb?.['image-usage'])?.['model-profiles']
    ),
    chatgptWebImageModels: parseStringList(
      imagesChatGPTWeb?.['image-models'] ?? imagesChatGPTWeb?.imageModels
    ),
    chatgptWebIgnoreUnsupportedImageParams: Boolean(
      imagesChatGPTWeb?.['ignore-unsupported-params'] ?? imagesChatGPTWeb?.ignoreUnsupportedParams
    ),
    chatgptWebSanitizeErrorResponses: parseBooleanValue(
      imagesChatGPTWeb?.['sanitize-error-responses'] ?? imagesChatGPTWeb?.sanitizeErrorResponses
    ),
    chatgptWebAutoCleanupLibraryOnFull: parseBooleanValue(
      imagesChatGPTWeb?.['auto-cleanup-library-on-full'] ??
        imagesChatGPTWeb?.autoCleanupLibraryOnFull
    ),
    chatgptWebNormalizeMismatchedImageMime: parseBooleanValue(
      imagesChatGPTWeb?.['normalize-mismatched-image-mime'] ??
        imagesChatGPTWeb?.normalizeMismatchedImageMime
    ),
    chatgptWebRemoteImageUrlEnabled: parseBooleanValue(
      imagesChatGPTWeb?.['remote-image-url-enabled'] ?? imagesChatGPTWeb?.remoteImageUrlEnabled
    ),
    chatgptWebRemoteImageUrlDownloadMode: parseChatGPTWebRemoteImageDownloadMode(
      imagesChatGPTWeb?.['remote-image-url-download-mode'] ??
        imagesChatGPTWeb?.remoteImageUrlDownloadMode
    ),
    chatgptWebNormalizeRemoteImageMime: parseBooleanValue(
      imagesChatGPTWeb?.['normalize-remote-image-mime'] ??
        imagesChatGPTWeb?.normalizeRemoteImageMime ??
        DEFAULT_VISUAL_VALUES.chatgptWebNormalizeRemoteImageMime
    ),
    chatgptWebAdaptSizeToAspectRatio: parseBooleanValue(
      imagesChatGPTWeb?.['adapt-size-to-aspect-ratio'] ?? imagesChatGPTWeb?.adaptSizeToAspectRatio
    ),
    chatgptWebGIFAllowAspectRatioMismatch: readGIFRatioException(
      imagesChatGPTWeb?.['gif-allow-aspect-ratio-mismatch'] ??
        imagesChatGPTWeb?.gifAllowAspectRatioMismatch
    ),
    chatgptWebGIFAspectRatioMaxErrorPercent: String(
      readGIFRatioTolerance(
        imagesChatGPTWeb?.['gif-aspect-ratio-max-error-percent'] ??
          imagesChatGPTWeb?.gifAspectRatioMaxErrorPercent
      ) ?? ''
    ),
    chatgptWebStrictSize: parseBooleanValue(
      imagesChatGPTWeb?.['strict-size'] ?? imagesChatGPTWeb?.strictSize
    ),
    chatgptWebAspectRatioMaxErrorPercent: String(
      imagesChatGPTWeb?.['aspect-ratio-max-error-percent'] ??
        imagesChatGPTWeb?.aspectRatioMaxErrorPercent ??
        DEFAULT_VISUAL_VALUES.chatgptWebAspectRatioMaxErrorPercent
    ),
    chatgptWebResizeToRequestedSize: parseBooleanValue(
      imagesChatGPTWeb?.['resize-to-requested-size'] ?? imagesChatGPTWeb?.resizeToRequestedSize
    ),
    chatgptWebResizeFilter: String(
      imagesChatGPTWeb?.['resize-filter'] ??
        imagesChatGPTWeb?.resizeFilter ??
        DEFAULT_VISUAL_VALUES.chatgptWebResizeFilter
    ),
    chatgptWebMaxResizeEdgePixels: String(
      imagesChatGPTWeb?.['max-resize-edge-pixels'] ??
        imagesChatGPTWeb?.maxResizeEdgePixels ??
        DEFAULT_VISUAL_VALUES.chatgptWebMaxResizeEdgePixels
    ),
    chatgptWebMaxImageResponseMegabytes: String(
      imagesChatGPTWeb?.['max-image-response-megabytes'] ??
        imagesChatGPTWeb?.maxImageResponseMegabytes ??
        DEFAULT_VISUAL_VALUES.chatgptWebMaxImageResponseMegabytes
    ),
    chatgptWebNAggregationMaxRetries: String(
      readImageRefillRetries(imagesChatGPTWeb?.['n-aggregation-max-retries'])
    ),
    chatgptWebNAggregationReturnPartial: readImageReturnPartial(
      imagesChatGPTWeb?.['n-aggregation-return-partial']
    ),
    chatgptWebNAggregationConcurrency: String(
      readImageAggregationConcurrency(imagesChatGPTWeb?.['n-aggregation-concurrency'])
    ),
    chatgptWebMaxN: String(
      imagesChatGPTWeb?.['max-n'] ?? imagesChatGPTWeb?.maxN ?? DEFAULT_VISUAL_VALUES.chatgptWebMaxN
    ),
    chatgptWebImageMaxInFlight: String(
      imagesChatGPTWeb?.['max-in-flight'] ??
        imagesChatGPTWeb?.maxInFlight ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMaxInFlight
    ),
    chatgptWebImageAdmissionQueueSize: String(
      imagesChatGPTWeb?.['admission-queue-size'] ??
        imagesChatGPTWeb?.admissionQueueSize ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionQueueSize
    ),
    chatgptWebImageAdmissionWaitMilliseconds: String(
      imagesChatGPTWeb?.['admission-wait-milliseconds'] ??
        imagesChatGPTWeb?.admissionWaitMilliseconds ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageAdmissionWaitMilliseconds
    ),
    chatgptWebImageMaxFinalizers: String(
      imagesChatGPTWeb?.['max-finalizers'] ??
        imagesChatGPTWeb?.maxFinalizers ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMaxFinalizers
    ),
    chatgptWebImageCompletionReserveMegabytes: String(
      imagesChatGPTWeb?.['completion-reserve-megabytes'] ??
        imagesChatGPTWeb?.completionReserveMegabytes ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageCompletionReserveMegabytes
    ),
    chatgptWebImageMemoryCapacityMegabytes: String(
      imagesChatGPTWeb?.['memory-capacity-megabytes'] ??
        imagesChatGPTWeb?.memoryCapacityMegabytes ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryCapacityMegabytes
    ),
    chatgptWebImagePollConcurrency: String(
      imagesChatGPTWeb?.['poll-concurrency'] ??
        imagesChatGPTWeb?.pollConcurrency ??
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollConcurrency
    ),
    chatgptWebImagePollStallBreakerEnabled: parseBooleanValue(
      imagesChatGPTWeb?.['poll-stall-breaker-enabled'] ??
        imagesChatGPTWeb?.pollStallBreakerEnabled ??
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallBreakerEnabled
    ),
    chatgptWebImagePollStallSeconds: String(
      imagesChatGPTWeb?.['poll-stall-seconds'] ??
        imagesChatGPTWeb?.pollStallSeconds ??
        DEFAULT_VISUAL_VALUES.chatgptWebImagePollStallSeconds
    ),
    chatgptWebImageRequestTimeoutSeconds: String(
      imagesChatGPTWeb?.['request-timeout-seconds'] ??
        imagesChatGPTWeb?.requestTimeoutSeconds ??
        '0'
    ),
    chatgptWebImageBootstrapTimeoutSeconds: String(
      imagesChatGPTWeb?.['bootstrap-timeout-seconds'] ??
        imagesChatGPTWeb?.bootstrapTimeoutSeconds ??
        '0'
    ),
    chatgptWebImageBootstrapRetries: String(
      imagesChatGPTWeb?.['bootstrap-retries'] ?? imagesChatGPTWeb?.bootstrapRetries ?? '0'
    ),
    chatgptWebImageMemoryFinalizerConcurrency: String(
      imagesChatGPTWeb?.['memory-finalizer-concurrency'] ??
        imagesChatGPTWeb?.memoryFinalizerConcurrency ??
        DEFAULT_VISUAL_VALUES.chatgptWebImageMemoryFinalizerConcurrency
    ),
    requestRetry: String(parsed['request-retry'] ?? ''),
    maxRetryCredentials: String(parsed['max-retry-credentials'] ?? ''),
    maxRetryInterval: String(parsed['max-retry-interval'] ?? ''),
    routingCooldownStatusCode: cooldownCode ? String(cooldownCode) : '',
    routingRebind:
      routing?.['session-affinity-rebind-on'] === 'never'
        ? 'never'
        : routing?.['session-affinity-rebind-on'] === 'quota'
          ? 'quota'
          : 'any',
    routingNeverModels: Array.isArray(routing?.['session-affinity-rebind-on-models'])
      ? routing['session-affinity-rebind-on-models'].join('\n')
      : '',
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
    nonRetryableErrors: Object.prototype.hasOwnProperty.call(parsed, 'non-retryable-errors')
      ? parseNonRetryableErrors(parsed['non-retryable-errors'])
      : Object.prototype.hasOwnProperty.call(parsed, 'nonRetryableErrors')
        ? parseNonRetryableErrors(parsed.nonRetryableErrors)
        : DEFAULT_VISUAL_VALUES.nonRetryableErrors.map((rule) => ({ ...rule })),
    oauthSettings: readOAuthSettings(readMergedYamlField(document, ['oauth-settings'])),
    oauthRequestScopedErrors,
    authModelExclusions: parseAuthModelExclusions(
      readMergedYamlField(document, ['auth-model-exclusions', 'authModelExclusions'])
    ),
    disabledImageGenerationToolFallback: parseBooleanValue(
      parsed['disabled-image-generation-tool-fallback'] ??
        parsed.disabledImageGenerationToolFallback
    ),
    disabledImageGenerationToolAction: parseDisabledImageGenerationToolAction(
      parsed['disabled-image-generation-tool-action'] ?? parsed.disabledImageGenerationToolAction
    ),
    disabledImageGenerationToolError: parseDisabledImageGenerationToolError(
      parsed['disabled-image-generation-tool-error'] ?? parsed.disabledImageGenerationToolError
    ),
    wsAuth: Boolean(parsed['ws-auth']),

    quotaAntigravityCredits: Boolean(quotaExceeded?.['antigravity-credits'] ?? true),

    authMaintenance: {
      enable: Boolean(authMaintenance?.enable),
      scanIntervalSeconds:
        authMaintenance?.['scan-interval-seconds'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.scanIntervalSeconds
          : String(authMaintenance['scan-interval-seconds'] ?? ''),
      deleteIntervalSeconds:
        authMaintenance?.['delete-interval-seconds'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.deleteIntervalSeconds
          : String(authMaintenance['delete-interval-seconds'] ?? ''),
      deleteStatusCodes:
        authMaintenance?.['delete-status-codes'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.deleteStatusCodes
          : parseIntegerList(authMaintenance['delete-status-codes']),
      deleteQuotaExceeded: Boolean(authMaintenance?.['delete-quota-exceeded']),
      quotaStrikeThreshold:
        authMaintenance?.['quota-strike-threshold'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.quotaStrikeThreshold
          : String(authMaintenance['quota-strike-threshold'] ?? ''),
      disableQuotaExceeded: Boolean(authMaintenance?.['disable-quota-exceeded']),
      disableQuotaStrikeThreshold:
        authMaintenance?.['disable-quota-strike-threshold'] === undefined
          ? DEFAULT_VISUAL_VALUES.authMaintenance.disableQuotaStrikeThreshold
          : String(authMaintenance['disable-quota-strike-threshold'] ?? ''),
    },

    images: {
      codexModel:
        typeof images?.['codex-model'] === 'string'
          ? images['codex-model']
          : typeof images?.codexModel === 'string'
            ? images.codexModel
            : DEFAULT_VISUAL_VALUES.images.codexModel,
      codexRequestTimeoutSeconds: String(
        images?.['codex-request-timeout-seconds'] ?? images?.codexRequestTimeoutSeconds ?? '0'
      ),
      imageModel:
        typeof images?.['image-model'] === 'string'
          ? images['image-model']
          : typeof images?.imageModel === 'string'
            ? images.imageModel
            : DEFAULT_VISUAL_VALUES.images.imageModel,
      imageModels: parseStringList(images?.['image-models'] ?? images?.imageModels),
      enableFreePlanImageModel: imagesEnableFreePlanImageModel,
      enableNAggregation:
        images?.['enable-n-aggregation'] === undefined && images?.enableNAggregation === undefined
          ? DEFAULT_VISUAL_VALUES.images.enableNAggregation
          : Boolean(images?.['enable-n-aggregation'] ?? images?.enableNAggregation),
      enableStreamFlush: imagesEnableStreamFlush,
      overrideResponseFormatUrl: imagesOverrideResponseFormatUrl,
      responseFormatUrlDataUrl: imagesResponseFormatUrlDataUrl,
      overrideTransparentBackground: imagesOverrideTransparentBackground,
      overrideInputFidelity: imagesOverrideInputFidelity,
      unsupportedStatusCode:
        images?.['unsupported-status-code'] === undefined &&
        images?.unsupportedStatusCode === undefined
          ? DEFAULT_VISUAL_VALUES.images.unsupportedStatusCode
          : String(images?.['unsupported-status-code'] ?? images?.unsupportedStatusCode ?? ''),
      streamFlushIntervalMs:
        images?.['stream-flush-interval-ms'] === undefined &&
        images?.streamFlushIntervalMs === undefined &&
        images?.streamFlushIntervalMS === undefined
          ? DEFAULT_VISUAL_VALUES.images.streamFlushIntervalMs
          : String(
              images?.['stream-flush-interval-ms'] ??
                images?.streamFlushIntervalMs ??
                images?.streamFlushIntervalMS ??
                ''
            ),
      streamFlushMinBytes:
        images?.['stream-flush-min-bytes'] === undefined &&
        images?.streamFlushMinBytes === undefined
          ? DEFAULT_VISUAL_VALUES.images.streamFlushMinBytes
          : String(images?.['stream-flush-min-bytes'] ?? images?.streamFlushMinBytes ?? ''),
      native: parseNativeImagesConfig(images?.native),
    },

    routingStrategy: normalizeRoutingPriorityOverrideStrategy(routing?.strategy) || 'round-robin',
    routingFillFirstRange: String(
      routing?.['fill-first-range'] ??
        routing?.fillFirstRange ??
        DEFAULT_VISUAL_VALUES.routingFillFirstRange
    ),
    routingFillFirstPerAuthRpm: String(
      routing?.['fill-first-per-auth-rpm'] ??
        routing?.fillFirstPerAuthRpm ??
        DEFAULT_VISUAL_VALUES.routingFillFirstPerAuthRpm
    ),
    routingAdmission: {
      concurrency: Number(routing?.['per-auth-concurrency'] ?? 0),
      queue: { ...emptyQueue(), ...asRecord(routing?.queue) } as QueueSettings,
      maxQueuedRequests: Number(asRecord(parsed.admission)?.['max-queued-requests'] ?? 1024),
      maxQueuedBytes: Number(asRecord(parsed.admission)?.['max-queued-bytes'] ?? 268435456),
    },
    trafficVisibility: readTrafficVisibility(parsed['management-ui']),
    credentialUsageCost: readCredentialUsageCost(parsed['management-ui']),
    routingPerAuthRequestLimit: String(
      routing?.['per-auth-request-limit'] ??
        routing?.perAuthRequestLimit ??
        DEFAULT_VISUAL_VALUES.routingPerAuthRequestLimit
    ),
    routingPerAuthRequestWindowMinutes: String(
      routing?.['per-auth-request-window-minutes'] ??
        routing?.perAuthRequestWindowMinutes ??
        DEFAULT_VISUAL_VALUES.routingPerAuthRequestWindowMinutes
    ),
    routingPriorityOverrides: parseRoutingPriorityOverrides(
      routing?.['priority-overrides'] ?? routing?.priorityOverrides
    ),
    ...(legacySessionAffinity && { legacySessionAffinity }),
    routingSessionAffinity:
      legacySessionAffinity || Boolean(routing?.['session-affinity'] ?? routing?.sessionAffinity),
    routingSessionAffinityAcrossPriorities: routingSessionAffinityAcrossPriorities ?? false,
    routingServiceTierPolicy: readTierPolicy(routing?.['service-tier-policy']) ?? 'inherit',
    routingSessionAffinityCapacitySpillover: routingSessionAffinityCapacitySpillover ?? false,
    routingSessionAffinitySubagents: routingSessionAffinitySubagents ?? false,
    routingSessionAffinityLCP: routingSessionAffinityLCP ?? false,
    routingSessionAffinityUseHistory: routingSessionAffinityUseHistory ?? true,
    routingSessionAffinityFailover:
      routingSessionAffinityFailoverRaw === undefined || routingSessionAffinityFailoverRaw === null
        ? DEFAULT_VISUAL_VALUES.routingSessionAffinityFailover
        : Boolean(routingSessionAffinityFailoverRaw),
    routingSessionAffinityTTL:
      typeof routing?.['session-affinity-ttl'] === 'string'
        ? routing['session-affinity-ttl']
        : typeof routing?.sessionAffinityTTL === 'string'
          ? routing.sessionAffinityTTL
          : typeof routing?.['sessionAffinityTTL'] === 'string'
            ? routing['sessionAffinityTTL']
            : '',

    payloadDefaultRules: parsePayloadRules(payload?.default),
    payloadDefaultRawRules: parseRawPayloadRules(payload?.['default-raw']),
    payloadOverrideRules: parsePayloadRules(payload?.override),
    payloadOverrideRawRules: parseRawPayloadRules(payload?.['override-raw']),
    payloadReplaceRules: readReplacementRules(payload?.replace),
    payloadFilterRules: parsePayloadFilterRules(payload?.filter),

    streaming: {
      keepaliveSeconds: String(streaming?.['keepalive-seconds'] ?? ''),
      bootstrapRetries: String(streaming?.['bootstrap-retries'] ?? ''),
      enableStreamFlush: Boolean(
        streaming?.['enable-stream-flush'] ?? streaming?.enableStreamFlush
      ),
      streamFlushIntervalMs:
        streaming?.['stream-flush-interval-ms'] === undefined &&
        streaming?.streamFlushIntervalMs === undefined &&
        streaming?.streamFlushIntervalMS === undefined
          ? DEFAULT_VISUAL_VALUES.streaming.streamFlushIntervalMs
          : String(
              streaming?.['stream-flush-interval-ms'] ??
                streaming?.streamFlushIntervalMs ??
                streaming?.streamFlushIntervalMS ??
                ''
            ),
      streamFlushMinBytes:
        streaming?.['stream-flush-min-bytes'] === undefined &&
        streaming?.streamFlushMinBytes === undefined
          ? DEFAULT_VISUAL_VALUES.streaming.streamFlushMinBytes
          : String(streaming?.['stream-flush-min-bytes'] ?? streaming?.streamFlushMinBytes ?? ''),
      trustUpstreamSSE: Boolean(
        streaming?.['trust-upstream-sse'] ??
        streaming?.trustUpstreamSSE ??
        streaming?.trustUpstreamSse
      ),
      nonstreamKeepaliveInterval: String(parsed['nonstream-keepalive-interval'] ?? ''),
    },
  };
  return { values: newValues, storage };
}
