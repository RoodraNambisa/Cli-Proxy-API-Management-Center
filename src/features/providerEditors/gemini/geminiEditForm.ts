import { useMemo } from 'react';
import type { GeminiFormState } from '@/components/providers';
import { excludedModelsToText, parseExcludedModels } from '@/components/providers/utils';
import {
  entriesToModels,
  missingModelName,
  modelEntryForSave,
  modelsToEntries,
  type ModelEntry,
} from '@/components/ui/modelInputListUtils';
import { providersApi } from '@/services/api';
import type { GeminiKeyConfig } from '@/types';
import {
  areKeyValueEntriesEqual,
  areModelEntriesEqual,
  areStringArraysEqual,
} from '@/utils/compare';
import { isValidCredentialRequestRetry } from '@/utils/credentialRequestRetry';
import { isValidCredentialWeight } from '@/utils/credentialWeight';
import { buildHeaderObject, headersToEntries, normalizeHeaderEntries } from '@/utils/headers';
import { isValidModelContextLength } from '@/utils/modelContextLength';
import { copyModelThinking, isValidModelThinking } from '@/utils/modelThinking';
import type { ModelInfo } from '@/utils/models';
import { validateRequestScopedErrorRule } from '@/utils/requestScopedErrors';

export type GeminiProvider = 'gemini' | 'interactions';

const buildEmptyForm = (): GeminiFormState => ({
  apiKey: '',
  priority: undefined,
  prefix: '',
  baseUrl: '',
  proxyUrl: '',
  headers: [],
  modelEntries: [{ name: '', alias: '' }],
  excludedModels: [],
  excludedText: '',
});
const stripGeminiModelResourceName = (value: string) => {
  return String(value ?? '')
    .trim()
    .replace(/^\/?models\//i, '');
};

const normalizeModelEntries = (entries: ModelEntry[]) =>
  (entries ?? []).reduce<ModelEntry[]>((acc, entry) => {
    const name = stripGeminiModelResourceName(entry?.name ?? '').trim();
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
    });
    return acc;
  }, []);

export function geminiEditForm(initialData?: GeminiKeyConfig): GeminiFormState {
  if (!initialData) return buildEmptyForm();
  const { headers, models, ...rest } = initialData;
  return {
    ...rest,
    headers: headersToEntries(headers),
    modelEntries: modelsToEntries(models).map((entry) => ({
      ...entry,
      name: stripGeminiModelResourceName(entry.name),
    })),
    excludedText: excludedModelsToText(initialData.excludedModels),
  };
}

const priorityForComparison = (priority?: number) =>
  priority !== undefined && Number.isFinite(priority) ? Math.trunc(priority) : null;
export const geminiBaseline = (form: GeminiFormState) => ({
  apiKey: String(form.apiKey ?? '').trim(),
  weight: form.weight ?? null,
  requestRetry: form.requestRetry ?? null,
  requestScopedErrors: JSON.stringify(form.requestScopedErrors ?? []),
  priority: priorityForComparison(form.priority),
  prefix: String(form.prefix ?? '').trim(),
  baseUrl: String(form.baseUrl ?? '').trim(),
  proxyUrl: String(form.proxyUrl ?? '').trim(),
  headers: normalizeHeaderEntries(form.headers),
  models: normalizeModelEntries(form.modelEntries),
  excludedModels: parseExcludedModels(form.excludedText ?? ''),
});

export function useGeminiDirty(form: GeminiFormState, baseline: ReturnType<typeof geminiBaseline>) {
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
  return (
    baseline.apiKey !== form.apiKey.trim() ||
    baseline.priority !== priorityForComparison(form.priority) ||
    baseline.weight !== (form.weight ?? null) ||
    baseline.requestRetry !== (form.requestRetry ?? null) ||
    baseline.requestScopedErrors !== JSON.stringify(form.requestScopedErrors ?? []) ||
    baseline.prefix !== String(form.prefix ?? '').trim() ||
    baseline.baseUrl !== String(form.baseUrl ?? '').trim() ||
    baseline.proxyUrl !== String(form.proxyUrl ?? '').trim() ||
    isHeadersDirty ||
    isModelsDirty ||
    isExcludedModelsDirty
  );
}

export function mergeGeminiModels(entries: ModelEntry[], selected: ModelInfo[]) {
  // Gemini resource names may be prefixed. Matching remains case-sensitive.
  const merged = entries.filter((entry) => entry.name.trim() || entry.alias.trim());
  const originalCount = merged.length;
  const existing = new Set(merged.map((entry) => stripGeminiModelResourceName(entry.name)));
  for (const model of selected) {
    const name = stripGeminiModelResourceName(model.name);
    if (!name || existing.has(name)) continue;
    existing.add(name);
    merged.push({ name, alias: model.alias ?? '' });
  }
  return {
    entries: merged.length ? merged : [{ name: '', alias: '' }],
    added: merged.length - originalCount,
  };
}

export function prepareGeminiSubmission(
  form: GeminiFormState,
  initialData?: GeminiKeyConfig
): { issue: string } | { payload: GeminiKeyConfig } {
  // Inspect original row identities before stripping the resource prefix.
  const normalizedModelEntries = form.modelEntries.map((entry) => ({
    ...modelEntryForSave(entry),
    name: stripGeminiModelResourceName(entry.name),
  }));

  if (normalizedModelEntries.some(missingModelName))
    return { issue: 'notification.openai_model_name_required' };
  if (form.modelEntries.some((entry) => !isValidModelThinking(entry.thinking)))
    return { issue: 'model_thinking.invalid' };
  if (form.modelEntries.some((entry) => !isValidModelContextLength(entry.maxContextLength))) {
    return { issue: 'common.model_context_length_invalid' };
  }
  const ruleIssue = form.requestScopedErrors?.map(validateRequestScopedErrorRule).find(Boolean);
  if (ruleIssue) return { issue: `request_scoped_errors.invalid_${ruleIssue}` };
  if (!isValidCredentialRequestRetry(form.requestRetry))
    return { issue: 'ai_providers.request_retry_invalid' };
  if (!isValidCredentialWeight(form.weight)) return { issue: 'ai_providers.weight_invalid' };
  return {
    payload: {
      ...initialData,
      weight: form.weight,
      requestRetry: form.requestRetry,
      requestScopedErrors: form.requestScopedErrors,
      apiKey: form.apiKey.trim(),
      priority: form.priority !== undefined ? Math.trunc(form.priority) : undefined,
      prefix: form.prefix?.trim() || undefined,
      baseUrl: form.baseUrl?.trim() || undefined,
      proxyUrl: form.proxyUrl?.trim() || undefined,
      headers: buildHeaderObject(form.headers),
      models: entriesToModels(normalizedModelEntries),
      excludedModels: parseExcludedModels(form.excludedText),
    },
  };
}

export async function persistGeminiSubmission(
  provider: GeminiProvider,
  configs: GeminiKeyConfig[],
  editIndex: number | null,
  payload: GeminiKeyConfig
) {
  const nextList =
    editIndex !== null
      ? configs.map((item, idx) => (idx === editIndex ? payload : item))
      : [...configs, payload];

  if (provider === 'interactions') {
    if (editIndex !== null) await providersApi.updateInteractionsKey(editIndex, payload);
    else await providersApi.saveInteractionsKeys(nextList);
  } else if (editIndex !== null && configs[editIndex]?.credentialId) {
    await providersApi.updateGeminiKey(editIndex, payload);
  } else {
    await providersApi.saveGeminiKeys(nextList);
  }
  return nextList;
}
