import i18n from 'i18next';

export const SERVER_ID_HEADER = 'X-CPA-SERVER-ID';
export const EXPECTED_SERVER_ID_HEADER = 'X-CPA-Expected-Server-ID';
export const SERVER_ID_MISMATCH = 'server_id_mismatch';

export type ServerIdentity = Readonly<{
  serverId: string | null;
  persistent: boolean | null;
  mismatch: boolean;
}>;

// Older implementations may have a manually assigned UUID of a different
// version. Accept only canonical, nonzero UUIDs, never arbitrary header text.
export function normalizeServerId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) &&
    id !== '00000000-0000-0000-0000-000000000000'
    ? id
    : null;
}

export function instanceMismatchError() {
  const fallback = 'The server instance changed. Save a copy of your draft before reconnecting.';
  return Object.assign(
    new Error(i18n.t('server_identity.changed', { defaultValue: fallback }) || fallback),
    { name: 'ApiError', code: SERVER_ID_MISMATCH, status: 409, data: { error: SERVER_ID_MISMATCH } }
  );
}

export function staleConnectionError() {
  return Object.assign(new Error('Management connection changed'), {
    name: 'AbortError',
    code: 'ERR_CANCELED',
  });
}

// Downloads keep their response type on HTTP errors. Read only small
// conflict bodies, without replacing the Blob exposed to the caller.
export async function readConflictBlob(blob: Blob): Promise<string | undefined> {
  if (blob.size > 4096) return;
  try {
    if (typeof blob.text === 'function') return await blob.text();
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = reader.onabort = () => resolve(undefined);
      reader.readAsText(blob);
    });
  } catch {
    return undefined;
  }
}

// YAML reads and exports can request a text or binary response. A proxy can
// also strip the identity header, leaving only the structured conflict body.
function isInstanceConflict(data: unknown): boolean {
  // The browser or an adapter can supply a buffer from another realm.
  if (Object.prototype.toString.call(data) === '[object ArrayBuffer]' || ArrayBuffer.isView(data)) {
    const bytes = data as ArrayBuffer | ArrayBufferView<ArrayBuffer>;
    if (bytes.byteLength > 4096) return false;
    try {
      data = new TextDecoder().decode(bytes);
    } catch {
      return false;
    }
  }
  if (typeof data === 'string' && data.length <= 4096) {
    try {
      data = JSON.parse(data);
    } catch {
      return false;
    }
  }
  if (!data || typeof data !== 'object') return false;
  const body = data as Record<string, unknown>;
  return body.error === SERVER_ID_MISMATCH || body.code === SERVER_ID_MISMATCH;
}

// A binding belongs to one login attempt. The first validated response pins
// it synchronously, so concurrent replies cannot silently replace the server.
export class ServerIdentityBinding {
  readonly streams = new AbortController();
  private state: ServerIdentity;

  constructor(expected?: string | null) {
    this.state = { serverId: normalizeServerId(expected), persistent: null, mismatch: false };
  }

  snapshot(): ServerIdentity {
    return { ...this.state };
  }

  assertUsable() {
    if (this.state.mismatch) throw instanceMismatchError();
  }

  observe(header: unknown, status: number, data: unknown, identityEndpoint: boolean) {
    this.assertUsable();
    const body = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    const reported = normalizeServerId(header);
    const fromBody =
      identityEndpoint && status === 200 ? normalizeServerId(body?.['server-id']) : null;
    const id = reported ?? fromBody;
    const previous = this.state;
    if (
      (id && previous.serverId && id !== previous.serverId) ||
      (reported && fromBody && reported !== fromBody) ||
      (status === 409 && isInstanceConflict(data))
    ) {
      this.state = { ...previous, mismatch: true };
      this.streams.abort();
      window.dispatchEvent(new Event('server-identity-mismatch'));
      throw instanceMismatchError();
    }
    // Older servers and some proxies omit the header. Absence never clears
    // an existing binding or turns an ordinary config conflict into a logout.
    if (!id || status === 401 || status === 403) return;
    const persistent =
      fromBody && typeof body?.persistent === 'boolean' ? body.persistent : previous.persistent;
    if (previous.serverId === id && previous.persistent === persistent) return;
    this.state = { serverId: id, persistent, mismatch: false };
    window.dispatchEvent(new CustomEvent('server-identity-update', { detail: this.snapshot() }));
  }
}
