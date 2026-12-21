import { useCallback, useState } from 'react';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import type { AuthFileItem, CodexFingerprintMode } from '@/types';
import type { RequestScopedErrorRule } from '@/types/requestScopedErrors';
import {
  codexImageModeFromFile,
  normalizeCodexImageMode,
  type CodexImageMode,
} from '@/utils/codexImageGeneration';
import { normalizeCredentialWeight } from '@/utils/credentialWeight';
import {
  emptyGrokModelRouting,
  readGrokModelRouting,
  type GrokModelRoutingDraft,
} from '@/utils/grokModelRouting';
import {
  grokAccountUpstream,
  GROK_UPSTREAM_URLS,
  type GrokAccountUpstream,
} from '@/utils/grokUpstream';
import { parseProxyBindingText } from '@/utils/proxyBinding';
import { normalizeRequestScopedErrors } from '@/utils/requestScopedErrors';
import { readTierFields, type TierFields } from '@/utils/serviceTierPolicy';
import { readCredentialAliases, type CredentialAlias } from '@/domain/credentials/aliases';
import {
  normalizeCodexFingerprintMode,
  normalizeExcludedModels,
  parseDisableCoolingValue,
  parsePriorityValue,
  readCodexAuthFileWebsockets,
  resolveCodexAuthModeSummary,
} from '../constants';

export type AuthFileHeaders = Record<string, string>;
export type AuthFileHeadersErrorKey =
  | 'auth_files.headers_invalid_json'
  | 'auth_files.headers_invalid_object'
  | 'auth_files.headers_invalid_value';

export type ChatGptWebLoginMethod = 'auto' | 'passkey' | 'password_totp' | 'api798';

export type PrefixProxyEditorField =
  | 'timeContextText'
  | 'webRegionText'
  | 'proxyRegionText'
  | 'rawText'
  | 'proxyBindingText'
  | 'grokRouting'
  | 'grokUpstream'
  | 'baseUrl'
  | 'prefix'
  | 'proxyUrl'
  | 'priority'
  | 'weight'
  | 'requestScopedErrors'
  | 'modelAliases'
  | 'excludedModelsText'
  | 'disableCooling'
  | 'vertexStreamingArguments'
  | 'websockets'
  | 'codexFingerprintMode'
  | 'serviceTiers'
  | 'disableImageGeneration'
  | 'note'
  | 'headersText'
  | 'loginMethod'
  | 'api798Url';

export type PrefixProxyEditorFieldValue =
  | string
  | boolean
  | RequestScopedErrorRule[]
  | { serviceTiers: TierFields }
  | { modelAliases: CredentialAlias[] }
  | GrokModelRoutingDraft;

export type PrefixProxyEditorState = {
  timeContextText?: string;
  webRegionText?: string;
  proxyRegionText?: string;
  fileName: string;
  credentialRevision?: string;
  fileInfoText: string;
  fileDisabled?: boolean;
  isVertexFile?: boolean;
  vertexStreamingArguments?: boolean;
  isCodexFile: boolean;
  isChatGptWebFile: boolean;
  isXaiFile: boolean;
  grokUpstream: GrokAccountUpstream;
  grokRouting?: GrokModelRoutingDraft;
  grokRoutingTouched?: boolean;
  baseUrl: string;
  baseUrlTouched: boolean;
  readOnly: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  originalText: string;
  rawText: string;
  jsonError?: string | null;
  sourceEdited?: boolean;
  connection?: ApiClientConnectionSnapshot;
  touchedFields?: PrefixProxyEditorField[];
  proxyBindingText?: string;
  proxyBindingError?: string | null;
  json: Record<string, unknown> | null;
  prefix: string;
  proxyUrl: string;
  priority: string;
  weight: string;
  weightTouched: boolean;
  requestScopedErrors: RequestScopedErrorRule[];
  requestScopedErrorsTouched: boolean;
  modelAliases?: CredentialAlias[];
  excludedModelsText: string;
  disableCooling: string;
  websockets: boolean;
  codexFingerprintMode: CodexFingerprintMode;
  disableImageGeneration?: CodexImageMode | null;
  serviceTiers?: TierFields;
  tierSupported?: boolean;
  imagePolicySupported?: boolean;
  codexFingerprintModeTouched: boolean;
  note: string;
  noteTouched: boolean;
  headersText: string;
  headersTouched: boolean;
  headersError: string | null;
  loginMethod: ChatGptWebLoginMethod;
  api798Url: string;
};

export const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isChatGptWebLoginMethod = (value: unknown): value is ChatGptWebLoginMethod =>
  value === 'auto' || value === 'passkey' || value === 'password_totp' || value === 'api798';

const validateHeadersValue = (value: unknown): AuthFileHeadersErrorKey | null => {
  if (!isRecordObject(value)) {
    return 'auth_files.headers_invalid_object';
  }
  return Object.values(value).every((item) => typeof item === 'string')
    ? null
    : 'auth_files.headers_invalid_value';
};

export const parseHeadersText = (
  text: string
): { value: AuthFileHeaders | null; errorKey: AuthFileHeadersErrorKey | null } => {
  const trimmed = text.trim();
  if (!trimmed) {
    return { value: null, errorKey: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { value: null, errorKey: 'auth_files.headers_invalid_json' };
  }

  const errorKey = validateHeadersValue(parsed);
  if (errorKey) {
    return { value: null, errorKey };
  }

  return { value: parsed as AuthFileHeaders, errorKey: null };
};

const readEditorFields = (json: Record<string, unknown>, t: (key: string) => string) => {
  const requestScopedErrors =
    normalizeRequestScopedErrors(
      Object.prototype.hasOwnProperty.call(json, 'request_scoped_errors')
        ? json.request_scoped_errors
        : json['request-scoped-errors']
    ) ?? [];
  const prefix = typeof json.prefix === 'string' ? json.prefix : '';
  const proxyUrl = typeof json.proxy_url === 'string' ? json.proxy_url : '';
  const priority = parsePriorityValue(json.priority);
  const excludedModels = normalizeExcludedModels(json.excluded_models);
  const disableCoolingValue = parseDisableCoolingValue(json.disable_cooling);
  let disableImageGeneration: CodexImageMode | null = null;
  try {
    disableImageGeneration = codexImageModeFromFile(json);
  } catch {
    // Preserve unknown values in the source editor until the field is changed.
  }
  const websocketsValue = readCodexAuthFileWebsockets(json);
  const codexFingerprintMode = normalizeCodexFingerprintMode(json.codex_fingerprint_mode);
  const note = typeof json.note === 'string' ? json.note : '';
  const loginMethod = isChatGptWebLoginMethod(json.login_method) ? json.login_method : 'auto';
  const api798Url = typeof json.api798_url === 'string' ? json.api798_url : '';
  const headers = json.headers;
  let headersText = '';
  let headersError: string | null = null;
  if (headers !== undefined) {
    headersText = JSON.stringify(headers, null, 2);
    const { errorKey } = parseHeadersText(headersText);
    headersError = errorKey ? t(errorKey) : null;
  }

  const proxyBindingText =
    json.proxy_binding == null ? '' : JSON.stringify(json.proxy_binding, null, 2);
  return {
    prefix,
    proxyUrl,
    grokUpstream: grokAccountUpstream(json.base_url),
    grokRouting: readGrokModelRouting(json.xai_model_catalog_sources, json.xai_model_routes),
    grokRoutingTouched: false,
    baseUrl: typeof json.base_url === 'string' ? json.base_url : '',
    baseUrlTouched: false,
    priority: priority !== undefined ? String(priority) : '',
    weight: json.weight === undefined ? '' : String(normalizeCredentialWeight(json.weight) ?? ''),
    weightTouched: false,
    requestScopedErrors,
    requestScopedErrorsTouched: false,
    modelAliases: readCredentialAliases(json),
    excludedModelsText: excludedModels.join('\n'),
    disableCooling: disableCoolingValue === undefined ? '' : disableCoolingValue ? 'true' : 'false',
    vertexStreamingArguments: json.stream_function_call_arguments === true,
    websockets: websocketsValue,
    serviceTiers: readTierFields(json),
    disableImageGeneration,
    timeContextText: JSON.stringify(json.codex_time_context ?? { mode: 'inherit' }),
    webRegionText: JSON.stringify(json.chatgpt_web_browser_region ?? {}),
    proxyRegionText: JSON.stringify(json.proxy_region ?? {}),
    codexFingerprintMode,
    codexFingerprintModeTouched: false,
    note,
    noteTouched: false,
    headersText,
    headersTouched: false,
    headersError,
    loginMethod,
    api798Url,
    proxyBindingText,
    proxyBindingError: parseProxyBindingText(proxyBindingText).invalid
      ? t('auth_files.proxy_binding_invalid')
      : null,
    touchedFields: [] as PrefixProxyEditorField[],
  };
};

export function createEditorDraft(
  file: AuthFileItem,
  connection: ApiClientConnectionSnapshot,
  tierSupported: boolean,
  supportsImagePolicy: boolean
): PrefixProxyEditorState {
  const name = file.name;
  const normalizedType = String(file.type ?? '')
    .trim()
    .toLowerCase();
  const normalizedProvider = String(file.provider ?? '')
    .trim()
    .toLowerCase();
  const isCodexFile =
    (normalizedType === 'codex' || normalizedProvider === 'codex') &&
    resolveCodexAuthModeSummary(file) !== null;
  const isChatGptWebFile = normalizedType === 'chatgpt-web' || normalizedProvider === 'chatgpt-web';
  const isXaiFile = [normalizedType, normalizedProvider].some((value) =>
    ['xai', 'x-ai', 'grok'].includes(value)
  );
  const readOnly = normalizedType === 'gemini-cli' || normalizedProvider === 'gemini-cli';

  return {
    connection,
    sourceEdited: false,
    jsonError: null,
    touchedFields: [],
    proxyBindingText: '',
    proxyBindingError: null,
    fileName: name,
    credentialRevision: file.credential_revision,
    fileInfoText: JSON.stringify({ ...file, credential_revision: undefined }, null, 2),
    fileDisabled: file.disabled === true,
    isVertexFile: [normalizedType, normalizedProvider].includes('vertex'),
    tierSupported,
    imagePolicySupported:
      supportsImagePolicy || file.capabilities?.disable_image_generation === true,
    isCodexFile,
    isChatGptWebFile,
    isXaiFile,
    grokUpstream: 'inherit',
    grokRouting: emptyGrokModelRouting(),
    grokRoutingTouched: false,
    baseUrl: '',
    baseUrlTouched: false,
    readOnly,
    loading: true,
    saving: false,
    error: null,
    originalText: '',
    rawText: '',
    json: null,
    prefix: '',
    proxyUrl: '',
    priority: '',
    weight: '',
    weightTouched: false,
    requestScopedErrors: [],
    requestScopedErrorsTouched: false,
    excludedModelsText: '',
    disableCooling: '',
    websockets: false,
    codexFingerprintMode: 'device',
    codexFingerprintModeTouched: false,
    note: '',
    noteTouched: false,
    headersText: '',
    headersTouched: false,
    headersError: null,
    loginMethod: 'auto',
    api798Url: '',
  };
}

export function loadEditorDraft(
  draft: PrefixProxyEditorState,
  text: string,
  t: (key: string) => string
): PrefixProxyEditorState {
  const trimmed = text.trim();
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    json = null;
  }
  if (!isRecordObject(json)) {
    return {
      ...draft,
      loading: false,
      error: t('auth_files.prefix_proxy_invalid_json'),
      rawText: trimmed,
      originalText: trimmed,
    };
  }
  const originalText = JSON.stringify(json);
  return {
    ...draft,
    loading: false,
    originalText,
    rawText: originalText,
    json,
    ...readEditorFields(json, t),
    error: null,
  };
}

function changeField(
  prev: PrefixProxyEditorState,
  field: Exclude<PrefixProxyEditorField, 'rawText'>,
  value: PrefixProxyEditorFieldValue,
  t: (key: string) => string
): PrefixProxyEditorState {
  if (field === 'proxyBindingText') {
    const proxyBindingText = String(value);
    return {
      ...prev,
      proxyBindingText,
      proxyBindingError: parseProxyBindingText(proxyBindingText).invalid
        ? t('auth_files.proxy_binding_invalid')
        : null,
    };
  }
  if (field === 'grokRouting')
    return typeof value === 'object' && 'catalogSources' in value
      ? { ...prev, grokRouting: value, grokRoutingTouched: true }
      : prev;
  if (field === 'grokUpstream') {
    const mode = String(value) as GrokAccountUpstream;
    if (!['inherit', 'custom', ...Object.keys(GROK_UPSTREAM_URLS)].includes(mode)) return prev;
    return {
      ...prev,
      grokUpstream: mode,
      baseUrlTouched: true,
      baseUrl:
        mode === 'inherit' ? '' : mode === 'custom' ? prev.baseUrl : GROK_UPSTREAM_URLS[mode],
    };
  }
  if (field === 'baseUrl') return { ...prev, baseUrl: String(value), baseUrlTouched: true };
  if (field === 'requestScopedErrors')
    return Array.isArray(value)
      ? { ...prev, requestScopedErrors: value, requestScopedErrorsTouched: true }
      : prev;
  if (field === 'weight') return { ...prev, weight: String(value), weightTouched: true };
  if (field === 'modelAliases') {
    return typeof value === 'object' && 'modelAliases' in value
      ? { ...prev, modelAliases: value.modelAliases }
      : prev;
  }
  if (field === 'note') return { ...prev, note: String(value), noteTouched: true };
  if (field === 'headersText') {
    const headersText = String(value);
    const { errorKey } = parseHeadersText(headersText);
    return {
      ...prev,
      headersText,
      headersTouched: true,
      headersError: errorKey ? t(errorKey) : null,
    };
  }
  if (
    field === 'prefix' ||
    field === 'proxyUrl' ||
    field === 'priority' ||
    field === 'excludedModelsText' ||
    field === 'disableCooling' ||
    field === 'api798Url' ||
    field === 'timeContextText' ||
    field === 'webRegionText' ||
    field === 'proxyRegionText'
  )
    return { ...prev, [field]: String(value) };
  if (field === 'loginMethod') {
    return isChatGptWebLoginMethod(value) ? { ...prev, loginMethod: value } : prev;
  }
  if (field === 'serviceTiers')
    return prev.tierSupported && typeof value === 'object' && 'serviceTiers' in value
      ? { ...prev, serviceTiers: value.serviceTiers }
      : prev;
  if (field === 'disableImageGeneration') {
    if (!prev.imagePolicySupported) return prev;
    return {
      ...prev,
      disableImageGeneration: value === 'inherit' ? null : normalizeCodexImageMode(value),
    };
  }
  if (field === 'codexFingerprintMode') {
    return {
      ...prev,
      codexFingerprintMode: normalizeCodexFingerprintMode(value),
      codexFingerprintModeTouched: true,
    };
  }
  if (field === 'vertexStreamingArguments')
    return { ...prev, vertexStreamingArguments: Boolean(value) };
  if (field === 'websockets') return { ...prev, websockets: Boolean(value) };
  return prev;
}

function editSource(
  prev: PrefixProxyEditorState,
  rawText: string,
  t: (key: string) => string
): PrefixProxyEditorState {
  try {
    const json = JSON.parse(rawText) as unknown;
    if (!isRecordObject(json)) throw new Error('object required');
    return {
      ...prev,
      ...readEditorFields(json, t),
      json,
      rawText,
      sourceEdited: true,
      jsonError: null,
      error: null,
    };
  } catch {
    return {
      ...prev,
      rawText,
      sourceEdited: true,
      jsonError: t('auth_files.prefix_proxy_invalid_json'),
    };
  }
}

export function useAuthFileEditorDraft(disableControls: boolean, t: (key: string) => string) {
  const [editor, setEditor] = useState<PrefixProxyEditorState | null>(null);
  const handlePrefixProxyChange = useCallback(
    (field: PrefixProxyEditorField, value: PrefixProxyEditorFieldValue) => {
      setEditor((prev) => {
        if (!prev || prev.saving || prev.readOnly || disableControls) return prev;
        // A source edit replaces the form values and resets the set of touched fields.
        if (field === 'rawText') return editSource(prev, String(value), t);
        if (prev.jsonError) return prev;
        const next = changeField(prev, field, value, t);
        if (next === prev || prev.touchedFields?.includes(field)) return next;
        return { ...next, touchedFields: [...(prev.touchedFields ?? []), field] };
      });
    },
    [disableControls, t]
  );

  return { editor, setEditor, handlePrefixProxyChange };
}
