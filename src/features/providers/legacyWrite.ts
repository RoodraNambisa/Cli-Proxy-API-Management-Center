import type { OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import { providersApi } from '@/services/api';
import {
  readProviderSnapshot,
  staleProvider,
  type ProviderWrite,
} from '@/services/api/providerSnapshot';
import { useConfigStore } from '@/stores';
import { sources, type ListFamily } from './providerSources';
import type { EditorRequest } from './useEditorSession';
import type { DraftSource } from './editorDraft';

type Row = ProviderKeyConfig | OpenAIProviderConfig;

// Management fields duplicate visible properties and can arrive in a
// different order. Keep all nonempty options in the comparison.
function comparable(row: Row) {
  return JSON.stringify(row, (key, value) => {
    if (key === 'authIndex') return undefined;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const keys = Object.keys(value).sort();
      if (key === 'management' && keys.length === 0) return undefined;
      return Object.fromEntries(keys.map((k) => [k, value[k]]));
    }
    return value;
  });
}

type ListRead = Omit<EditorRequest, 'submission'>;
function ensureCurrent(request: ListRead) {
  if (!request.current() || request.signal.aborted)
    throw new DOMException('Cancelled', 'AbortError');
  if (useConfigStore.getState().config?.raw?.['api-credential-management-supported'] === true)
    throw staleProvider();
}

export async function legacyWrite(
  kind: ListFamily,
  index: number | null,
  original: Row | undefined,
  request: ListRead,
  intent: 'edit' | 'toggle' = 'edit'
) {
  ensureCurrent(request);
  const snapshot = await readProviderSnapshot(sources[kind], request);
  ensureCurrent(request);
  const { rows } = snapshot;
  // Some list-only servers expose IDs without a revision or detail API.
  // Only an unchanged uniquely identified toggle can use that compatibility path.
  if (rows.some((row) => row.revision || (intent === 'edit' && row.credentialId)))
    throw staleProvider();
  if (
    original?.credentialId &&
    rows.filter((row) => row.credentialId === original.credentialId).length !== 1
  )
    throw staleProvider();
  if (
    index !== null &&
    (!original || !rows[index] || comparable(rows[index]) !== comparable(original))
  )
    throw staleProvider();
  const write: ProviderWrite = {
    connection: request.connection,
    signal: request.signal,
    guard: { index, snapshot },
  };
  return { rows, write };
}

// Only ID-less editors may replace a collection. All seven provider
// families share the same target, cancellation and conflict checks.
export async function saveLegacyDraft<T extends Row>(
  kind: ListFamily,
  source: DraftSource<T>,
  index: number | null,
  payload: T,
  request: EditorRequest
) {
  if (source.managed || source.original?.credentialId || source.original?.revision)
    throw staleProvider();
  const { rows, write } = await legacyWrite(kind, index, source.original, request);
  ensureCurrent(request);
  const next =
    index === null ? [...rows, payload] : rows.map((row, i) => (i === index ? payload : row));
  await request.submission.send(async () => {
    if (kind === 'openai') {
      await providersApi.saveOpenAIProviders(next as OpenAIProviderConfig[], write);
    } else if (kind === 'interactions' && index !== null) {
      await providersApi.updateInteractionsKey(index, payload as ProviderKeyConfig, write);
    } else {
      await providersApi[sources[kind].save](next as ProviderKeyConfig[], write);
    }
  });
  if (request.current()) useConfigStore.getState().updateConfigValue(sources[kind].section, next);
}
