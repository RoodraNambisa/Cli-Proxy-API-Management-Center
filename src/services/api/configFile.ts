import { isMap, isScalar, type Document } from 'yaml';
import {
  logPolicyNode,
  readLogInteger,
  validateLogPolicyYaml,
} from '@/features/config/document/logPolicyYaml';
import { COOLDOWN_STATUS_PATH, validCooldownStatusCode } from '@/types/config';
import { readCooldownMap } from '@/utils/routingYaml';
import { validVideoKbps } from '@/utils/codexLiveMedia';
import { supportsRequestCapture } from '@/features/config/document/requestCapture';
import { supportsLogManagementV2 } from './configLogging';
import {
  readUsageMemoryYaml,
  supportsUsageMemoryRetention,
  usageMemoryFields,
  validUsageMemoryValue,
} from '@/features/config/usageMemory';
import { supportsCredentialUsageCost } from '@/features/traffic/visibility';
import { hasTierSettings, tierCapability } from '@/utils/serviceTierPolicy';
import { strongConfigETag, type ConfigWriteVersion } from './configVersion';
import { CODEX_IMAGE_FIELD, hasCodexImageCapability, normalizeCodexImageMode } from '@/utils/codexImageGeneration';
import { IMAGE_REFILL_KEYS, readImageRefillRetries, readImageReturnPartial, supportsImageRefill } from '@/features/chatgptWeb/imageRefill';
import { IMAGE_AGGREGATION_KEY, readImageAggregationConcurrency, supportsImageAggregation } from '@/features/chatgptWeb/imageAggregation';
import { readImageUsageMode, readImageUsageModelProfiles, supportsImageUsageProfiles } from '@/features/chatgptWeb/imageUsageProfiles';
import { GIF_RATIO_EXCEPTION_KEY, GIF_RATIO_TOLERANCE_KEY, readGIFRatioException, readGIFRatioTolerance, supportsGIFAspectRatio } from '@/features/chatgptWeb/gifAspectRatio';
import { IMAGE_FORMATS_KEY, fetchImageFormatsCapability, readModelOutputFormats, effectiveImageAliases } from '@/features/chatgptWeb/imageOutputFormats';
import { autoCookieConflict } from '@/utils/codexAutoCookie';
import { readCodexState } from '@/utils/codexStateOverride';
import { STATE_STRATEGY_KEYS } from '@/utils/codexStateStrategy';
/**
 * Configuration file API (/config.yaml).
 */

import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { readTLSTrustAnchors, supportsTLSTrustAnchors, TLS_TRUST_ANCHORS_KEY } from '@/features/chatgptWeb/tlsTrustAnchors';
import { requireRoutingCredentialSupport } from './routingCredentials';
import {
  parseConfigHead,
  parseConfigStream,
  requirePersistedConfig,
  splitConfigStream,
} from '@/features/config/document/stream';
import i18n from '@/i18n';
import { AUTH_IMAGE_PRIORITY_CAPABILITY } from '@/utils/authModelExclusions';

export type ConfigYamlEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';

function decodeYaml(data: unknown): { text: string; encoding: ConfigYamlEncoding } {
  // Some transports return already-decoded strings. For the browser request
  // retain BOMs and reject invalid bytes instead of silently replacing them.
  if (typeof data === 'string') return { text: data, encoding: 'utf-8' };
  if (!(data instanceof ArrayBuffer)) throw new Error(i18n.t('yaml_documents.encoding'));
  const bytes = new Uint8Array(data);
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text, encoding };
  } catch {
    throw new Error(i18n.t('yaml_documents.encoding'));
  }
}

function encodeYaml(content: string, encoding: ConfigYamlEncoding) {
  if (encoding === 'utf-8') return content;
  const text = content.startsWith('\uFEFF') ? content : '\uFEFF' + content;
  const buffer = new ArrayBuffer(text.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < text.length; i++)
    view.setUint16(i * 2, text.charCodeAt(i), encoding === 'utf-16le');
  return buffer;
}

function readSaveYaml({ doc, first, multiple }: ReturnType<typeof parseConfigStream>) {
  requirePersistedConfig(doc);
  const root = doc.toJS();
  if (!first.includes('<<')) return { doc, root, merged: root, multiple };
  // Only the capability checks that already support merge keys should see inherited fields.
  doc.setSchema('1.2', { merge: true });
  return { doc, root, merged: doc.toJS(), multiple };
}

// JSON aliases have no effect in server YAML. Point edits at the supported key
// while allowing unrelated changes to files that already contain these names.
const mediaYamlNames: Record<string, string> = {
  'multimedia.codexVideo': 'multimedia.codex-video',
  'multimedia.liveSessions': 'multimedia.live-sessions',
  'codex.live-media-relay.maxVideoKbps': 'codex.live-media-relay.max-video-kbps',
  'codex.liveMediaRelay.maxVideoKbps': 'codex.live-media-relay.max-video-kbps',
  'codex.liveMediaRelay.max-video-kbps': 'codex.live-media-relay.max-video-kbps',
};

// Leave unchanged settings on older servers alone, including inherited values.
function validateMediaSettings(doc: Document, previous?: Document) {
  let changed = false;
  readCooldownMap(doc);
  for (const path of [
    ...Object.keys(mediaYamlNames),
    'multimedia.codex-video',
    'multimedia.live-sessions',
    'codex.live-media-relay.max-video-kbps',
    COOLDOWN_STATUS_PATH,
  ]) {
    const next = logPolicyNode(doc, path);
    // Editing a legacy relay migrates the parent key. An untouched JSON-only
    // child is still inactive after that rename.
    const previousPath =
      path === 'codex.live-media-relay.maxVideoKbps' &&
      previous &&
      logPolicyNode(previous, 'codex.live-media-relay') === undefined
        ? 'codex.liveMediaRelay.maxVideoKbps'
        : path;
    const before = previous && logPolicyNode(previous, previousPath);
    if (next === before) continue;
    // An aliased parent may have been detached to edit a sibling. Compare the
    // field on the effective map so that does not look like a new override.
    const explicit = (source: Document, field: string) => {
      const parts = field.split('.');
      const key = parts.pop()!;
      const parent = logPolicyNode(source, parts.join('.'));
      return isMap(parent) && parent.has(key);
    };
    if (
      isScalar(next) &&
      isScalar(before) &&
      next.tag === before.tag &&
      next.type === before.type &&
      next.source === before.source &&
      previous &&
      explicit(doc, path) === explicit(previous, previousPath)
    )
      continue;
    if (mediaYamlNames[path]) {
      if (next !== undefined) throw new Error(path + ' → ' + mediaYamlNames[path]);
      continue;
    }
    changed = true;
    // Clearing a field is still a write, even if the new document omits its parent.
    if (next === undefined) continue;
    if (path === COOLDOWN_STATUS_PATH && isScalar(next) && next.value === null) continue;
    if (path.startsWith('multimedia.')) {
      if (!isScalar(next) || typeof next.value !== 'boolean')
        throw new Error(path + ' · true / false');
      continue;
    }
    const value = readLogInteger(doc, path);
    const video = path === 'codex.live-media-relay.max-video-kbps';
    if (value == null || !(video ? validVideoKbps(value) : validCooldownStatusCode(value))) {
      const key = video ? 'codex_media_video_kbps' : 'http_status_range';
      throw new Error(path + ' · ' + i18n.t('config_management.visual.validation.' + key));
    }
  }
  return changed;
}

function readPreviousYaml(content: string) {
  try {
    // The server copy may itself need repair. Only the submitted draft must
    // pass full validation, and only the old head can affect feature checks.
    return readSaveYaml(parseConfigHead(content));
  } catch {
    return {
      doc: undefined,
      root: undefined,
      merged: undefined,
      multiple: splitConfigStream(content).multiple,
    };
  }
}

function requireCurrentConnection(connection: ApiClientConnectionSnapshot, message: string) {
  const active = apiClient.captureConnection();
  if (
    active.apiBase !== connection.apiBase ||
    active.managementKey !== connection.managementKey ||
    (connection.generation !== undefined && connection.generation !== active.generation) ||
    (connection.serverId && connection.serverId !== active.serverId)
  )
    throw new Error(i18n.t(message));
}

export async function requireYamlDocumentSupport(
  connection: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  let config: Record<string, unknown> | undefined;
  try {
    config = await apiClient.getAtConnection<Record<string, unknown>>(connection, '/config', {
      signal,
    });
  } catch (error) {
    if (![404, 405, 501].includes((error as { status?: number })?.status ?? 0)) throw error;
  }
  signal?.throwIfAborted();
  if (config?.['yaml-multi-document-supported'] !== true)
    throw new Error(i18n.t('yaml_documents.upgrade'));
  requireCurrentConnection(connection, 'chatgpt_web.tls_trust_anchors.connection_changed');
  return config;
}

export type ConfigYamlSaveResult = { restartRequired: boolean; restartFields: string[] };

const startupFields = new Set([
  'host',
  'port',
  'tls',
  'auth-dir',
  'commercial-mode',
  'remote-management.access-path',
]);

function yamlWriteResult(data: unknown): ConfigYamlSaveResult {
  // Older endpoints can return no body. A successful HTTP status from an
  // intermediary serving HTML is not an acknowledgement of the YAML write.
  const result = data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined;
  if (
    (typeof data === 'string' && data.trimStart().startsWith('<')) ||
    result?.ok === false ||
    result?.error ||
    (result?.status !== undefined && result.status !== 'ok') ||
    (result?.applied === false && result.restart_required !== true)
  ) {
    throw Object.assign(
      new Error(
        i18n.t('yaml_documents.invalid_reply', {
          defaultValue: 'The server did not confirm the save. Your edits have been kept.',
        })
      ),
      { code: 'config_save_unconfirmed' }
    );
  }
  return {
    restartRequired: result?.restart_required === true,
    restartFields: Array.isArray(result?.restart_fields)
      ? result.restart_fields.filter(
          (field): field is string => typeof field === 'string' && startupFields.has(field)
        )
      : [],
  };
}

export const configFileApi = {
  async fetchConfigYaml(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal,
    onVersion?: (etag: string | undefined, encoding?: ConfigYamlEncoding) => void
  ): Promise<string> {
    const request = {
      responseType: 'arraybuffer' as const,
      headers: { Accept: 'application/yaml, text/yaml, text/plain' },
      signal,
    };
    const response = connection
      ? await apiClient.requestRawAtConnection(connection, { ...request, method: 'GET', url: '/config.yaml' })
      : await apiClient.getRaw('/config.yaml', request);
    const { text, encoding } = decodeYaml(response.data);
    onVersion?.(strongConfigETag(response.headers), encoding);
    return text;
  },

  async saveConfigYaml(
    content: string,
    options: {
      previousContent?: string;
      encoding?: ConfigYamlEncoding;
      // Exact server text for a final check on connections without a strong ETag.
      expectedContent?: string;
      version?: ConfigWriteVersion;
      connection?: ApiClientConnectionSnapshot;
      signal?: AbortSignal;
      // Distinguish a lost PUT response from a failed preflight on the same connection.
      onWriteStart?: () => void;
    } = {}
  ): Promise<ConfigYamlSaveResult | void> {
    const {
      previousContent,
      encoding = 'utf-8',
      expectedContent,
      connection: suppliedConnection,
      signal,
      version,
    } = options;
    const snapshot = version?.connection ?? suppliedConnection ?? apiClient.captureConnection();
    const current = readSaveYaml(parseConfigStream(content));
    const previous =
      previousContent === undefined
        ? undefined
        : previousContent === content
          ? current
          : readPreviousYaml(previousContent);
    const needsDocuments =
      current.multiple ||
      previous?.multiple ||
      (expectedContent !== undefined &&
        expectedContent !== previousContent &&
        splitConfigStream(expectedContent).multiple);
    const { root, merged } = current;
    const codexChannels = merged?.['codex-api-key'];
    let needsCredentialImages = false;
    if (Array.isArray(codexChannels)) {
      for (const key of codexChannels) {
        if (key?.[CODEX_IMAGE_FIELD] == null) continue;
        try {
          normalizeCodexImageMode(key[CODEX_IMAGE_FIELD]);
        } catch {
          throw new Error(i18n.t('codex_image_policy.invalid'));
        }
        needsCredentialImages = true;
      }
    }
    const imageScopeRules = merged?.['auth-model-exclusions'];
    const idMode = merged?.['usage-correlation-id-mode'];
    const needsWindows = merged?.['oauth-settings'] !== undefined;
    const mappingChanged = (value: unknown, before: unknown) =>
      previous === undefined ? value !== undefined : JSON.stringify(value) !== JSON.stringify(before);
    const { needsCapture, needsLogPolicy } = validateLogPolicyYaml(current.doc, previous?.doc);
    const needsMediaSettings = validateMediaSettings(current.doc, previous?.doc);
    // Compare just this preference, including inherited values and explicit false overrides.
    const costKey = 'credential-usage-cost';
    const needsCredentialCost =
      mappingChanged(
        merged?.['management-ui']?.[costKey],
        previous?.merged?.['management-ui']?.[costKey]
      ) ||
      mappingChanged(root?.['management-ui']?.[costKey], previous?.root?.['management-ui']?.[costKey]);
    let needsUsageMemory = false;
    for (const { key, max, error } of usageMemoryFields) {
      const value = readUsageMemoryYaml(current.doc, key);
      if (
        Object.is(value, previous?.doc && readUsageMemoryYaml(previous.doc, key)) &&
        Object.is(merged?.[key], previous?.merged?.[key]) &&
        Object.is(root?.[key], previous?.root?.[key])
      ) {
        continue;
      }
      if (value !== undefined && !validUsageMemoryValue(value, max)) {
        throw new Error(`${key} · ${i18n.t('config_management.visual.validation.' + error)}`);
      }
      needsUsageMemory = true;
    }
    const needsSettings =
      needsMediaSettings ||
      needsCapture ||
      needsLogPolicy ||
      idMode !== undefined ||
      needsWindows ||
      needsDocuments ||
      needsUsageMemory ||
      needsCredentialCost;
    let config: Record<string, unknown> | undefined;
    if (needsSettings) {
      config = needsDocuments
        ? await requireYamlDocumentSupport(snapshot, signal)
        : await apiClient.getAtConnection<Record<string, unknown>>(snapshot, '/config', { signal });
      if (
        (needsCapture && !supportsRequestCapture(config)) ||
        (needsLogPolicy && !supportsLogManagementV2(config))
      ) {
        throw new Error(i18n.t('logs.upgrade_required_title'));
      }
      if (needsMediaSettings && config['media-settings-supported'] !== true) {
        throw new Error(i18n.t('config_management.visual.sections.codex_live.upgrade'));
      }
      if (needsUsageMemory && !supportsUsageMemoryRetention(config)) {
        throw new Error(i18n.t('config_management.visual.sections.system.usage_memory_upgrade'));
      }
      if (needsCredentialCost && !supportsCredentialUsageCost(config)) {
        throw new Error(i18n.t('traffic.credential_cost_upgrade'));
      }
      if (needsWindows && config['oauth-settings-supported'] !== true) {
        throw new Error(i18n.t('oauth_model_alias.windows_upgrade'));
      }
      if (idMode !== undefined && typeof config['usage-correlation-id-mode'] !== 'string') {
        throw new Error(i18n.t('config_management.visual.sections.system.usage_id_upgrade'));
      }
    }
    const needsImagePriority = Array.isArray(imageScopeRules) && imageScopeRules.some(
      rule => rule && Array.isArray(rule['disable-image-generation-priorities']) &&
        rule['disable-image-generation-priorities'].length > 0
    );
    if (needsImagePriority) {
      let supported = false;
      try {
        const capabilities = await apiClient.getAtConnection<Record<string, unknown>>(
          snapshot, '/auth-model-exclusions', { signal }
        );
        supported = capabilities[AUTH_IMAGE_PRIORITY_CAPABILITY] === true;
      } catch (error) {
        if (![404, 405, 501].includes((error as { status?: number }).status ?? 0)) throw error;
      }
      if (!supported) throw new Error(i18n.t('auth_image_priority.upgrade'));
    }
    const routing = merged?.routing;
    const needsRebind = routing?.['session-affinity-rebind-on'] !== undefined || routing?.['session-affinity-rebind-on-models'] !== undefined;
    const needsCooling = ['model-level-cooling', 'save-cooldown-status', 'transient-error-cooldown-seconds'].some(key => merged?.[key] !== undefined);
    const needsSpillover = routing?.['session-affinity-capacity-spillover'] !== undefined ||
      Array.isArray(routing?.['priority-overrides']) && routing['priority-overrides'].some((rule: Record<string,unknown>)=>rule?.['session-affinity-capacity-spillover'] !== undefined);
    const needsTier = hasTierSettings(routing) ||
      [codexChannels, merged?.['openai-compatibility']].some(entries => Array.isArray(entries) && entries.some(hasTierSettings));
    const needsPolicy =
      needsTier || needsRebind || needsCooling || needsSpillover || needsCredentialImages;
    if (needsPolicy) {
      let capabilities: Record<string, unknown> = {};
      try {
        capabilities =
          config ??
          (await apiClient.getAtConnection<Record<string, unknown>>(snapshot, '/config', { signal }));
      } catch (error) {
        if (!needsCredentialImages || ![404, 405, 501].includes((error as { status?: number }).status ?? 0))
          throw error;
      }
      if (needsTier && capabilities[tierCapability] !== true) throw new Error(i18n.t('tier_policy.upgrade'));
      if (needsCredentialImages && !hasCodexImageCapability(capabilities))
        throw new Error(i18n.t('codex_image_policy.upgrade'));
      if ((needsRebind && capabilities['session-affinity-rebind-supported'] !== true) ||
          (needsCooling && capabilities['cooldown-policy-supported'] !== true))
        throw new Error(i18n.t('route_policy.upgrade'));
      if (needsSpillover && capabilities['session-affinity-capacity-spillover-supported'] !== true)
        throw new Error(i18n.t('fill_order.unsupported'));
    }
    // Keep the first applicable connection warning and check the snapshot once before writing.
    let connectionError =
      needsDocuments || needsUsageMemory || needsCredentialCost || needsCapture ||
      needsLogPolicy || needsMediaSettings
        ? 'chatgpt_web.tls_trust_anchors.connection_changed'
        : undefined;
    async function requireWebCapability<T>(
      probe: (connection: ApiClientConnectionSnapshot, signal?: AbortSignal) => Promise<T>,
      unsupported: string,
      changed = 'chatgpt_web.image_formats.connection_changed'
    ) {
      try {
        const result = await probe(snapshot, signal);
        if (result) {
          connectionError ??= changed;
          return result;
        }
      } catch (error) {
        if (![404, 405, 501].includes((error as { status?: number })?.status ?? 0)) throw error;
      }
      throw new Error(i18n.t(unsupported));
    }

    const imageUsage = merged?.['chatgpt-web']?.['image-usage'];
    const previousImageUsage = previous?.merged?.['chatgpt-web']?.['image-usage'];
    const imageSettings = merged?.images?.['chatgpt-web'];
    const previousSettings = previous?.merged?.images?.['chatgpt-web'];
    const models = imageSettings?.['image-models'] ?? [];
    const legacyModel = merged?.images?.['image-model'] ?? '';
    readImageUsageMode(imageUsage?.['estimation-profile']);
    readImageUsageModelProfiles(
      imageUsage?.['model-profiles'],
      effectiveImageAliases(models, legacyModel)
    );
    const needsUsageProfiles = ['estimation-profile', 'model-profiles'].some((key) =>
      mappingChanged(imageUsage?.[key], previousImageUsage?.[key])
    );
    if (needsUsageProfiles) {
      await requireWebCapability(supportsImageUsageProfiles, 'chatgpt_web.usage_profiles.unsupported');
    }

    const imageChanged = (key: string) => imageSettings?.[key] !== previousSettings?.[key];
    readImageRefillRetries(imageSettings?.['n-aggregation-max-retries']);
    readImageReturnPartial(imageSettings?.['n-aggregation-return-partial']);
    if (IMAGE_REFILL_KEYS.some(imageChanged)) {
      await requireWebCapability(supportsImageRefill, 'chatgpt_web.image_refill.unsupported');
    }
    readImageAggregationConcurrency(imageSettings?.[IMAGE_AGGREGATION_KEY]);
    if (imageChanged(IMAGE_AGGREGATION_KEY)) {
      await requireWebCapability(supportsImageAggregation, 'chatgpt_web.n_aggregation.unsupported');
    }
    readGIFRatioException(imageSettings?.[GIF_RATIO_EXCEPTION_KEY]);
    readGIFRatioTolerance(imageSettings?.[GIF_RATIO_TOLERANCE_KEY]);
    if ([GIF_RATIO_EXCEPTION_KEY, GIF_RATIO_TOLERANCE_KEY].some(imageChanged)) {
      await requireWebCapability(
        supportsGIFAspectRatio,
        'chatgpt_web.gif_aspect_ratio.unsupported',
        'chatgpt_web.gif_aspect_ratio.connection_changed'
      );
    }
    const formats = imageSettings?.[IMAGE_FORMATS_KEY];
    if (mappingChanged(formats, previousSettings?.[IMAGE_FORMATS_KEY])) {
      const capability = await requireWebCapability(
        fetchImageFormatsCapability,
        'chatgpt_web.image_formats.unsupported'
      );
      try {
        readModelOutputFormats(
          formats,
          effectiveImageAliases(models, legacyModel, capability.default_aliases)
        );
      } catch {
        throw new Error(i18n.t('config_management.visual.validation.image_output_formats'));
      }
    }
    const tlsValue = root?.['chatgpt-web']?.[TLS_TRUST_ANCHORS_KEY];
    readTLSTrustAnchors(tlsValue);
    if (tlsValue !== previous?.root?.['chatgpt-web']?.[TLS_TRUST_ANCHORS_KEY]) {
      await requireWebCapability(
        supportsTLSTrustAnchors,
        'chatgpt_web.tls_trust_anchors.unsupported',
        'chatgpt_web.tls_trust_anchors.connection_changed'
      );
    }
    const needsManualRegion = Boolean(
      root?.['proxy-region'] ||
      root?.['proxy-pools']?.some?.(
        (p: { region?: unknown; entries?: { region?: unknown }[] }) =>
          p.region || p.entries?.some((e) => e.region)
      ) ||
      root?.['codex-api-key']?.some?.((k: Record<string, unknown>) => k['proxy-region'])
    );
    const needsRegion = Boolean(
      needsManualRegion || root?.['proxy-ip'] || root?.codex?.['time-context']?.enabled === true
    );
    if (needsRegion) {
      const caps = await apiClient.getAtConnection<{ capabilities?: Record<string, boolean> }>(
        snapshot, '/proxy-ip', { signal }
      );
      if (
        !caps.capabilities?.proxy_ip ||
        !caps.capabilities?.codex_time_context ||
        (needsManualRegion && !caps.capabilities?.proxy_region) ||
        (root?.['proxy-ip'] && !caps.capabilities?.region_lifecycle)
      )
        throw new Error(i18n.t('proxy_ip.upgrade'));
    }
    const imageDeclarations =
      Array.isArray(root?.['xai-api-key']) &&
      root['xai-api-key'].some(
        (key: { models?: Array<Record<string, unknown>> }) =>
          Array.isArray(key?.models) &&
          key.models.some((model) => model?.['image-capabilities'] !== undefined)
      );
    const officialBuild = root?.xai?.['header-defaults']?.['official-build'] === true;
    const compression = root?.xai?.['request-compression'] === 'auto';
    const needsGrok = imageDeclarations || officialBuild || compression;
    const needsGuard =
      root?.codex?.['response-guard'] !== undefined ||
      root?.['api-key-groups']?.some?.(
        (g: Record<string, unknown>) => g?.['credential-target-response-guard'] === true
      );
    const connection =
      needsSettings || needsImagePriority || needsPolicy || connectionError ||
      needsRegion || needsGrok || needsGuard
        ? snapshot
        : suppliedConnection;
    if (needsGrok) {
      let supported = false;
      try {
        const options = await apiClient.getAtConnection<{
          capabilities?: {
            image_capability_declarations?: boolean;
            official_build_headers?: boolean;
            request_compression_diagnostics?: boolean;
          };
        }>(snapshot, '/auth-files/xai/options');
        supported =
          (!imageDeclarations || options.capabilities?.image_capability_declarations === true) &&
          (!officialBuild || options.capabilities?.official_build_headers === true) &&
          (!compression || options.capabilities?.request_compression_diagnostics === true);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status !== 404 && status !== 405) throw error;
      }
      if (!supported) throw new Error(i18n.t('grok_diagnostics.upgrade'));
    }
    await requireRoutingCredentialSupport(root?.routing?.['priority-overrides'], connection);
    if (needsGuard) {
      let supported = false;
      try {
        const options = await apiClient.getAtConnection<{
          features?: { response_guard?: boolean };
        }>(snapshot, '/auth-files/codex/response-guard/options');
        supported = options.features?.response_guard === true;
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status !== 404 && status !== 405) throw error;
      }
      if (!supported) throw new Error(i18n.t('response_guard.upgrade'));
    }
    const state = root?.codex?.['state-override'];
    const autoCookie = root?.codex?.['auto-cookie'] === true;
    const quotaCredits =
      root?.codex?.['quota-auto-disable']?.rules?.some?.(
        (rule: { credits?: { enabled?: boolean } }) => rule?.credits?.enabled === true
      ) === true;
    const conflict = autoCookie && autoCookieConflict(readCodexState(state));
    if (conflict) throw new Error(i18n.t('codex_auto_cookie.conflict', { rule: conflict }));
    const rules: Array<Record<string, unknown>> = Array.isArray(state?.rules) ? state.rules : [];
    const modelOverrides = rules.some(
      (rule) => Array.isArray(rule?.['model-overrides']) && rule['model-overrides'].length
    );
    const retryRounds = [
      state,
      ...rules.flatMap((rule) => [
        rule?.settings,
        ...(Array.isArray(rule?.['model-overrides'])
          ? rule['model-overrides'].map((item: { settings?: unknown }) => item?.settings)
          : []),
      ]),
    ].some((settings) => Number(settings?.['max-retry-rounds']) > 0);
    const strategySettings = [
      state,
      ...(Array.isArray(state?.['model-overrides']) ? state['model-overrides'] : []),
      ...rules.flatMap((rule) => [
        rule.settings,
        ...(Array.isArray(rule['model-overrides'])
          ? rule['model-overrides'].map((item: { settings?: unknown }) => item.settings)
          : []),
      ]),
    ];
    const cookieModelRules = strategySettings.some(
      (s) =>
        s &&
        (Boolean(s['cookie-acquisition-model']) ||
          (s['cookie-pool-mode'] !== undefined && s['cookie-pool-mode'] !== 'credential') ||
          Boolean(s['cookie-pool-group']))
    );
    const cookieBackups = strategySettings.some((s) => Number(s?.['cookie-backup-count']) > 0);
    const cookieFeatures = strategySettings.some(
      (s) =>
        s &&
        STATE_STRATEGY_KEYS.some(
          (key) =>
            s[key] !== undefined &&
            (key !== 'strategy' || s[key] !== 'state') &&
            (key !== 'missing-returned-state' || s[key] !== 'ignore') &&
            (key !== 'cookie-verify-after-acquire' || s[key] !== false) &&
            (key !== 'cookie-pool-mode' || s[key] !== 'credential') &&
            ((key !== 'cookie-acquisition-model' && key !== 'cookie-pool-group') ||
              s[key] !== '') &&
            (!key.startsWith('cookie-') || s[key] !== 0)
        )
    );
    if (quotaCredits || autoCookie || modelOverrides || retryRounds || cookieFeatures) {
      type StateOptions = {
        features?: {
          auto_cookie?: boolean;
          quota_auto_disable_credits?: boolean;
          rule_model_overrides?: boolean;
          state_retry_rounds?: boolean;
          cookie_model_rules?: boolean;
          cookie_backup_pool?: boolean;
          cookie_only?: boolean;
          state_seconds?: boolean;
        };
      };
      const options = await (
        connection
          ? apiClient.getAtConnection<StateOptions>(connection, '/auth-files/codex/state/options')
          : apiClient.get<StateOptions>('/auth-files/codex/state/options')
      ).catch((error: unknown) => {
        const status = (error as { status?: number })?.status;
        if (quotaCredits && (status === 404 || status === 405))
          throw new Error(i18n.t('codex_quota_auto_disable.credits_upgrade'));
        if (autoCookie && (status === 404 || status === 405))
          throw new Error(i18n.t('codex_auto_cookie.upgrade'));
        throw error;
      });
      if (quotaCredits && options.features?.quota_auto_disable_credits !== true)
        throw new Error(i18n.t('codex_quota_auto_disable.credits_upgrade'));
      if (
        cookieFeatures &&
        (options.features?.cookie_only !== true || options.features?.state_seconds !== true)
      )
        throw new Error(i18n.t('codex_state.cookie_upgrade'));
      if (autoCookie && options.features?.auto_cookie !== true)
        throw new Error(i18n.t('codex_auto_cookie.upgrade'));
      if (cookieModelRules && options.features?.cookie_model_rules !== true)
        throw new Error(i18n.t('codex_state.cookie_model_rules_upgrade'));
      if (cookieBackups && options.features?.cookie_backup_pool !== true)
        throw new Error(i18n.t('codex_state.cookie_backup_upgrade'));
      if (modelOverrides && options.features?.rule_model_overrides !== true)
        throw new Error(i18n.t('codex_state.model_special_upgrade'));
      if (retryRounds && options.features?.state_retry_rounds !== true)
        throw new Error(i18n.t('codex_state.retry_round_upgrade'));
    }

    const ensureWritable = () => {
      if (connectionError) requireCurrentConnection(snapshot, connectionError);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    };
    ensureWritable();
    // Older servers cannot enforce If-Match. Keep this check adjacent to the PUT.
    if (!version && suppliedConnection && expectedContent !== undefined) {
      let etag: string | undefined;
      let latestEncoding: ConfigYamlEncoding = 'utf-8';
      const latest = await configFileApi.fetchConfigYaml(
        suppliedConnection,
        signal,
        (tag, codec) => {
          etag = tag;
          latestEncoding = codec ?? 'utf-8';
        }
      );
      ensureWritable();
      if (etag !== undefined || latest !== expectedContent || latestEncoding !== encoding) {
        throw Object.assign(new Error('Config changed'), { status: 412 });
      }
    }
    const request = {
      signal,
      headers: {
        'Content-Type': 'application/yaml',
        Accept: 'application/json, text/plain, */*',
      },
    };
    const body = encodeYaml(content, encoding);
    options.onWriteStart?.();
    const response = version
      ? await version.write('PUT', '/config.yaml', body, request)
      : connection
        ? await apiClient.putAtConnection(connection, '/config.yaml', body, request)
        : await apiClient.put('/config.yaml', body, request);
    return yamlWriteResult(response);
  },
};
