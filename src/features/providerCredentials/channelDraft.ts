import { modelEntryForSave, modelRow, type ModelEntry } from '@/components/ui/modelInputListUtils';
import { normalizeModelAliases } from '@/services/api/transformers';
import { tierDraftKey } from '@/utils/serviceTierPolicy';
import { isValidModelThinking } from '@/utils/modelThinking';
import type { CredentialDetail, CredentialValues, ProviderKind } from '@/types/providerCredential';

export const initialValues: CredentialValues = { 'models-mode': 'selected', models: [] };

// Compare structured values without treating property insertion order as an edit.
// Array order, explicit false/zero, invalid numbers and unknown fields are significant.
export function equalDraft(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, i) => equalDraft(value, b[i]))
    );
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  return (
    keys.length === Object.keys(right).filter((key) => right[key] !== undefined).length &&
    keys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && equalDraft(left[key], right[key])
    )
  );
}

export function channelModelEntries(models: Record<string, unknown>[]): ModelEntry[] {
  return models.map((model) => {
    // While the minimum exceeds the maximum, keep the incomplete budget editable.
    const draft = !isValidModelThinking(model.thinking);
    const fields = draft ? { ...model, thinking: undefined } : model;
    const normalized = normalizeModelAliases([fields])[0] ?? fields;
    return {
      ...normalized,
      ...(draft ? { thinking: model.thinking } : {}),
      name: String(model.name ?? ''),
      alias: String(model.alias ?? ''),
    } as ModelEntry;
  });
}

function comparable(entry: ModelEntry) {
  return {
    ...entry,
    name: entry.name.trim(),
    alias: entry.alias.trim(),
  };
}

function channelModel(entry: ModelEntry) {
  const result: Record<string, unknown> = { ...entry };
  if (!entry.alias) delete result.alias;
  for (const [from, to] of [
    ['displayName', 'display-name'],
    ['maxContextLength', 'max-context-length'],
    ['inputModalities', 'input-modalities'],
    ['isCompat', 'is-compat'],
    ['testModel', 'test-model'],
  ]) {
    if (from in result) {
      result[to] = result[from];
      delete result[from];
    }
  }
  return result;
}

// Editing a model implicitly switches to a selected list. Empty rows stay in
// the editor, but never turn an inherited list into an explicit override.
export function modelEdits(
  entries: ModelEntry[],
  original: ModelEntry[],
  raw: Record<string, unknown>[]
) {
  const saved = new Map(original.map((entry, index) => [entry, raw[index]]));
  const next: Record<string, unknown>[] = [];
  for (const entry of entries) {
    const before = modelRow(entry).original;
    const source = saved.get(before);
    if (source && entry === before) {
      next.push(source);
      continue;
    }
    const model = comparable(modelEntryForSave(entry));
    if (equalDraft(model, { name: '', alias: '' })) continue;
    if (source && equalDraft(comparable(before), model)) {
      next.push(source);
      continue;
    }
    const result = channelModel(model);
    if (source?.thinking !== undefined && equalDraft(before.thinking, model.thinking)) {
      result.thinking = source.thinking;
    }
    next.push(result);
  }
  return equalDraft(next, raw) ? undefined : next;
}

export function hasChannelChanges(
  detail: CredentialDetail | undefined,
  kind: ProviderKind,
  values: CredentialValues
) {
  if (kind !== (detail?.kind ?? 'codex')) return true;
  const original = detail?.values ?? initialValues;
  if (tierDraftKey(values) !== tierDraftKey(original)) return true;
  return Object.entries(values).some(([field, value]) => {
    const previous = field === 'api-key' ? '' : original[field];
    if (value === previous) return false;
    if (previous == null) {
      if (value == null || value === '') return false;
      if (field === 'priority' && !detail?.parent && value === 0) return false;
      if ((field === 'disabled' || field === 'stream-function-call-arguments') && value === false)
        return false;
    }
    if (field === 'models' && !detail?.parent) return !equalDraft(value ?? [], previous ?? []);
    if (field === 'models-mode' && !detail?.parent) {
      return (value || 'default') !== (previous || 'default');
    }
    if (field === 'service-tier-policy' || field === 'service-tier-models') return false;
    return !equalDraft(value, previous);
  });
}
