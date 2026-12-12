import { authImagePriorityScope } from '@/utils/authModelExclusions';
import type { AuthModelExclusionVisualEntry } from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import {
  normalizeAuthModelExclusionModels,
  normalizeAuthModelExclusionProviders,
} from '@/utils/authModelExclusions';
import {
  asRecord,
  parseBooleanValue,
  parseStringList,
  normalizeStringListItems,
  areStringArraysEqual,
  parseIntegerString,
} from '@/features/config/document/yaml';

export function parseAuthModelExclusions(raw: unknown): AuthModelExclusionVisualEntry[] {
  if (!Array.isArray(raw)) return [];

  return raw.reduce<AuthModelExclusionVisualEntry[]>((result, item, sourceIndex) => {
    const record = asRecord(item);
    if (!record) return result;
    result.push({
      clientId: makeClientId(),
      sourceIndex,
      providers: normalizeAuthModelExclusionProviders(parseStringList(record.providers)),
      models: normalizeAuthModelExclusionModels(parseStringList(record.models)),
      priorities: parseStringList(record.priorities),
      keywordContains: normalizeStringListItems(
        parseStringList(record['keyword-contains'] ?? record.keywordContains)
      ),
      disableImageGeneration: parseBooleanValue(
        record['disable-image-generation'] ?? record.disableImageGeneration
      ),
      disableImageGenerationScope: parseStringList(
        record['disable-image-generation-priorities'] ?? record.disableImageGenerationPriorities
      ).length
        ? 'selected'
        : 'all',
      disableImageGenerationPriorities: parseStringList(
        record['disable-image-generation-priorities'] ?? record.disableImageGenerationPriorities
      ),
    });
    return result;
  }, []);
}

export function serializeAuthModelExclusionsForYaml(
  rules: AuthModelExclusionVisualEntry[]
): Array<Record<string, unknown>> {
  return rules.reduce<Array<Record<string, unknown>>>((result, rule) => {
    const providers = normalizeAuthModelExclusionProviders(rule.providers);
    const models = normalizeAuthModelExclusionModels(rule.models);
    if (models.length === 0 && !rule.disableImageGeneration) return result;

    const priorities = rule.priorities.reduce<number[]>((list, item) => {
      const parsed = parseIntegerString(item);
      if (parsed !== null) list.push(parsed);
      return list;
    }, []);
    const keywordContains = normalizeStringListItems(rule.keywordContains);
    if (providers.length === 0 && priorities.length === 0 && keywordContains.length === 0) {
      return result;
    }

    const entry: Record<string, unknown> = {};
    if (providers.length > 0) entry.providers = providers;
    if (models.length > 0) entry.models = models;
    if (priorities.length > 0) entry.priorities = Array.from(new Set(priorities));
    if (keywordContains.length > 0) entry['keyword-contains'] = keywordContains;
    if (rule.disableImageGeneration) entry['disable-image-generation'] = true;
    if (authImagePriorityScope(rule) === 'selected') {
      entry['disable-image-generation-priorities'] = Array.from(
        new Set((rule.disableImageGenerationPriorities ?? []).map(Number))
      );
    }
    result.push(entry);
    return result;
  }, []);
}

export function areAuthModelExclusionsEqual(
  left: AuthModelExclusionVisualEntry[],
  right: AuthModelExclusionVisualEntry[]
): boolean {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return (
      Boolean(other) &&
      areStringArraysEqual(entry.providers, other.providers) &&
      areStringArraysEqual(entry.models, other.models) &&
      areStringArraysEqual(entry.priorities, other.priorities) &&
      areStringArraysEqual(entry.keywordContains, other.keywordContains) &&
      entry.disableImageGeneration === other.disableImageGeneration &&
      authImagePriorityScope(entry) === authImagePriorityScope(other) &&
      areStringArraysEqual(
        entry.disableImageGenerationPriorities ?? [],
        other.disableImageGenerationPriorities ?? []
      )
    );
  });
}
