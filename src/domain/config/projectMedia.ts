import {
  projectMediaFields,
  type ProjectMediaKey,
  type ProjectMediaValues,
  type ProjectMediaSettings,
  type ProjectMediaModel,
} from '@/types/projectMedia';
type Raw = Record<string, unknown>;
const object = (value: unknown): Raw | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined;
const records = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const validID = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id);

export function projectMediaValues(settings: ProjectMediaSettings = {}) {
  const result = {} as ProjectMediaValues;
  for (const [field, , key] of projectMediaFields) result[field] = settings[key] === true;
  return result;
}

function catalog(source: unknown) {
  const result: ProjectMediaModel[] = [];
  const seen = new Set<string>();
  for (const entry of records(source)) {
    const item = object(entry);
    if (!item || !validID(item.id) || seen.has(item.id)) continue;
    const { id, realtime } = item;
    const model: ProjectMediaModel = {
      id,
      transcription: item.transcription === true,
      translation: item.translation === true,
      speech: item.speech === true,
    };
    if (realtime === 'realtime' || realtime === 'translation' || realtime === 'transcription')
      model.realtime = realtime;
    if (!model.realtime && !isFileModel(model)) continue;
    result.push(model);
    seen.add(id);
  }
  return result;
}
export const isFileModel = (m: ProjectMediaModel) => m.speech || m.transcription || m.translation;

// Read only capability declarations from the connected backend. Neither
// configured model names nor an OAuth flag grant a project transport.
export function projectMediaSupport(raw?: Raw) {
  const enabled = raw?.['media-settings-supported'] === true;
  const models = catalog(enabled ? raw?.['project-media-models'] : undefined);
  const live = enabled ? [...new Set(records(raw?.['project-live-models']).filter(validID))] : [];
  const extensions = records(raw?.['project-live-extensions']);
  const supported = new Set<ProjectMediaKey>();
  if (models.some((m) => m.realtime)) {
    supported.add('realtime');
    if (typeof object(raw?.multimedia)?.['realtime-client-secrets'] === 'boolean')
      supported.add('realtime-client-secrets');
  }
  if (models.some(isFileModel)) supported.add('audio');
  if (live.length) {
    for (const key of ['live-tools', 'live-connections', 'live-storage'] as const) {
      if (extensions.includes(key.slice(5))) supported.add(key);
    }
  }
  return { models, live, supported, attach: live.length > 0 && extensions.includes('attach') };
}
export type ProjectMediaSupport = ReturnType<typeof projectMediaSupport>;
export const projectSettingId = (key: ProjectMediaKey) => 'config-project-' + key;
