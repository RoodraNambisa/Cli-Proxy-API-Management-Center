import { assertNotAborted } from './requestSignal';
import type { Config, OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { strongConfigETag } from './configVersion';
import { applyProviderKeys } from './transformProviderKeys';

type Provider = OpenAIProviderConfig | ProviderKeyConfig;
export const providerCollections = {
  gemini: { field: 'geminiApiKeys', section: 'gemini-api-key' },
  interactions: { field: 'interactionsApiKeys', section: 'interactions-api-key' },
  codex: { field: 'codexApiKeys', section: 'codex-api-key' },
  claude: { field: 'claudeApiKeys', section: 'claude-api-key' },
  vertex: { field: 'vertexApiKeys', section: 'vertex-api-key' },
  xai: { field: 'xaiApiKeys', section: 'xai-api-key' },
  openai: { field: 'openaiCompatibility', section: 'openai-compatibility' },
} as const satisfies Record<
  string,
  { field: keyof Parameters<typeof applyProviderKeys>[1]; section: string }
>;
type ProviderCollection = (typeof providerCollections)[keyof typeof providerCollections];
export type ProviderPath = `/${ProviderCollection['section']}`;
type WireEntry = Record<string, unknown>;
type Request = { connection: ApiClientConnectionSnapshot; signal: AbortSignal };

export type ProviderSnapshot = {
  readonly path: ProviderPath;
  readonly connection: ApiClientConnectionSnapshot;
  readonly rows: Provider[];
  readonly raw: unknown[];
  readonly etag?: string;
};

export type ProviderWrite = Request & {
  readonly guard?: { readonly snapshot: ProviderSnapshot; readonly index: number | null };
};

export const staleProvider = () =>
  Object.assign(new Error('Provider collection changed'), { status: 412 });
const record = (value: unknown): value is WireEntry =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function wireList(data: unknown, section: string, field: string) {
  if (Array.isArray(data)) return data;
  if (!record(data)) return;
  const alias =
    field === 'openaiCompatibility' ? 'openAICompatibility' : field.replace(/Keys$/, 'Key');
  for (const name of [section, field, alias, 'items', 'data']) {
    if (!Object.prototype.hasOwnProperty.call(data, name)) continue;
    const value = data[name];
    return value === null && (name === section || name === field || name === alias) ? [] : value;
  }
}

// A pre-write read is independent of display caches and their in-flight
// requests. An endpoint fallback is safe only before any mutation.
export async function readProviderSnapshot(
  { section, field }: ProviderCollection,
  { connection, signal }: Request
): Promise<ProviderSnapshot> {
  const path = `/${section}` as const;
  const read = (url: ProviderPath | '/config') =>
    apiClient.requestRawAtConnection(connection, { url, method: 'GET', signal });
  let response;
  try {
    response = await read(path);
  } catch (err) {
    if (![404, 405].includes(Number((err as { status?: number })?.status))) throw err;
    assertNotAborted(signal);
    response = await read('/config');
  }
  assertNotAborted(signal);
  const { data, headers } = response;
  const tag = headers?.etag ?? headers?.ETag;
  const etag = strongConfigETag(headers ?? {});
  if (tag != null && !etag) throw staleProvider();
  if (record(data) && data['api-credential-management-supported'] === true) throw staleProvider();
  // Some servers encode a nil slice as an explicit null. A missing
  // collection is ambiguous and must never authorize an empty replacement.
  const raw = wireList(data, section, field);
  if (!Array.isArray(raw)) throw staleProvider();
  const config: Config = {};
  applyProviderKeys({ [section]: raw }, config);
  const rows = config[field];
  // Normal display readers skip malformed rows. A writer must not lose
  // them or address the next row by its old position.
  if (!rows || rows.length !== raw.length) throw staleProvider();
  return { path, rows, raw, etag, connection };
}

export function providerWriteOptions(request: ProviderWrite, path: string) {
  const snapshot = request.guard?.snapshot;
  if (snapshot && (snapshot.path !== path || snapshot.connection !== request.connection))
    throw staleProvider();
  assertNotAborted(request.signal);
  return {
    signal: request.signal,
    ...(snapshot?.etag ? { headers: { 'If-Match': snapshot.etag } } : {}),
  };
}

// Legacy PUT requires the whole collection. Reuse the latest sibling objects
// and apply only changed fields to the selected row.
export function replaceList<T extends Provider>(
  path: ProviderPath,
  rows: T[],
  encode: (value: T) => WireEntry,
  request?: ProviderWrite
) {
  if (!request)
    return apiClient.put(
      path,
      rows.map((row) => encode(row))
    );
  const options = providerWriteOptions(request, path);
  const guard = request.guard;
  if (!guard)
    return apiClient.putAtConnection(
      request.connection,
      path,
      rows.map((row) => encode(row)),
      options
    );
  const { snapshot, index } = guard;
  const raw = snapshot.raw.slice();
  if (index === null) {
    if (rows.length !== raw.length + 1) throw staleProvider();
    raw.push(encode(rows[rows.length - 1]));
  } else {
    if (rows.length !== raw.length || !snapshot.rows[index] || !rows[index]) throw staleProvider();
    const before = encode(snapshot.rows[index] as T);
    const next = encode(rows[index]);
    const previous = raw[index];
    const replacement = record(previous) ? { ...previous } : { ...before };
    for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
      if (JSON.stringify(before[key]) === JSON.stringify(next[key])) continue;
      // A legacy alias must not keep an old value when a field is cleared.
      if (key.includes('-')) {
        delete replacement[key.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())];
        delete replacement[key.replace(/-/g, '_')];
      }
      if (next[key] === undefined) delete replacement[key];
      else replacement[key] = next[key];
    }
    raw[index] = replacement;
  }
  return apiClient.putAtConnection(request.connection, path, raw, options);
}

export function removeProviderAtIndex(request: ProviderWrite) {
  const guard = request.guard;
  if (!guard || guard.index === null || !guard.snapshot.rows[guard.index]) throw staleProvider();
  const { snapshot, index } = guard;
  return apiClient.deleteAtConnection(
    request.connection,
    snapshot.path + '?index=' + index,
    providerWriteOptions(request, snapshot.path)
  );
}
