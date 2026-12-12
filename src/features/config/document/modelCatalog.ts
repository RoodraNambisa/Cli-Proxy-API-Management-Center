import type {
  CodexCustomModelValidationErrors,
  CodexCustomModelVisualEntry,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import { CODEX_CUSTOM_MODEL_GROUPS, type CodexCustomModelGroup } from '@/types/config';
import { asRecord } from '@/features/config/document/yaml';

export const catalogSourceFields = [
  ['modelCatalogSource', 'catalog'],
  ['codexCatalogSource', 'codex-catalog'],
  ['devinCatalogSource', 'devin-catalog'],
] as const;

function normalizeCodexCustomModelGroups(value: unknown): CodexCustomModelGroup[] {
  if (!Array.isArray(value)) return [];

  const requested = new Set(
    value
      .map((item) =>
        String(item ?? '')
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
  );

  return CODEX_CUSTOM_MODEL_GROUPS.filter((group) => requested.has(group));
}

export function parseCodexCustomModels(raw: unknown): CodexCustomModelVisualEntry[] {
  if (!Array.isArray(raw)) return [];

  return raw.reduce<CodexCustomModelVisualEntry[]>((result, item) => {
    const record = asRecord(item);
    if (!record) return result;

    const idRaw = record.id;
    const displayNameRaw = record['display-name'] ?? record.displayName;
    result.push({
      clientId: makeClientId(),
      id: typeof idRaw === 'string' ? idRaw : String(idRaw ?? ''),
      displayName:
        typeof displayNameRaw === 'string' ? displayNameRaw : String(displayNameRaw ?? ''),
      groups: normalizeCodexCustomModelGroups(record.groups),
    });
    return result;
  }, []);
}

export function serializeCodexCustomModelsForYaml(
  models: CodexCustomModelVisualEntry[]
): Array<Record<string, unknown>> {
  return models.map((model) => {
    const entry: Record<string, unknown> = {
      id: model.id,
      groups: normalizeCodexCustomModelGroups(model.groups),
    };
    const displayName = model.displayName.trim();
    if (displayName) {
      entry['display-name'] = displayName;
    }
    return entry;
  });
}

export function areCodexCustomModelsEqual(
  left: CodexCustomModelVisualEntry[],
  right: CodexCustomModelVisualEntry[]
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;

  for (let i = 0; i < left.length; i += 1) {
    const a = left[i];
    const b = right[i];
    if (!a || !b) return false;
    if (a.id !== b.id || a.displayName !== b.displayName) return false;
    if (a.groups.length !== b.groups.length) return false;
    for (let j = 0; j < a.groups.length; j += 1) {
      if (a.groups[j] !== b.groups[j]) return false;
    }
  }

  return true;
}

export function getCodexCustomModelValidationErrors(
  models: CodexCustomModelVisualEntry[]
): CodexCustomModelValidationErrors {
  const duplicateCount = new Map<string, number>();
  models.forEach((model) => {
    const key = model.id.trim().toLowerCase();
    if (!key) return;
    duplicateCount.set(key, (duplicateCount.get(key) ?? 0) + 1);
  });

  return models.reduce<CodexCustomModelValidationErrors>((result, model) => {
    const idKey = model.id.trim().toLowerCase();
    const groups = normalizeCodexCustomModelGroups(model.groups);
    const entryErrors: CodexCustomModelValidationErrors[string] = {};

    if (!idKey) {
      entryErrors.id = 'codex_custom_model_id_required';
    } else if ((duplicateCount.get(idKey) ?? 0) > 1) {
      entryErrors.id = 'codex_custom_model_id_duplicate';
    }

    if (groups.length === 0) {
      entryErrors.groups = 'codex_custom_model_groups_required';
    }

    if (entryErrors.id || entryErrors.groups) {
      result[model.clientId] = entryErrors;
    }

    return result;
  }, {});
}
