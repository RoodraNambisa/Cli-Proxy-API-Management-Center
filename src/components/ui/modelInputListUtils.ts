import type { ModelAlias } from '@/types';
import { normalizeModelDisplayName } from '@/utils/modelDisplayName';
import { normalizeModelThinking } from '@/utils/modelThinking';

export interface ModelEntry extends ModelAlias {
  alias: string;
}

// Keep identity and the original declaration out of the model and its wire format.
const rows = new WeakMap<ModelEntry, { key: number; original: ModelEntry }>();
let nextKey = 0;

export function modelRow(entry: ModelEntry) {
  let row = rows.get(entry);
  if (!row) {
    row = { key: nextKey++, original: entry };
    rows.set(entry, row);
  }
  return row;
}

function sameChoices(left: string[] = [], right: string[] = []) {
  const normalized = (values: string[]) => new Set(values.map((v) => v.trim().toLowerCase()));
  const a = normalized(left);
  const b = normalized(right);
  return a.size === b.size && [...a].every((value) => b.has(value));
}

export function updateModelEntry(entry: ModelEntry, patch: Partial<ModelEntry>) {
  const row = modelRow(entry);
  const next = { ...entry, ...patch };
  if (patch.thinking) {
    const initial = row.original.thinking;
    const thinking = { ...patch.thinking };
    for (const key of ['zeroAllowed', 'dynamicAllowed'] as const) {
      if (thinking[key] === false && initial?.[key] === undefined) delete thinking[key];
    }
    for (const key of ['levels', 'modes'] as const) {
      // The controls edit sets. Restore saved ordering and spelling on a round trip.
      const saved = initial?.[key];
      if (!sameChoices(thinking[key], saved)) continue;
      if (saved) thinking[key] = saved;
      else delete thinking[key];
    }
    // Undo the last toggle on an implicit declaration, but keep an explicit {}.
    if (!initial && entry.thinking && !Object.keys(thinking).length) delete next.thinking;
    else next.thinking = thinking;
  }
  rows.set(next, row);
  return next;
}

// A switch returns false for both an omitted default and an explicit override.
export function modelEntryForSave(entry: ModelEntry) {
  const original = rows.get(entry)?.original ?? entry;
  const model = { ...entry };
  for (const key of ['isCompat', 'support-configuration-update'] as const) {
    if (model[key] === false && original[key] === undefined) delete model[key];
  }
  return model;
}

export const missingModelName = (entry: ModelEntry) =>
  !entry.name.trim() && Boolean(entry.alias.trim());

export const modelsToEntries = (models?: ModelAlias[]): ModelEntry[] => {
  if (!Array.isArray(models) || models.length === 0) {
    return [{ name: '', alias: '' }];
  }
  return models.map((model) => {
    const entry = { ...model, name: model.name || '', alias: model.alias || '' };
    delete entry.thinking;
    const thinking = normalizeModelThinking(model.thinking);
    if (thinking !== undefined) entry.thinking = thinking;
    if (Array.isArray(entry.inputModalities)) entry.inputModalities = [...entry.inputModalities];
    return entry;
  });
};

export const entriesToModels = (entries: ModelEntry[]): ModelAlias[] => {
  return entries
    .filter((entry) => entry.name.trim())
    .map((entry) => {
      const model: ModelAlias = modelEntryForSave(entry);
      model.name = entry.name.trim();
      if (Array.isArray(model.inputModalities)) model.inputModalities = [...model.inputModalities];
      delete model.alias;
      delete model.displayName;
      const displayName = normalizeModelDisplayName(entry.displayName);
      if (displayName !== undefined) model.displayName = displayName;
      const alias = entry.alias.trim();
      if (alias && alias !== model.name) {
        model.alias = alias;
      }
      return model;
    });
};
