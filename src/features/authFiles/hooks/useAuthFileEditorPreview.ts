import { useMemo } from 'react';
import { CODEX_IMAGE_FIELD } from '@/utils/codexImageGeneration';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import {
  grokModelRoutingError,
  readGrokModelRouting,
  serializeGrokCatalogSources,
  serializeGrokModelRoutes,
} from '@/utils/grokModelRouting';
import { GROK_UPSTREAM_URLS, normalizeGrokBaseUrl } from '@/utils/grokUpstream';
import { parseProxyBindingText } from '@/utils/proxyBinding';
import {
  serializeRequestScopedErrors,
  validateRequestScopedErrorRule,
} from '@/utils/requestScopedErrors';
import { aliasesInvalid, serializeAliases } from '@/domain/credentials/aliases';
import {
  applyCodexAuthFileWebsockets,
  parseDisableCoolingValue,
  parseExcludedModelsText,
  parsePriorityValue,
} from '../constants';
import { parseHeadersText, type PrefixProxyEditorState } from './useAuthFileEditorDraft';

export const jsonValuesEqual = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

const buildPrefixProxyUpdatedText = (editor: PrefixProxyEditorState): string => {
  if (!editor.json) return editor.rawText;
  const next: Record<string, unknown> = { ...editor.json };
  if ((editor.isXaiFile || editor.isCodexFile) && editor.baseUrlTouched) {
    const baseUrl = normalizeGrokBaseUrl(editor.baseUrl) ?? editor.baseUrl.trim();
    next.base_url = baseUrl;
    if (editor.isXaiFile) next.using_api = Boolean(baseUrl && baseUrl !== GROK_UPSTREAM_URLS.cli);
  }
  if (editor.isXaiFile && editor.grokRoutingTouched && editor.grokRouting) {
    const previous = readGrokModelRouting(
      editor.json.xai_model_catalog_sources,
      editor.json.xai_model_routes
    );
    if (!jsonValuesEqual(previous.catalogSources, editor.grokRouting.catalogSources))
      next.xai_model_catalog_sources = serializeGrokCatalogSources(editor.grokRouting);
    if (!jsonValuesEqual(previous.modelRoutes, editor.grokRouting.modelRoutes))
      next.xai_model_routes = serializeGrokModelRoutes(editor.grokRouting);
  }
  if (editor.touchedFields?.includes('prefix')) {
    next.prefix = editor.prefix;
  }
  if (editor.touchedFields?.includes('proxyUrl')) {
    next.proxy_url = editor.proxyUrl;
  }

  if (editor.weightTouched) {
    if (editor.weight.trim()) next.weight = Number(editor.weight);
    else delete next.weight;
  }
  if (editor.requestScopedErrorsTouched) {
    next.request_scoped_errors = serializeRequestScopedErrors(editor.requestScopedErrors) ?? [];
    delete next['request-scoped-errors'];
  }
  if (editor.touchedFields?.includes('proxyBindingText')) {
    const { value, invalid } = parseProxyBindingText(editor.proxyBindingText ?? '');
    if (!invalid) {
      if (value) next.proxy_binding = value;
      else delete next.proxy_binding;
    }
  }
  if (editor.touchedFields?.includes('priority')) {
    const parsedPriority = parsePriorityValue(editor.priority);
    if (parsedPriority !== undefined) {
      next.priority = parsedPriority;
    } else if ('priority' in next) {
      delete next.priority;
    }
  }
  if (editor.touchedFields?.includes('modelAliases')) {
    const aliases = serializeAliases(editor.modelAliases ?? []);
    delete next['model-aliases'];
    if (aliases.length) next.model_aliases = aliases;
    else delete next.model_aliases;
  }
  if (editor.touchedFields?.includes('excludedModelsText')) {
    const excludedModels = parseExcludedModelsText(editor.excludedModelsText);
    if (excludedModels.length > 0) {
      next.excluded_models = excludedModels;
    } else if ('excluded_models' in next) {
      delete next.excluded_models;
    }
  }
  if (editor.touchedFields?.includes('disableCooling')) {
    const parsedDisableCooling = parseDisableCoolingValue(editor.disableCooling);
    if (parsedDisableCooling !== undefined) {
      next.disable_cooling = parsedDisableCooling;
    } else if (!editor.disableCooling.trim() && 'disable_cooling' in next) {
      delete next.disable_cooling;
    }
  }
  if (editor.noteTouched) {
    const noteValue = editor.note.trim();
    if (noteValue) {
      next.note = editor.note;
    } else if ('note' in next) {
      delete next.note;
    }
  }

  if (editor.headersTouched) {
    const { value: parsedHeaders } = parseHeadersText(editor.headersText);
    if (parsedHeaders) {
      next.headers = parsedHeaders;
    } else {
      delete next.headers;
    }
  }

  if (editor.isChatGptWebFile) {
    if (editor.touchedFields?.includes('loginMethod')) {
      next.login_method = editor.loginMethod;
    }
    if (editor.touchedFields?.includes('api798Url')) {
      if (editor.api798Url) {
        next.api798_url = editor.api798Url;
      } else if ('api798_url' in next) {
        delete next.api798_url;
      }
    }
  }
  for (const [field, key, enabled] of [
    ['proxyRegionText', 'proxy_region', true],
    ['timeContextText', 'codex_time_context', editor.isCodexFile],
    ['webRegionText', 'chatgpt_web_browser_region', editor.isChatGptWebFile],
  ] as const) {
    if (enabled && editor.touchedFields?.includes(field)) {
      const policy = JSON.parse(editor[field] || '{}') as Record<string, unknown>;
      if (Object.keys(policy).length === 0 || policy.mode === 'inherit') delete next[key];
      else next[key] = policy;
    }
  }
  if (editor.isVertexFile && editor.touchedFields?.includes('vertexStreamingArguments')) {
    next.stream_function_call_arguments = editor.vertexStreamingArguments === true;
  }
  if (editor.isCodexFile && editor.touchedFields?.includes('serviceTiers')) {
    for (const key of ['service-tier-policy', 'service-tier-models'] as const) {
      const value = editor.serviceTiers?.[key];
      if (value == null) delete next[key];
      else next[key] = value;
    }
  }
  if (editor.isCodexFile && editor.touchedFields?.includes('disableImageGeneration')) {
    delete next.disable_image_generation;
    if (editor.disableImageGeneration == null) delete next[CODEX_IMAGE_FIELD];
    else next[CODEX_IMAGE_FIELD] = editor.disableImageGeneration;
  }
  if (editor.isCodexFile && editor.codexFingerprintModeTouched) {
    next.codex_fingerprint_mode = editor.codexFingerprintMode;
  }

  return JSON.stringify(
    editor.isCodexFile && editor.touchedFields?.includes('websockets')
      ? applyCodexAuthFileWebsockets(next, editor.websockets)
      : next
  );
};

function validationIssue(editor: PrefixProxyEditorState): string | null {
  if (editor.grokRoutingTouched && editor.grokRouting) {
    const issue = grokModelRoutingError(editor.grokRouting);
    if (issue) return `grok_routing.invalid_${issue}`;
  }
  if (
    (editor.isXaiFile || editor.isCodexFile) &&
    editor.baseUrlTouched &&
    (normalizeGrokBaseUrl(editor.baseUrl) === null ||
      (editor.isXaiFile && editor.grokUpstream === 'custom' && !editor.baseUrl.trim()))
  ) {
    return editor.isCodexFile ? 'codex_upstream.invalid_url' : 'grok_upstream.invalid_url';
  }
  for (const rule of editor.requestScopedErrors) {
    const issue = validateRequestScopedErrorRule(rule);
    if (issue) return `request_scoped_errors.invalid_${issue}`;
  }
  if (
    editor.weightTouched &&
    !isValidCredentialWeight(editor.weight.trim() === '' ? undefined : Number(editor.weight))
  )
    return 'ai_providers.weight_invalid';
  if (editor.touchedFields?.includes('modelAliases') && aliasesInvalid(editor.modelAliases ?? [])) {
    return 'oauth_model_alias.credential_invalid';
  }
  return null;
}

export function useAuthFileEditorPreview(editor: PrefixProxyEditorState | null) {
  return useMemo(() => {
    if (!editor) return { updatedText: '', dirty: false, issue: null };
    const issue = validationIssue(editor);
    const blocked =
      issue ||
      editor.proxyBindingError ||
      (editor.headersTouched && editor.headersError) ||
      (editor.isChatGptWebFile && editor.loginMethod === 'api798' && !editor.api798Url.trim());

    // Keep the user's whitespace in source mode. A structured edit already produces compact JSON.
    const sourceOnly = editor.sourceEdited && !editor.touchedFields?.length;
    const updatedText = editor.jsonError
      ? editor.rawText
      : !editor.json || blocked
        ? ''
        : sourceOnly
          ? editor.rawText
          : buildPrefixProxyUpdatedText(editor);
    const dirty =
      Boolean(editor.json && editor.originalText) &&
      (!updatedText ||
        Boolean(editor.jsonError) ||
        (sourceOnly ? JSON.stringify(editor.json) : updatedText) !== editor.originalText);
    return { updatedText, dirty, issue };
  }, [editor]);
}
