import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { configFileApi } from '@/services/api/configFile';
import type { VisualConfigValues } from '@/types/visualConfig';
import { readVisualDocument } from './read';
import { getNextDirtyFields } from './dirty';

export async function readConfigDocument(
  connection: ApiClientConnectionSnapshot,
  signal: AbortSignal
) {
  let tag: string | undefined;
  const yaml = await configFileApi.fetchConfigYaml(connection, signal, (value) => {
    tag = value;
  });
  return { yaml, tag };
}

export function overlapsVisualEdits(yaml: string, baseline: VisualConfigValues, edited: string[]) {
  if (!edited.length) return false;
  const latest = readVisualDocument(yaml);
  const changed = getNextDirtyFields(new Set(), latest, latest, baseline);
  return edited.some((field) => changed.has(field));
}
