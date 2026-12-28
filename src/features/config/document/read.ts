import { projectMediaValues } from '@/domain/config/projectMedia';
import {
  defaultStorage,
  resolveStorage,
  type StorageDefaults,
  type StorageFields,
  type StorageSource,
} from '@/domain/config/observabilityDefaults';
import { readNetwork } from '@/domain/network/settings';
import { readReplacementRules } from '@/utils/payloadReplace';
import { readGrokConfig } from '@/utils/grokConfig';
import { normalizeMultimedia, readLiveMedia } from '@/utils/codexLiveMedia';
import { readMergedYamlField, readOAuthErrorRulesYaml } from '@/utils/requestScopedErrorsYaml';
import { normalizeOAuthRequestScopedErrors } from '@/utils/requestScopedErrors';
import { isAlias, isMap, isSeq, type Scalar, visit } from 'yaml';
import type { VisualConfigValues } from '@/types/visualConfig';
import { parsePayloadRules, parsePayloadFilterRules, parseRawPayloadRules } from './payload';
import { readAccess, readApiKeyNames } from './readAccess';
import { readChatGPTWeb, readImageUsage } from './readChatGPTWeb';
import { readErrorPolicy } from './readErrorPolicy';
import {
  readImageCapacity,
  readImageModelOptions,
  readImageProcessing,
  readImageReasoningMode,
  readImages,
} from './readImages';
import { readMaintenance } from './readMaintenance';
import { readObservability, readStorageSource } from './readObservability';
import {
  readCodexIdentity,
  readCodexRuntime,
  readProviderPolicies,
  readProviders,
} from './readProviders';
import {
  readAffinityFlags,
  readCooldownStatus,
  readRebindPolicy,
  readRouting,
} from './readRouting';
import { readStreaming } from './readStreaming';
import { parseEditableStream } from '@/configuration/yaml/stream';
import { asRecord, requireSettingsRoot } from './yaml';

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

function parseSettings(yamlContent: string) {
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
  return document;
}

export function readVisualDraft(yamlContent: string): VisualDraft {
  const document = parseSettings(yamlContent);
  // Capture precision-sensitive values before switching this local tree to ordinary numbers.
  const preciseParsed = asRecord(document.toJS()) ?? {};
  const codexLiveMediaRelay = readLiveMedia(document, preciseParsed);
  const routingCooldownStatusCode = readCooldownStatus(document);
  const multimedia = normalizeMultimedia(preciseParsed.multimedia, 'yaml');
  visit(document, {
    Scalar(_, node) {
      if (typeof node.value === 'bigint') node.value = ordinaryValue(node);
    },
  });
  const parsed = asRecord(document.toJS()) ?? {};

  // Check typed inputs in document-reader order so a malformed draft keeps
  // reporting the same first issue, even when several sections are invalid.
  const apiKeyNames = readApiKeyNames(document);
  const oauthRequestScopedErrors =
    normalizeOAuthRequestScopedErrors(readOAuthErrorRulesYaml(document)) ?? {};
  const providers = readProviderPolicies(document);
  const chatgptWeb = asRecord(parsed['chatgpt-web'] ?? parsed.chatgptWeb);
  const images = asRecord(parsed.images);
  const imagesChatGPTWeb = asRecord(images?.['chatgpt-web'] ?? images?.chatgptWeb);
  const reasoningMode = readImageReasoningMode(imagesChatGPTWeb);
  const routing = asRecord(readMergedYamlField(document, ['routing']));
  const payload = asRecord(readMergedYamlField(document, ['payload']));
  const affinity = readAffinityFlags(routing);
  const storage = readStorageSource(document, parsed, preciseParsed['request-log-retention']);

  const values: VisualDraft['values'] = {
    grok: readGrokConfig(readMergedYamlField(document, ['xai'])),
    ...readAccess(document, parsed, apiKeyNames),
    ...readObservability(document, parsed, preciseParsed['error-logs-max-files']),
    ...readProviders(document, parsed, providers),
    videoBindingTTL: String(parsed['video-result-auth-cache-ttl'] || '3h'),
    network: readNetwork(document, preciseParsed, providers.codex ?? undefined),
    codexUpstreamRequestCompression: providers.upstreamRequestCompression,
    codexLiveEnabled: providers.liveEnabled,
    multimediaCodexVideo: multimedia.codexVideo,
    ...projectMediaValues(multimedia),
    multimediaLiveSessions: multimedia.liveSessions,
    codexLiveMediaRelay,
    ...readCodexRuntime(providers),
    ...readCodexIdentity(parsed),
    ...readChatGPTWeb(chatgptWeb),
    ...readImageModelOptions(imagesChatGPTWeb, reasoningMode),
    ...readImageUsage(chatgptWeb),
    ...readImageProcessing(imagesChatGPTWeb),
    ...readImageCapacity(imagesChatGPTWeb),
    requestRetry: String(parsed['request-retry'] ?? ''),
    maxRetryCredentials: String(parsed['max-retry-credentials'] ?? ''),
    maxRetryInterval: String(parsed['max-retry-interval'] ?? ''),
    routingCooldownStatusCode,
    ...readRebindPolicy(routing),
    ...readErrorPolicy(document, parsed, preciseParsed, oauthRequestScopedErrors),
    ...readMaintenance(parsed),
    images: readImages(images),
    ...readRouting(parsed, routing, affinity),
    payloadDefaultRules: parsePayloadRules(payload?.default),
    payloadDefaultRawRules: parseRawPayloadRules(payload?.['default-raw']),
    payloadOverrideRules: parsePayloadRules(payload?.override),
    payloadOverrideRawRules: parseRawPayloadRules(payload?.['override-raw']),
    payloadReplaceRules: readReplacementRules(payload?.replace),
    payloadFilterRules: parsePayloadFilterRules(payload?.filter),
    streaming: readStreaming(parsed),
  };
  return { values, storage };
}
