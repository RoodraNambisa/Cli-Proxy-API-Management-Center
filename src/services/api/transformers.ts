import type {
  Config,
  RemoteManagementConfig,
  AuthMaintenanceConfig,
  StreamingConfig,
} from '@/types/config';
import { normalizeClientApiKeyGroups } from '@/utils/apiKeyGroups';
import { applyProviderSettings } from './transformCodex';
import { applyErrorPolicy } from './transformErrorPolicy';
import { normalizeImages } from './transformImages';
import { normalizeCodexCustomModels, normalizeOauthExcluded } from './transformModels';
import { applyObservability, normalizePprof } from './transformObservability';
import { applyProviderKeys } from './transformProviderKeys';
import { applyRouting } from './transformRouting';
import * as scalars from './transformScalars';

const {
  isRecord,
  normalizeBoolean,
  normalizeIntegerArray,
  normalizeNumber,
  normalizeString,
  preferredField,
} = scalars;

export {
  normalizeCodexCustomModels,
  normalizeExcludedModels,
  normalizeModelAliases,
  normalizeOauthExcluded,
  readOauthProviderMap,
} from './transformModels';
export {
  normalizeApiKeyEntry,
  normalizeCodexAlphaSearch,
  normalizeCodexKeyConfig,
  normalizeGeminiKeyConfig,
  normalizeHeaders,
  normalizeOpenAIProvider,
  normalizeProviderKeyConfig,
} from './transformProviderKeys';

function applyRuntime(raw: Record<string, unknown>, config: Config) {
  if (raw['runtime-role'] === 'sentinel-solver' || raw['runtime-role'] === 'proxy')
    config.runtimeRole = raw['runtime-role'];
  if (isRecord(raw['sentinel-solver']))
    config.sentinelSolver = raw['sentinel-solver'] as unknown as Config['sentinelSolver'];

  config.debug = normalizeBoolean(raw.debug);
  config.proxyUrl = normalizeString(raw['proxy-url'] ?? raw.proxyUrl);
  config.requestRetry = normalizeNumber(raw['request-retry'] ?? raw.requestRetry);
  config.maxRetryCredentials = normalizeNumber(
    raw['max-retry-credentials'] ?? raw.maxRetryCredentials
  );
  config.maxRetryInterval = normalizeNumber(raw['max-retry-interval'] ?? raw.maxRetryInterval);
  const quota = raw['quota-exceeded'] ?? raw.quotaExceeded;
  if (isRecord(quota)) {
    config.quotaExceeded = {
      antigravityCredits: normalizeBoolean(
        quota['antigravity-credits'] ?? quota.antigravityCredits
      ),
    };
  }
}

function applyDisabledImageTool(raw: Record<string, unknown>, config: Config) {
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
}

function normalizeRemoteManagement(
  remoteManagement: Record<string, unknown>
): RemoteManagementConfig {
  const authFilesPagination =
    remoteManagement['auth-files-pagination'] ?? remoteManagement.authFilesPagination;
  const liveLogs = remoteManagement['live-logs'] ?? remoteManagement.liveLogs;
  const diagnostics = remoteManagement.diagnostics;
  const management: RemoteManagementConfig = {
    allowRemote: normalizeBoolean(remoteManagement['allow-remote'] ?? remoteManagement.allowRemote),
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
  };
  if (isRecord(authFilesPagination))
    management.authFilesPagination = { enabled: normalizeBoolean(authFilesPagination.enabled) };
  if (isRecord(liveLogs)) management.liveLogs = { enabled: normalizeBoolean(liveLogs.enabled) };
  if (isRecord(diagnostics))
    management.diagnostics = {
      detailLevel: normalizeString(diagnostics['detail-level'] ?? diagnostics.detailLevel),
    };
  return management;
}

function normalizeMaintenance(authMaintenance: Record<string, unknown>): AuthMaintenanceConfig {
  return {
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

function normalizeStreaming(streaming: Record<string, unknown>): StreamingConfig {
  return {
    keepaliveSeconds: normalizeNumber(streaming['keepalive-seconds'] ?? streaming.keepaliveSeconds),
    bootstrapRetries: normalizeNumber(streaming['bootstrap-retries'] ?? streaming.bootstrapRetries),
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

function applyAccess(raw: Record<string, unknown>, config: Config) {
  const apiKeysRaw = raw['api-keys'] ?? raw.apiKeys;
  if (Array.isArray(apiKeysRaw)) {
    config.apiKeys = apiKeysRaw.map((key) => String(key)).filter((key) => key.trim() !== '');
  }
  if ('api-key-groups' in raw || 'apiKeyGroups' in raw) {
    config.apiKeyGroups = normalizeClientApiKeyGroups(raw['api-key-groups'] ?? raw.apiKeyGroups);
  }
  applyProviderKeys(raw, config);
  const oauthExcluded = normalizeOauthExcluded(
    preferredField(raw, 'oauth-excluded-models', 'oauthExcludedModels')
  );
  if (oauthExcluded) config.oauthExcludedModels = oauthExcluded;
  const codexCustomModels = normalizeCodexCustomModels(
    raw['codex-custom-models'] ?? raw.codexCustomModels
  );
  if (codexCustomModels) {
    config.codexCustomModels = codexCustomModels;
  }
}

/** Normalize the /config response, keeping the original map available for extensions. */
export const normalizeConfigResponse = (raw: unknown): Config => {
  if (!isRecord(raw)) return { raw: {} };
  const config: Config = { raw };
  applyRuntime(raw, config);
  applyObservability(raw, config);
  config.wsAuth = normalizeBoolean(raw['ws-auth'] ?? raw.wsAuth);
  config.forceModelPrefix = normalizeBoolean(raw['force-model-prefix'] ?? raw.forceModelPrefix);
  applyErrorPolicy(raw, config);
  applyDisabledImageTool(raw, config);

  const remote = raw['remote-management'] ?? raw.remoteManagement;
  if (isRecord(remote)) config.remoteManagement = normalizeRemoteManagement(remote);
  applyProviderSettings(raw, config);
  if (isRecord(raw.pprof)) config.pprof = normalizePprof(raw.pprof);
  const maintenance = raw['auth-maintenance'] ?? raw.authMaintenance;
  if (isRecord(maintenance)) config.authMaintenance = normalizeMaintenance(maintenance);
  if (isRecord(raw.streaming)) config.streaming = normalizeStreaming(raw.streaming);
  if (isRecord(raw.images)) config.images = normalizeImages(raw.images);
  applyRouting(raw, config);
  applyAccess(raw, config);
  return config;
};
