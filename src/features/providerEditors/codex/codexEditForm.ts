import { useMemo } from 'react';
import type { ProviderFormState } from '@/components/providers/types';
import { excludedModelsToText, parseExcludedModels } from '@/components/providers/utils';
import {
  entriesToModels,
  missingModelName,
  modelsToEntries,
  type ModelEntry,
} from '@/components/ui/modelInputListUtils';
import { validProxyRegion } from '@/domain/proxy/settings';
import type { ProviderKeyConfig } from '@/types';
import {
  areKeyValueEntriesEqual,
  areModelEntriesEqual,
  areStringArraysEqual,
} from '@/utils/compare';
import { isValidCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import { buildHeaderObject, headersToEntries, normalizeHeaderEntries } from '@/utils/headers';
import { isValidModelContextLength } from '@/utils/modelContextLength';
import type { ModelInfo } from '@/utils/models';
import { copyModelThinking, isValidModelThinking } from '@/utils/modelThinking';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';
import { tierDraftKey } from '@/utils/serviceTierPolicy';

export type CodexEditorProvider = 'codex' | 'xai';
export type CodexEditFeatures = { tierSupported: boolean; imageSupported: boolean };

export function codexEditForm(
  provider: CodexEditorProvider,
  entry?: ProviderKeyConfig
): ProviderFormState {
  if (entry)
    return {
      ...entry,
      websockets: Boolean(entry.websockets),
      alphaSearch: Boolean(entry.alphaSearch),
      headers: headersToEntries(entry.headers),
      modelEntries: modelsToEntries(entry.models),
      excludedText: excludedModelsToText(entry.excludedModels),
    };
  return {
    apiKey: '',
    priority: undefined,
    prefix: '',
    baseUrl: provider === 'xai' ? 'https://api.x.ai/v1' : '',
    websockets: false,
    alphaSearch: false,
    proxyUrl: '',
    headers: [],
    models: [],
    excludedModels: [],
    modelEntries: [{ name: '', alias: '' }],
    excludedText: '',
  };
}

export function draftErrorMessage(err: unknown) {
  if (err instanceof Error) return err.message;
  return typeof err === 'string' ? err : '';
}

// Comparison ignores placeholder rows and self aliases. Keep the live rows intact
// so entriesToModels can restore omitted flags when an edit is undone.
const normalizeModelEntries = (entries: ModelEntry[]) =>
  (entries ?? []).reduce<ModelEntry[]>((acc, entry) => {
    const name = String(entry?.name ?? '').trim();
    let alias = String(entry?.alias ?? '').trim();
    if (name && alias === name) {
      alias = '';
    }
    if (!name && !alias) return acc;
    acc.push({
      name,
      alias,
      displayName: entry.displayName?.trim() || undefined,
      maxContextLength: entry.maxContextLength,
      thinking: copyModelThinking(entry.thinking),
      isCompat: entry.isCompat === true,
      'support-configuration-update': entry['support-configuration-update'] === true,
    });
    return acc;
  }, []);

const priorityForComparison = (priority?: number) =>
  priority !== undefined && Number.isFinite(priority) ? Math.trunc(priority) : null;

export const codexBaseline = (form: ProviderFormState) => ({
  apiKey: String(form.apiKey ?? '').trim(),
  weight: form.weight ?? null,
  requestRetry: form.requestRetry ?? null,
  requestScopedErrors: JSON.stringify(form.requestScopedErrors ?? []),
  priority: priorityForComparison(form.priority),
  prefix: String(form.prefix ?? '').trim(),
  baseUrl: String(form.baseUrl ?? '').trim(),
  websockets: Boolean(form.websockets),
  alphaSearch: Boolean(form.alphaSearch),
  tiers: tierDraftKey(form.serviceTiers),
  disableImageGeneration: form.disableImageGeneration ?? null,
  proxyUrl: String(form.proxyUrl ?? '').trim(),
  proxyRegion: JSON.stringify(form.proxyRegion ?? {}),
  headers: normalizeHeaderEntries(form.headers),
  models: normalizeModelEntries(form.modelEntries),
  excludedModels: parseExcludedModels(form.excludedText ?? ''),
});

export function useCodexFormChanges(
  form: ProviderFormState,
  baseline: ReturnType<typeof codexBaseline>
) {
  const isHeadersDirty = useMemo(
    () => !areKeyValueEntriesEqual(baseline.headers, normalizeHeaderEntries(form.headers)),
    [baseline.headers, form.headers]
  );
  const isModelsDirty = useMemo(
    () => !areModelEntriesEqual(baseline.models, normalizeModelEntries(form.modelEntries)),
    [baseline.models, form.modelEntries]
  );
  const isExcludedModelsDirty = useMemo(
    () =>
      !areStringArraysEqual(baseline.excludedModels, parseExcludedModels(form.excludedText ?? '')),
    [baseline.excludedModels, form.excludedText]
  );
  const isDirty =
    baseline.apiKey !== form.apiKey.trim() ||
    baseline.priority !== priorityForComparison(form.priority) ||
    baseline.weight !== (form.weight ?? null) ||
    baseline.requestRetry !== (form.requestRetry ?? null) ||
    baseline.requestScopedErrors !== JSON.stringify(form.requestScopedErrors ?? []) ||
    baseline.prefix !== String(form.prefix ?? '').trim() ||
    baseline.baseUrl !== String(form.baseUrl ?? '').trim() ||
    baseline.websockets !== Boolean(form.websockets) ||
    baseline.alphaSearch !== Boolean(form.alphaSearch) ||
    baseline.tiers !== tierDraftKey(form.serviceTiers) ||
    baseline.disableImageGeneration !== (form.disableImageGeneration ?? null) ||
    baseline.proxyUrl !== String(form.proxyUrl ?? '').trim() ||
    baseline.proxyRegion !== JSON.stringify(form.proxyRegion ?? {}) ||
    isHeadersDirty ||
    isModelsDirty ||
    isExcludedModelsDirty;

  return { isDirty, isHeadersDirty, isModelsDirty };
}

export function codexValidationIssue(provider: CodexEditorProvider, form: ProviderFormState) {
  if (provider === 'codex' && !validProxyRegion(form.proxyRegion ?? {}))
    return 'proxy_ip.manual_invalid';
  if (form.modelEntries.some(missingModelName)) return 'notification.openai_model_name_required';
  if (form.modelEntries.some((entry) => !isValidModelThinking(entry.thinking)))
    return 'model_thinking.invalid';
  if (form.modelEntries.some((entry) => !isValidModelContextLength(entry.maxContextLength))) {
    return 'common.model_context_length_invalid';
  }
  const ruleIssue = form.requestScopedErrors?.map(validateRequestScopedErrorRule).find(Boolean);
  if (ruleIssue) return `request_scoped_errors.invalid_${ruleIssue}`;
  if (!isValidCredentialRequestRetry(form.requestRetry))
    return 'ai_providers.request_retry_invalid';
  if (!isValidCredentialWeight(form.weight)) return 'ai_providers.weight_invalid';
}

export function codexPayload(
  provider: CodexEditorProvider,
  initialData: ProviderKeyConfig | undefined,
  form: ProviderFormState,
  { tierSupported, imageSupported }: CodexEditFeatures
): ProviderKeyConfig {
  return {
    ...initialData,
    weight: form.weight,
    requestRetry: form.requestRetry,
    requestScopedErrors: form.requestScopedErrors,
    apiKey: form.apiKey.trim(),
    priority: form.priority !== undefined ? Math.trunc(form.priority) : undefined,
    prefix: form.prefix?.trim() || undefined,
    baseUrl: form.baseUrl?.trim() || undefined,
    websockets: Boolean(form.websockets),
    alphaSearch: Boolean(form.alphaSearch),
    serviceTiers:
      provider === 'codex' && tierSupported ? form.serviceTiers : initialData?.serviceTiers,
    ...(provider === 'codex' && imageSupported
      ? { disableImageGeneration: form.disableImageGeneration }
      : {}),
    proxyUrl: form.proxyUrl?.trim() || undefined,
    proxyRegion: form.proxyRegion,
    headers: buildHeaderObject(form.headers),
    models: entriesToModels(form.modelEntries),
    excludedModels: parseExcludedModels(form.excludedText),
  };
}

// Preserve the identity of configured aliases, including incomplete rows.
export function mergeDiscoveredModels(entries: ModelEntry[], selected: ModelInfo[]) {
  const merged = entries.filter((entry) => entry.name.trim() || entry.alias.trim());
  const existing = new Set(merged.map((entry) => entry.name.trim().toLowerCase()));
  const before = merged.length;
  for (const model of selected) {
    const name = String(model.name ?? '').trim();
    const key = name.toLowerCase();
    if (!name || existing.has(key)) continue;
    existing.add(key);
    merged.push({ name, alias: model.alias ?? '' });
  }
  return {
    entries: merged.length ? merged : [{ name: '', alias: '' }],
    added: merged.length - before,
  };
}
