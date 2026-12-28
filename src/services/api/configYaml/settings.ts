import { projectMediaSupport } from '@/domain/config/projectMedia';
import { projectMediaFields, type ProjectMediaKey } from '@/types/projectMedia';
import { assertNotAborted } from '../requestSignal';
import { isCurrentManagementConnection } from '../connection';
import { isMap, isScalar, type Document } from 'yaml';
import {
  logPolicyNode,
  readLogInteger,
  validateLogPolicyYaml,
} from '@/configuration/yaml/logPolicy';
import { COOLDOWN_STATUS_PATH, validCooldownStatusCode } from '@/types/config';
import { readCooldownMap } from '@/utils/routingYaml';
import { isWebRTCMode, validVideoKbps } from '@/utils/codexLiveMedia';
import { supportsRequestCapture } from '@/domain/config/requestCapture';
import { supportsLogManagementV2 } from '../configLogging';
import {
  readUsageMemoryYaml,
  supportsUsageMemoryRetention,
  usageMemoryFields,
  validUsageMemoryValue,
} from '@/domain/config/usageMemory';
import { supportsCredentialUsageCost } from '@/domain/traffic/visibility';
import { hasTierSettings, tierCapability } from '@/utils/serviceTierPolicy';

import {
  CODEX_IMAGE_FIELD,
  hasCodexImageCapability,
  normalizeCodexImageMode,
} from '@/utils/codexImageGeneration';

import { apiClient, type ApiClientConnectionSnapshot } from '../client';

import i18n from '@/i18n';
import { AUTH_IMAGE_PRIORITY_CAPABILITY } from '@/utils/authModelExclusions';

import type { YamlComparison } from './document';
// JSON aliases have no effect in server YAML. Point edits at the supported key
// while allowing unrelated changes to files that already contain these names.
const mediaYamlNames: Record<string, string> = {
  ...Object.fromEntries(
    projectMediaFields
      .filter(([, key, alias]) => key !== alias)
      .map(([, key, alias]) => ['multimedia.' + alias, 'multimedia.' + key])
  ),
  'multimedia.codexVideo': 'multimedia.codex-video',
  'multimedia.liveSessions': 'multimedia.live-sessions',
  'codex.live-media-relay.maxVideoKbps': 'codex.live-media-relay.max-video-kbps',
  'codex.liveMediaRelay.maxVideoKbps': 'codex.live-media-relay.max-video-kbps',
  'codex.liveMediaRelay.mode': 'codex.live-media-relay.mode',
  'codex.liveMediaRelay.max-video-kbps': 'codex.live-media-relay.max-video-kbps',
};

// Leave unchanged settings on older servers alone, including inherited values.
function validateMediaSettings(doc: Document, previous?: Document) {
  let changed = false;
  let needsWebRTCModes = false;
  const projectFields: ProjectMediaKey[] = [];
  readCooldownMap(doc);
  for (const path of [
    ...Object.keys(mediaYamlNames),
    'multimedia.codex-video',
    'multimedia.live-sessions',
    ...projectMediaFields.map(([, key]) => 'multimedia.' + key),
    'codex.live-media-relay.max-video-kbps',
    'codex.live-media-relay.mode',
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
    if (path === 'codex.live-media-relay.mode') {
      needsWebRTCModes = true;
      if (
        next !== undefined &&
        (!isScalar(next) || (next.value !== null && next.value !== '' && !isWebRTCMode(next.value)))
      )
        throw new Error(path + ' · direct / auto / relay');
      continue;
    }
    changed = true;
    const project = projectMediaFields.find(([, key]) => 'multimedia.' + key === path);
    if (project) projectFields.push(project[1]);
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
  return { needsMediaSettings: changed, needsWebRTCModes, projectFields };
}

export function requireCurrentConnection(connection: ApiClientConnectionSnapshot, message: string) {
  if (!isCurrentManagementConnection(connection)) throw new Error(i18n.t(message));
}

export async function requireYamlDocumentSupport(
  connection: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  assertNotAborted(signal);
  let config: Record<string, unknown> | undefined;
  try {
    config = await apiClient.getAtConnection<Record<string, unknown>>(connection, '/config', {
      signal,
    });
  } catch (error) {
    if (![404, 405, 501].includes((error as { status?: number })?.status ?? 0)) throw error;
  }
  assertNotAborted(signal);
  if (config?.['yaml-multi-document-supported'] !== true)
    throw new Error(i18n.t('yaml_documents.upgrade'));
  requireCurrentConnection(connection, 'chatgpt_web.tls_trust_anchors.connection_changed');
  return config;
}

function checkSettings({ current, previous, needsDocuments, mappingChanged }: YamlComparison) {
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

  const { needsCapture, needsLogPolicy } = validateLogPolicyYaml(current.doc, previous?.doc);
  const { needsMediaSettings, needsWebRTCModes, projectFields } = validateMediaSettings(
    current.doc,
    previous?.doc
  );
  // Compare just this preference, including inherited values and explicit false overrides.
  const costKey = 'credential-usage-cost';
  const needsCredentialCost =
    mappingChanged(
      merged?.['management-ui']?.[costKey],
      previous?.merged?.['management-ui']?.[costKey]
    ) ||
    mappingChanged(
      root?.['management-ui']?.[costKey],
      previous?.root?.['management-ui']?.[costKey]
    );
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
    needsWebRTCModes ||
    needsMediaSettings ||
    needsCapture ||
    needsLogPolicy ||
    idMode !== undefined ||
    needsWindows ||
    needsDocuments ||
    needsUsageMemory ||
    needsCredentialCost;

  return {
    needsSettings,
    needsDocuments,
    needsWebRTCModes,
    needsMediaSettings,
    projectFields,
    needsCapture,
    needsLogPolicy,
    needsUsageMemory,
    needsCredentialCost,
    needsWindows,
    needsCredentialImages,
    idMode,
    imageScopeRules,
    codexChannels,
  };
}
type Requirements = ReturnType<typeof checkSettings>;

async function readCapabilities(
  needs: Requirements,
  snapshot: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  const {
    needsSettings,
    needsDocuments,
    needsWebRTCModes,
    needsMediaSettings,
    projectFields,
    needsCapture,
    needsLogPolicy,
    needsUsageMemory,
    needsCredentialCost,
    needsWindows,
    idMode,
  } = needs;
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
    const project = projectFields.length ? projectMediaSupport(config) : undefined;
    if (
      projectFields.some((key) => !project?.supported.has(key)) ||
      (needsMediaSettings && config['media-settings-supported'] !== true) ||
      (needsWebRTCModes && config['webrtc-modes-supported'] !== true)
    ) {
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

  return config;
}
async function checkImagePriority(
  imageScopeRules: unknown,
  snapshot: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  const needsImagePriority =
    Array.isArray(imageScopeRules) &&
    imageScopeRules.some(
      (rule) =>
        rule &&
        Array.isArray(rule['disable-image-generation-priorities']) &&
        rule['disable-image-generation-priorities'].length > 0
    );
  if (needsImagePriority) {
    let supported = false;
    try {
      const capabilities = await apiClient.getAtConnection<Record<string, unknown>>(
        snapshot,
        '/auth-model-exclusions',
        { signal }
      );
      supported = capabilities[AUTH_IMAGE_PRIORITY_CAPABILITY] === true;
    } catch (error) {
      if (![404, 405, 501].includes((error as { status?: number }).status ?? 0)) throw error;
    }
    if (!supported) throw new Error(i18n.t('auth_image_priority.upgrade'));
  }

  return needsImagePriority;
}
async function checkRouting(
  merged: YamlComparison['current']['merged'],
  needs: Requirements,
  config: Record<string, unknown> | undefined,
  snapshot: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  const { needsCredentialImages, codexChannels } = needs;
  const routing = merged?.routing;
  const needsRebind =
    routing?.['session-affinity-rebind-on'] !== undefined ||
    routing?.['session-affinity-rebind-on-models'] !== undefined;
  const needsCooling = [
    'model-level-cooling',
    'save-cooldown-status',
    'transient-error-cooldown-seconds',
  ].some((key) => merged?.[key] !== undefined);
  const needsSpillover =
    routing?.['session-affinity-capacity-spillover'] !== undefined ||
    (Array.isArray(routing?.['priority-overrides']) &&
      routing['priority-overrides'].some(
        (rule: Record<string, unknown>) =>
          rule?.['session-affinity-capacity-spillover'] !== undefined
      ));
  const needsTier =
    hasTierSettings(routing) ||
    [codexChannels, merged?.['openai-compatibility']].some(
      (entries) => Array.isArray(entries) && entries.some(hasTierSettings)
    );
  const needsPolicy =
    needsTier || needsRebind || needsCooling || needsSpillover || needsCredentialImages;
  if (needsPolicy) {
    let capabilities: Record<string, unknown> = {};
    try {
      capabilities =
        config ??
        (await apiClient.getAtConnection<Record<string, unknown>>(snapshot, '/config', { signal }));
    } catch (error) {
      if (
        !needsCredentialImages ||
        ![404, 405, 501].includes((error as { status?: number }).status ?? 0)
      )
        throw error;
    }
    if (needsTier && capabilities[tierCapability] !== true)
      throw new Error(i18n.t('tier_policy.upgrade'));
    if (needsCredentialImages && !hasCodexImageCapability(capabilities))
      throw new Error(i18n.t('codex_image_policy.upgrade'));
    if (
      (needsRebind && capabilities['session-affinity-rebind-supported'] !== true) ||
      (needsCooling && capabilities['cooldown-policy-supported'] !== true)
    )
      throw new Error(i18n.t('route_policy.upgrade'));
    if (needsSpillover && capabilities['session-affinity-capacity-spillover-supported'] !== true)
      throw new Error(i18n.t('fill_order.unsupported'));
  }

  return needsPolicy;
}

// General and routing checks share one capabilities response. Keep this order
// for servers where a missing endpoint maps to a feature-specific error.
export async function checkServerSettings(
  draft: YamlComparison,
  snapshot: ApiClientConnectionSnapshot,
  signal?: AbortSignal
) {
  const needs = checkSettings(draft);
  const config = await readCapabilities(needs, snapshot, signal);
  const needsImagePriority = await checkImagePriority(needs.imageScopeRules, snapshot, signal);
  const needsPolicy = await checkRouting(draft.current.merged, needs, config, snapshot, signal);
  const {
    needsSettings,
    needsDocuments,
    needsUsageMemory,
    needsCredentialCost,
    needsCapture,
    needsLogPolicy,
    needsWebRTCModes,
    needsMediaSettings,
  } = needs;
  // Keep the first applicable connection warning and check the snapshot once before writing.
  const connectionError =
    needsDocuments ||
    needsUsageMemory ||
    needsCredentialCost ||
    needsCapture ||
    needsLogPolicy ||
    needsWebRTCModes ||
    needsMediaSettings
      ? 'chatgpt_web.tls_trust_anchors.connection_changed'
      : undefined;

  return { pinConnection: needsSettings || needsImagePriority || needsPolicy, connectionError };
}
