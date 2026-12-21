import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useTierSupport } from '@/hooks/useTierSupport';
import { useCodexImageSupport } from '@/hooks/useCodexImageSupport';
import { authFilesApi } from '@/services/api';
import type { AuthFileFieldsPatch } from '@/services/api/authFiles';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { CODEX_IMAGE_FIELD, codexImageModeFromFile } from '@/utils/codexImageGeneration';
import { normalizeCredentialWeight, serializeCredentialWeight } from '@/utils/credentialWeight';
import type { GrokModelRoute } from '@/utils/grokModelRouting';
import type { CredentialProxyBinding } from '@/utils/proxyBinding';
import {
  normalizeRequestScopedErrors,
  serializeRequestScopedErrors,
} from '@/utils/requestScopedErrors';
import { readTierFields, tierCapability } from '@/utils/serviceTierPolicy';
import {
  normalizeCodexFingerprintMode,
  normalizeExcludedModels,
  parseDisableCoolingValue,
  parsePriorityValue,
  readCodexAuthFileWebsockets,
} from '../constants';
import {
  aliasesInvalid,
  credentialAliasCapability,
  readCredentialAliases,
  serializeAliases,
} from '@/domain/credentials/aliases';
import {
  createEditorDraft,
  isRecordObject,
  loadEditorDraft,
  useAuthFileEditorDraft,
  type AuthFileHeaders,
  type ChatGptWebLoginMethod,
  type PrefixProxyEditorField,
  type PrefixProxyEditorFieldValue,
  type PrefixProxyEditorState,
} from './useAuthFileEditorDraft';
import { jsonValuesEqual, useAuthFileEditorPreview } from './useAuthFileEditorPreview';

export {
  parseHeadersText,
  type AuthFileHeaders,
  type AuthFileHeadersErrorKey,
  type ChatGptWebLoginMethod,
  type PrefixProxyEditorField,
  type PrefixProxyEditorFieldValue,
  type PrefixProxyEditorState,
} from './useAuthFileEditorDraft';

export type UseAuthFilesPrefixProxyEditorOptions = {
  disableControls: boolean;
  loadFiles: () => Promise<void>;
};

export type UseAuthFilesPrefixProxyEditorResult = {
  prefixProxyEditor: PrefixProxyEditorState | null;
  prefixProxyUpdatedText: string;
  prefixProxyDirty: boolean;
  openPrefixProxyEditor: (file: AuthFileItem) => Promise<void>;
  closePrefixProxyEditor: () => void;
  handlePrefixProxyChange: (
    field: PrefixProxyEditorField,
    value: PrefixProxyEditorFieldValue
  ) => void;
  handlePrefixProxySave: () => Promise<void>;
};

const codexImageFieldChanged = (previous: Record<string, unknown>, next: Record<string, unknown>) =>
  [CODEX_IMAGE_FIELD, 'disable_image_generation'].some(
    (key) => !jsonValuesEqual(previous[key], next[key])
  );

export const buildAuthFileFieldsPatch = (
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  isCodexFile: boolean,
  isChatGptWebFile: boolean,
  isXaiFile = false,
  isVertexFile = false
): AuthFileFieldsPatch => {
  const patch: AuthFileFieldsPatch = {};
  if (isCodexFile) {
    if (!jsonValuesEqual(previous['service-tier-policy'], next['service-tier-policy']))
      patch['service-tier-policy'] = readTierFields(next)['service-tier-policy'] ?? null;
    if (!jsonValuesEqual(previous['service-tier-models'], next['service-tier-models']))
      patch['service-tier-models'] = readTierFields(next)['service-tier-models'] ?? null;
  }
  if (
    isVertexFile &&
    typeof next.stream_function_call_arguments === 'boolean' &&
    previous.stream_function_call_arguments !== next.stream_function_call_arguments
  ) {
    patch.stream_function_call_arguments = next.stream_function_call_arguments;
  }
  if (
    (isXaiFile || isCodexFile) &&
    (!jsonValuesEqual(previous.base_url, next.base_url) ||
      (isXaiFile && !jsonValuesEqual(previous.using_api, next.using_api)))
  ) {
    patch.base_url = typeof next.base_url === 'string' ? next.base_url : '';
  }

  if (isXaiFile) {
    if (!jsonValuesEqual(previous.xai_model_catalog_sources, next.xai_model_catalog_sources))
      patch.xai_model_catalog_sources =
        (next.xai_model_catalog_sources as string[] | undefined) ?? [];
    if (!jsonValuesEqual(previous.xai_model_routes, next.xai_model_routes))
      patch.xai_model_routes = (next.xai_model_routes as GrokModelRoute[] | undefined) ?? [];
  }
  if (!jsonValuesEqual(previous.prefix, next.prefix)) {
    patch.prefix = typeof next.prefix === 'string' ? next.prefix : '';
  }
  if (!jsonValuesEqual(previous.proxy_binding, next.proxy_binding)) {
    patch.proxy_binding = (next.proxy_binding as CredentialProxyBinding | undefined) ?? null;
  }
  if (!jsonValuesEqual(previous.proxy_region, next.proxy_region))
    patch.proxy_region = (next.proxy_region as Record<string, unknown>) ?? null;
  if (!jsonValuesEqual(previous.proxy_url, next.proxy_url)) {
    patch.proxy_url = typeof next.proxy_url === 'string' ? next.proxy_url : '';
  }
  if (!jsonValuesEqual(previous.weight, next.weight)) {
    patch.weight = serializeCredentialWeight(normalizeCredentialWeight(next.weight)) ?? null;
  }
  if (
    !jsonValuesEqual(previous.request_scoped_errors, next.request_scoped_errors) ||
    !jsonValuesEqual(previous['request-scoped-errors'], next['request-scoped-errors'])
  ) {
    const value = Object.prototype.hasOwnProperty.call(next, 'request_scoped_errors')
      ? next.request_scoped_errors
      : next['request-scoped-errors'];
    patch.request_scoped_errors =
      serializeRequestScopedErrors(normalizeRequestScopedErrors(value)) ?? null;
  }
  if (!jsonValuesEqual(previous.priority, next.priority)) {
    patch.priority = Object.prototype.hasOwnProperty.call(next, 'priority')
      ? (parsePriorityValue(next.priority) ?? null)
      : null;
  }
  if (!jsonValuesEqual(previous.note, next.note)) {
    patch.note = typeof next.note === 'string' ? next.note : '';
  }
  if (!jsonValuesEqual(previous.headers, next.headers)) {
    patch.headers = isRecordObject(next.headers) ? (next.headers as AuthFileHeaders) : {};
  }
  if (
    !jsonValuesEqual(previous.model_aliases, next.model_aliases) ||
    !jsonValuesEqual(previous['model-aliases'], next['model-aliases'])
  ) {
    patch.model_aliases = serializeAliases(readCredentialAliases(next));
  }
  if (!jsonValuesEqual(previous.excluded_models, next.excluded_models)) {
    patch.excluded_models = normalizeExcludedModels(next.excluded_models);
  }
  if (!jsonValuesEqual(previous.disable_cooling, next.disable_cooling)) {
    const parsed = parseDisableCoolingValue(next.disable_cooling);
    if (parsed !== undefined) patch.disable_cooling = parsed;
    else if (!('disable_cooling' in next)) patch.disable_cooling = false;
  }
  if (isCodexFile && codexImageFieldChanged(previous, next)) {
    patch[CODEX_IMAGE_FIELD] = codexImageModeFromFile(next);
  }
  if (isCodexFile && !jsonValuesEqual(previous.websockets, next.websockets)) {
    patch.websockets = readCodexAuthFileWebsockets(next);
  }
  if (
    isCodexFile &&
    !jsonValuesEqual(previous.codex_fingerprint_mode, next.codex_fingerprint_mode)
  ) {
    patch.codex_fingerprint_mode = normalizeCodexFingerprintMode(next.codex_fingerprint_mode);
  }
  if (isChatGptWebFile && !jsonValuesEqual(previous.login_method, next.login_method)) {
    patch.login_method =
      typeof next.login_method === 'string' ? (next.login_method as ChatGptWebLoginMethod) : 'auto';
  }
  if (isChatGptWebFile && !jsonValuesEqual(previous.api798_url, next.api798_url)) {
    patch.api798_url = typeof next.api798_url === 'string' ? next.api798_url : '';
  }

  for (const [key, enabled] of [
    ['codex_time_context', isCodexFile],
    ['chatgpt_web_browser_region', isChatGptWebFile],
  ] as const) {
    if (enabled && !jsonValuesEqual(previous[key], next[key]))
      patch[key] = (next[key] as Record<string, unknown> | undefined) ?? null;
  }
  return patch;
};

function connectionMatches(connection: ApiClientConnectionSnapshot) {
  const active = apiClient.captureConnection();
  return (
    active.apiBase === connection.apiBase &&
    active.managementKey === connection.managementKey &&
    (connection.generation === undefined || active.generation === connection.generation)
  );
}

async function saveEditor(
  editor: PrefixProxyEditorState,
  payload: string,
  connection: ApiClientConnectionSnapshot,
  stillOpen: () => boolean,
  t: (key: string) => string
) {
  const name = editor.fileName;
  const nextJson = JSON.parse(payload) as Record<string, unknown>;
  const original = JSON.parse(editor.originalText) as Record<string, unknown>;
  if (
    ['codex_time_context', 'chatgpt_web_browser_region'].some(
      (key) => !jsonValuesEqual(original[key], nextJson[key])
    )
  ) {
    const caps = await proxyIPApi.get(connection);
    if (!stillOpen()) return;
    if (!caps.capabilities.credential_region) throw new Error(t('proxy_ip.upgrade'));
  }
  if (
    ['model_aliases', 'model-aliases'].some((key) => !jsonValuesEqual(original[key], nextJson[key]))
  ) {
    if (aliasesInvalid(readCredentialAliases(nextJson))) {
      throw new Error(t('oauth_model_alias.credential_invalid'));
    }
    const capabilities = await apiClient.getAtConnection<Record<string, unknown>>(
      connection,
      '/config'
    );
    if (!stillOpen()) return;
    if (
      capabilities[credentialAliasCapability] !== true ||
      (String(nextJson.type ?? '')
        .trim()
        .toLowerCase() === 'google-ultra' &&
        capabilities['google-ultra-supported'] !== true)
    ) {
      throw new Error(t('oauth_model_alias.credential_upgrade'));
    }
  }
  if (
    editor.isCodexFile &&
    ['service-tier-policy', 'service-tier-models'].some(
      (key) => !jsonValuesEqual(original[key], nextJson[key])
    )
  ) {
    const caps = await apiClient.getAtConnection<Record<string, unknown>>(connection, '/config');
    if (!stillOpen()) return;
    if (caps[tierCapability] !== true) throw new Error(t('tier_policy.upgrade'));
  }
  if (editor.isCodexFile && codexImageFieldChanged(original, nextJson)) {
    if (!editor.imagePolicySupported) throw new Error(t('codex_image_policy.upgrade'));
    if (CODEX_IMAGE_FIELD in nextJson && 'disable_image_generation' in nextJson)
      throw new Error(t('codex_image_policy.invalid'));
    try {
      codexImageModeFromFile(nextJson);
    } catch {
      throw new Error(t('codex_image_policy.invalid'));
    }
  }

  if (editor.sourceEdited) {
    if (editor.credentialRevision !== undefined)
      await authFilesApi.replaceContent(
        name,
        original,
        nextJson,
        connection,
        editor.credentialRevision
      );
    else await authFilesApi.replaceContent(name, original, nextJson, connection);
    return;
  }
  const fieldsPatch = buildAuthFileFieldsPatch(
    original,
    nextJson,
    editor.isCodexFile,
    editor.isChatGptWebFile,
    editor.isXaiFile,
    editor.isVertexFile
  );
  const result =
    editor.credentialRevision !== undefined
      ? await authFilesApi.patchFieldsBatch([name], fieldsPatch, connection, {
          [name]: editor.credentialRevision,
        })
      : fieldsPatch.model_aliases !== undefined ||
          fieldsPatch.stream_function_call_arguments !== undefined ||
          fieldsPatch['service-tier-policy'] !== undefined ||
          fieldsPatch['service-tier-models'] !== undefined ||
          fieldsPatch[CODEX_IMAGE_FIELD] !== undefined ||
          fieldsPatch.codex_time_context !== undefined ||
          fieldsPatch.chatgpt_web_browser_region !== undefined
        ? await authFilesApi.patchFieldsBatch([name], fieldsPatch, connection)
        : await authFilesApi.patchFieldsBatch([name], fieldsPatch);
  if (result.failed.length > 0 || result.updated !== 1) {
    throw new Error(result.failed[0]?.error || t('notification.upload_failed'));
  }
}

type EditorRequest = {
  connection: ApiClientConnectionSnapshot;
  saving: boolean;
};

export function useAuthFilesPrefixProxyEditor(
  options: UseAuthFilesPrefixProxyEditorOptions
): UseAuthFilesPrefixProxyEditorResult {
  const { disableControls, loadFiles } = options;
  const { t } = useTranslation();
  const tierSupported = useTierSupport();
  const supportsImagePolicy = useCodexImageSupport();
  const showNotification = useNotificationStore((state) => state.showNotification);

  const { editor, setEditor, handlePrefixProxyChange } = useAuthFileEditorDraft(disableControls, t);
  const { updatedText, dirty, issue } = useAuthFileEditorPreview(editor);
  const editorRequest = useRef<EditorRequest | null>(null);

  useLayoutEffect(
    () => () => {
      editorRequest.current = null;
    },
    []
  );

  const closePrefixProxyEditor = () => {
    editorRequest.current = null;
    setEditor(null);
  };

  const openPrefixProxyEditor = async (file: AuthFileItem) => {
    if (disableControls) return;
    if (editor?.fileName === file.name) {
      closePrefixProxyEditor();
      return;
    }

    const connection = apiClient.captureConnection();
    const request = { connection, saving: false };
    editorRequest.current = request;
    const draft = createEditorDraft(file, connection, tierSupported, supportsImagePolicy);
    setEditor(draft);
    const canFinishDownload = () => {
      if (editorRequest.current !== request) return false;
      if (connectionMatches(connection)) return true;
      setEditor({ ...draft, loading: false, error: t('auth_files.json_connection_changed') });
      return false;
    };
    try {
      const text = await authFilesApi.downloadText(file.name);
      if (canFinishDownload()) setEditor(loadEditorDraft(draft, text, t));
    } catch (err) {
      if (!canFinishDownload()) return;
      const error = err instanceof Error ? err.message : t('notification.download_failed');
      setEditor({ ...draft, loading: false, error });
      showNotification(`${t('notification.download_failed')}: ${error}`, 'error');
    }
  };

  const handlePrefixProxySave = async () => {
    const request = editorRequest.current;
    if (
      !editor ||
      editor.saving ||
      editor.readOnly ||
      disableControls ||
      !request ||
      request.saving ||
      request.connection !== editor.connection
    )
      return;
    if (editor.jsonError || editor.proxyBindingError) return;
    const { connection } = request;
    if (!connectionMatches(connection)) {
      showNotification(t('auth_files.json_connection_changed'), 'error');
      return;
    }
    if (issue) {
      showNotification(t(issue), 'error');
      return;
    }
    if (!editor.json || !dirty) return;
    if (editor.headersTouched && editor.headersError) {
      showNotification(editor.headersError, 'error');
      return;
    }
    if (!updatedText) return;

    // A capability check can finish after a close, reopen, or connection change.
    const stillOpen = () => {
      if (editorRequest.current !== request) return false;
      if (!connectionMatches(connection)) throw new Error(t('auth_files.json_connection_changed'));
      return true;
    };

    request.saving = true;
    setEditor({ ...editor, saving: true });
    try {
      await saveEditor(editor, updatedText, connection, stillOpen, t);
      if (!stillOpen()) return;
      showNotification(
        t('auth_files.prefix_proxy_saved_success', { name: editor.fileName }),
        'success'
      );
      closePrefixProxyEditor();
      void loadFiles().catch(() => {});
    } catch (err) {
      if (editorRequest.current !== request) return;
      request.saving = false;
      const error =
        (err as { status?: number })?.status === 409
          ? t('auth_files.json_conflict')
          : err instanceof Error
            ? err.message
            : '';
      showNotification(`${t('notification.upload_failed')}: ${error}`, 'error');
      setEditor({ ...editor, saving: false, error });
    }
  };

  return {
    prefixProxyEditor: editor,
    prefixProxyUpdatedText: updatedText,
    prefixProxyDirty: dirty,
    openPrefixProxyEditor,
    closePrefixProxyEditor,
    handlePrefixProxyChange,
    handlePrefixProxySave,
  };
}
