import type { ModelEntry } from '@/components/ui/modelInputListUtils';
import { normalizeModelAliases } from '@/services/api/transformers';
import { isValidModelThinking } from '@/utils/modelThinking';
import type { CredentialDetail, CredentialValues, ProviderKind } from './api';

export const initialValues: CredentialValues = { 'models-mode': 'selected', models: [] };

// Compare structured values without treating property insertion order as an edit.
// Array order, explicit false/zero, invalid numbers and unknown fields are significant.
function equalDraft(a: unknown, b: unknown): boolean {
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
    isCompat: entry.isCompat === true,
    'support-configuration-update': entry['support-configuration-update'] === true,
  };
}

function channelModel(entry: ModelEntry) {
  const result: Record<string, unknown> = { ...entry, name: entry.name.trim() };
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
  const next: Record<string, unknown>[] = [];
  let changed = false;
  for (const entry of entries) {
    if (!entry.name.trim() && !entry.alias.trim() && equalDraft(comparable(entry), emptyEntry))
      continue;
    const index = next.length;
    const before = original[index];
    if (entry === before || (before && equalDraft(comparable(before), comparable(entry)))) {
      next.push(raw[index]);
      continue;
    }
    const model = channelModel(entry);
    if (before?.isCompat == null && model['is-compat'] === false) delete model['is-compat'];
    if (
      before?.['support-configuration-update'] == null &&
      model['support-configuration-update'] === false
    )
      delete model['support-configuration-update'];
    next.push(model);
    changed = true;
  }
  return changed || next.length !== original.length ? next : undefined;
}

const emptyEntry = comparable({ name: '', alias: '' });

export function hasChannelChanges(
  detail: CredentialDetail | undefined,
  kind: ProviderKind,
  values: CredentialValues
) {
  if (kind !== (detail?.kind ?? 'codex')) return true;
  const original = detail?.values ?? initialValues;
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
    if (field === 'service-tier-models') return !equalDraft(value ?? {}, previous ?? {});
    return !equalDraft(value, previous);
  });
}
