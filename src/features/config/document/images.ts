import type {
  DisabledImageGenerationToolAction,
  DisabledImageGenerationToolErrorVisualConfig,
  NativeImageEndpointVisualConfig,
  NativeImagesVisualConfig,
} from '@/types/visualConfig';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import {
  asRecord,
  type YamlDocument,
  type YamlPath,
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
  parseStringList,
  normalizeStringListItems,
  setStringListInDoc,
  areStringArraysEqual,
} from '@/features/config/document/yaml';

export function parseChatGPTWebRemoteImageDownloadMode(
  raw: unknown
): 'direct' | 'credential-proxy' {
  return raw === 'credential-proxy' ? 'credential-proxy' : 'direct';
}

function parseNativeImageEndpoint(
  raw: unknown,
  defaults: NativeImageEndpointVisualConfig
): NativeImageEndpointVisualConfig {
  const record = asRecord(raw);
  if (!record) return { ...defaults, models: [...defaults.models], paramRules: [] };

  const statusCodeRaw =
    record['unsupported-model-status-code'] ?? record.unsupportedModelStatusCode;
  const messageRaw = record['unsupported-model-message'] ?? record.unsupportedModelMessage;

  return {
    enabled: Boolean(record.enabled),
    models:
      record.models === undefined
        ? [...defaults.models]
        : normalizeStringListItems(parseStringList(record.models)),
    paramRules: normalizeStringListItems(
      parseStringList(record['param-rules'] ?? record.paramRules)
    ),
    unsupportedModelStatusCode:
      statusCodeRaw === undefined
        ? defaults.unsupportedModelStatusCode
        : String(statusCodeRaw ?? ''),
    unsupportedModelMessage:
      typeof messageRaw === 'string' ? messageRaw : defaults.unsupportedModelMessage,
  };
}

export function parseNativeImagesConfig(raw: unknown): NativeImagesVisualConfig {
  const record = asRecord(raw);
  return {
    generations: parseNativeImageEndpoint(
      record?.generations,
      DEFAULT_VISUAL_VALUES.images.native.generations
    ),
    edits: parseNativeImageEndpoint(record?.edits, DEFAULT_VISUAL_VALUES.images.native.edits),
  };
}

export function writeNativeImageEndpointInDoc(
  doc: YamlDocument,
  path: YamlPath,
  values: NativeImageEndpointVisualConfig,
  defaults: NativeImageEndpointVisualConfig
): void {
  const endpointDefined = docHas(doc, path) || !areNativeImageEndpointsEqual(values, defaults);
  if (!endpointDefined) return;

  ensureMapInDoc(doc, path);
  setBooleanInDoc(doc, [...path, 'enabled'], values.enabled);
  setStringListInDoc(doc, [...path, 'models'], values.models, { preserveEmpty: true });
  setStringListInDoc(doc, [...path, 'param-rules'], values.paramRules, { preserveEmpty: true });
  setIntFromStringInDoc(
    doc,
    [...path, 'unsupported-model-status-code'],
    values.unsupportedModelStatusCode
  );
  setStringInDoc(doc, [...path, 'unsupported-model-message'], values.unsupportedModelMessage);
  deleteIfMapEmpty(doc, path);
}

export function parseDisabledImageGenerationToolAction(
  raw: unknown
): DisabledImageGenerationToolAction {
  if (typeof raw !== 'string') return DEFAULT_VISUAL_VALUES.disabledImageGenerationToolAction;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'error' || normalized === 'remove'
    ? normalized
    : DEFAULT_VISUAL_VALUES.disabledImageGenerationToolAction;
}

export function parseDisabledImageGenerationToolError(
  raw: unknown
): DisabledImageGenerationToolErrorVisualConfig {
  const record = asRecord(raw);
  const defaults = DEFAULT_VISUAL_VALUES.disabledImageGenerationToolError;
  return {
    statusCode:
      record?.['status-code'] === undefined && record?.statusCode === undefined
        ? defaults.statusCode
        : String(record?.['status-code'] ?? record?.statusCode ?? ''),
    message:
      typeof record?.message === 'string'
        ? record.message
        : String(record?.message ?? defaults.message),
    type: typeof record?.type === 'string' ? record.type : String(record?.type ?? defaults.type),
    code: typeof record?.code === 'string' ? record.code : String(record?.code ?? defaults.code),
  };
}

export function areDisabledImageGenerationToolErrorsEqual(
  left: DisabledImageGenerationToolErrorVisualConfig,
  right: DisabledImageGenerationToolErrorVisualConfig
): boolean {
  return (
    left.statusCode === right.statusCode &&
    left.message === right.message &&
    left.type === right.type &&
    left.code === right.code
  );
}

function areNativeImageEndpointsEqual(
  left: NativeImageEndpointVisualConfig,
  right: NativeImageEndpointVisualConfig
): boolean {
  return (
    left.enabled === right.enabled &&
    areStringArraysEqual(left.models, right.models) &&
    areStringArraysEqual(left.paramRules, right.paramRules) &&
    left.unsupportedModelStatusCode === right.unsupportedModelStatusCode &&
    left.unsupportedModelMessage === right.unsupportedModelMessage
  );
}

export function areNativeImagesEqual(
  left: NativeImagesVisualConfig,
  right: NativeImagesVisualConfig
) {
  return (
    areNativeImageEndpointsEqual(left.generations, right.generations) &&
    areNativeImageEndpointsEqual(left.edits, right.edits)
  );
}
