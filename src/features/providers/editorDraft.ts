import type { Family } from './workspace';
import { sources } from './providerSources';
import { providerCredentialsApi } from '@/features/providerCredentials/api';
import { providersApi } from '@/services/api';
import { useAuthStore, useConfigStore } from '@/stores';
import type { OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import type { DraftChanges } from './editorChanges';
import type { EditorRequest, EditorRoute } from './useEditorSession';

type Config = ProviderKeyConfig | OpenAIProviderConfig;
type Kind = Family | 'xai';
export type DraftSource<T extends Config> = {
  original?: T;
  managed: boolean;
  list: T[];
};

export class DraftConflict extends Error {}

export function isDraftConflict(error: unknown) {
  return (
    error instanceof DraftConflict ||
    [404, 409, 412].includes(Number((error as { status?: number })?.status))
  );
}

function checkRequest(request: EditorRequest) {
  if (!request.current()) throw new DOMException('Cancelled', 'AbortError');
}

async function readTarget(
  kind: Kind,
  id: string,
  revision: string | undefined,
  request: EditorRequest,
  parentId?: string
) {
  checkRequest(request);
  const detail = await providerCredentialsApi.get(id, request.connection, request.signal);
  checkRequest(request);
  if (
    detail.id !== id ||
    detail.kind !== kind ||
    (detail.parent_id || undefined) !== parentId ||
    !detail.revision?.trim() ||
    (revision !== undefined && revision !== detail.revision)
  ) {
    throw new DraftConflict();
  }
  return detail;
}

const sectionFor = (kind: Kind) => (kind === 'xai' ? 'xai-api-key' : sources[kind].section);

async function currentList(kind: Kind, request: EditorRequest) {
  checkRequest(request);
  if (kind === 'xai') return providersApi.getXaiConfigs();
  return providersApi[sources[kind].read](request.signal, request.connection);
}

function usesDedicatedList(kind: Kind) {
  return kind === 'vertex' || kind === 'interactions';
}

export async function readDraft<T extends Config>(
  kind: Kind,
  route: EditorRoute,
  request: EditorRequest
): Promise<DraftSource<T>> {
  const { index, credentialId } = route;
  const { config, fetchConfig } = useConfigStore.getState();
  const managed = kind !== 'xai' && config?.raw?.['api-credential-management-supported'] === true;
  if (route.invalid) throw new DraftConflict();
  if (index === null && managed) return { managed: true, list: [] };

  // The dedicated endpoints include revisions and child IDs. /config on older
  // servers only supplies a list, which is also needed for legacy whole-list PUT.
  checkRequest(request);
  const dedicated = managed || Boolean(credentialId) || usesDedicatedList(kind);
  const items = dedicated ? await currentList(kind, request) : await fetchConfig(sectionFor(kind));
  checkRequest(request);
  if (items != null && !Array.isArray(items)) throw new DraftConflict();
  const list = (Array.isArray(items) ? items : []) as T[];
  if (index === null) {
    const create =
      kind !== 'xai' &&
      (list.some((item) => !!item.credentialId) ||
        useConfigStore.getState().config?.raw?.['api-credential-management-supported'] === true);
    return { managed: create, list: create ? [] : list };
  }

  const matches = credentialId
    ? list.filter((item) => item.credentialId === credentialId)
    : [list[index]];
  let original = matches[0];
  if (matches.length !== 1 || !original) throw new DraftConflict();
  if (kind === 'xai') return { original, list, managed: false };
  if (!original.credentialId) {
    if (managed || credentialId || original.revision) throw new DraftConflict();
    return { original, list, managed: false };
  }
  // Older key editors may have a versioned row but no detail endpoint.
  // They can still submit the original revision without a positional fallback.
  if (
    kind !== 'codex' &&
    kind !== 'openai' &&
    !managed &&
    !credentialId &&
    original.revision &&
    useConfigStore.getState().config?.raw?.['api-credential-management-supported'] !== true
  ) {
    return { original, list, managed: false };
  }
  const id = original.credentialId;
  if (!dedicated && !original.revision) {
    // A cached /config record without a version must not adopt a newer
    // revision while retaining its older editable fields.
    const refreshed = (await currentList(kind, request)).filter((item) => item.credentialId === id);
    if (refreshed.length !== 1) throw new DraftConflict();
    original = refreshed[0] as T;
  }
  const detail = await readTarget(kind, id, original.revision, request);
  if ('apiKeyEntries' in original) {
    const keys = original.apiKeyEntries;
    const hasKeys = keys.length > 0;
    if (detail.is_parent != null && detail.is_parent !== hasKeys) throw new DraftConflict();
    if (
      detail.keys &&
      (keys.length !== detail.keys.length ||
        keys.some((key, i) => key.credentialId !== detail.keys?.[i].id))
    )
      throw new DraftConflict();
  }
  return { original: { ...original, revision: detail.revision }, list: [], managed: true };
}

// Id-less servers only support replacing the provider collection. Re-read
// siblings immediately before writing and refuse to replace a changed row.
export async function prepareLegacyList<T extends Config>(
  kind: Kind,
  source: DraftSource<T>,
  index: number | null,
  payload: T,
  request: EditorRequest
): Promise<T[]> {
  let list = source.list;
  if (kind !== 'xai') {
    checkRequest(request);
    const rows = usesDedicatedList(kind)
      ? await currentList(kind, request)
      : await useConfigStore.getState().fetchConfig(sectionFor(kind), true);
    checkRequest(request);
    if (rows != null && !Array.isArray(rows)) throw new DraftConflict();
    list = (rows ?? []) as T[];
    if (
      useConfigStore.getState().config?.raw?.['api-credential-management-supported'] === true ||
      list.some((row) => row.credentialId || row.revision) ||
      (index !== null && JSON.stringify(list[index]) !== JSON.stringify(source.original))
    )
      throw new DraftConflict();
  }
  return index === null
    ? [...list, payload]
    : list.map((item, position) => (position === index ? payload : item));
}

export async function saveManagedDraft(
  kind: Family,
  original: Config | undefined,
  { values, child }: DraftChanges,
  request: EditorRequest
) {
  checkRequest(request);
  if (useAuthStore.getState().connectionStatus !== 'connected') throw new DraftConflict();
  if (!original) {
    await providerCredentialsApi.create(kind, values, request.connection, request.signal);
  } else {
    const { credentialId, revision } = original;
    if (!credentialId || !revision) throw new DraftConflict();
    const parent = await readTarget(kind, credentialId, revision, request);
    const target = child
      ? await readTarget('openai', child.id, child.revision, request, parent.id)
      : parent;
    if (Object.keys(values).length) {
      await providerCredentialsApi.save(target, values, request.connection, request.signal);
    }
  }

  checkRequest(request);
  const section = sectionFor(kind);
  const { clearCache, updateConfigValue } = useConfigStore.getState();
  clearCache(section);
  // A successful save must not turn into a second create on a failed refresh.
  try {
    const list = await currentList(kind, request);
    if (request.current()) updateConfigValue(section, list);
  } catch {
    // The next list load will read the committed state from the server.
  }
}
