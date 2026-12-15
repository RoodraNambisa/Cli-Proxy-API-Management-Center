import { defaultStorage } from '@/features/config/observabilityDefaults';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { configFileApi, type ConfigYamlEncoding } from '@/services/api/configFile';
import type { VisualConfigValues } from '@/types/visualConfig';
import { readVisualDocument } from './read';
import { getNextDirtyFields } from './dirty';

export async function readConfigDocument(
  connection: ApiClientConnectionSnapshot,
  signal: AbortSignal
): Promise<{ yaml: string; tag: string | undefined; encoding?: ConfigYamlEncoding }> {
  let tag: string | undefined;
  let encoding: ConfigYamlEncoding = 'utf-8';
  const yaml = await configFileApi.fetchConfigYaml(connection, signal, (value, codec) => {
    tag = value;
    encoding = codec ?? 'utf-8';
  });
  return { yaml, tag, encoding };
}

export function overlapsVisualEdits(
  yaml: string,
  baseline: VisualConfigValues,
  edited: string[],
  storageDefaults = defaultStorage
) {
  if (!edited.length) return false;
  const latest = readVisualDocument(yaml, storageDefaults);
  const changed = getNextDirtyFields(new Set(), latest, latest, baseline);
  return edited.some((field) => changed.has(field));
}
