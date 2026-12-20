import { useMemo, useState } from 'react';
import { sameStateValue } from '@/utils/codexStateModelRules';
import { readStateModelOverrides } from '@/utils/codexStateOverride';
import { generateId } from '@/utils/helpers';

type ModelDefaultGroup = {
  id: string;
  models: string[];
  settings: Record<string, unknown>;
};

function groupDefaults(raw: string): ModelDefaultGroup[] | undefined {
  const entries = readStateModelOverrides(raw);
  if (!entries || entries.some((entry) => typeof entry.model !== 'string')) return;
  const groups: ModelDefaultGroup[] = [];
  const inGroup = new Set<string>();
  for (const { model, ...settings } of entries) {
    const name = model as string;
    const previous = groups[groups.length - 1];
    // Group identical adjacent defaults without merging different criteria or extensions.
    if (
      name &&
      previous?.models.length &&
      !inGroup.has(name) &&
      sameStateValue(previous.settings, settings)
    ) {
      previous.models.push(name);
    } else {
      inGroup.clear();
      groups.push({ id: generateId(), models: name ? [name] : [], settings });
    }
    inGroup.add(name);
  }
  return groups;
}

function indexGroups(groups: ModelDefaultGroup[]) {
  const owners = new Map<string, ModelDefaultGroup | null>();
  const invalid = new Set<ModelDefaultGroup>();
  for (const group of groups) {
    if (!group.models.length) invalid.add(group);
    for (const model of group.models) {
      const other = owners.get(model);
      if (other !== undefined && other !== group) {
        if (other) invalid.add(other);
        invalid.add(group);
        owners.set(model, null);
        continue;
      }
      owners.set(model, group);
    }
  }
  const claimedByAnother = (model: string, group: ModelDefaultGroup) =>
    owners.has(model) && owners.get(model) !== group;
  return { conflicts: invalid, claimedByAnother };
}

export function useStateModelOverrides(raw: string, onChange: (next: string) => void) {
  const [draft, setDraft] = useState(() => ({ raw, groups: groupDefaults(raw) }));
  let groups = draft.groups;
  if (draft.raw !== raw) {
    groups = groupDefaults(raw);
    setDraft({ raw, groups });
  }
  const save = (next: ModelDefaultGroup[]) => {
    const serialized = JSON.stringify(
      next.flatMap(({ models, settings }) =>
        (models.length ? models : ['']).map((model) => ({ model, ...settings }))
      ),
      null,
      2
    );
    setDraft({ raw: serialized, groups: next });
    onChange(serialized);
  };
  const replace = (index: number, patch: Partial<ModelDefaultGroup>) => {
    if (groups) save(groups.map((group, i) => (i === index ? { ...group, ...patch } : group)));
  };
  const update = (index: number, patch: Record<string, unknown>) => {
    if (!groups) return;
    replace(index, {
      settings: Object.fromEntries(
        Object.entries({ ...groups[index].settings, ...patch }).filter(([, v]) => v !== undefined)
      ),
    });
  };
  const index = useMemo(() => indexGroups(groups ?? []), [groups]);
  const count = groups?.reduce((sum, group) => sum + Math.max(group.models.length, 1), 0) ?? 0;
  return { groups, save, replace, update, ...index, count };
}
