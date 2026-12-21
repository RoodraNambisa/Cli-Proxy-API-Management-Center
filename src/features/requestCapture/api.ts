import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { useAuthStore, useConfigStore } from '@/stores';
import { assertNotAborted } from '@/services/api/requestSignal';
import type {
  Chunk,
  Command,
  Current,
  Directory,
  Query,
  RecordPage,
  Session,
  Start,
  Summary,
} from '@/domain/requestCapture/types';

const root = '/request-captures';
export const pageSize = 50;
export const chunkSize = 65536;
const exportTailBytes = 4096;

// The server appends the final member only after closing the content object.
// An HTTP 200 alone cannot distinguish an interrupted stream from a full export.
async function completeExport(blob: Blob) {
  if (!(blob instanceof Blob) || /html/i.test(blob.type)) return false;
  const tail = await blob.slice(-exportTailBytes).text();
  if (!/}[ \t\r\n]*,[ \t\r\n]*"complete"[ \t\r\n]*:[ \t\r\n]*true[ \t\r\n]*}[ \t\r\n]*$/.test(tail))
    return false;
  if (blob.size > exportTailBytes) return true;
  // For a small response the tail also contains the envelope. Reject a
  // nested marker in a truncated object or an unrelated JSON response.
  const data = JSON.parse(tail);
  return (
    data?.complete === true &&
    !!data.content &&
    typeof data.content === 'object' &&
    !Array.isArray(data.content)
  );
}

export function statusOf(error: unknown) {
  return Number((error as { status?: number } | null)?.status ?? 0);
}

function failure(status: number) {
  return Object.assign(new Error('Capture unavailable'), { status });
}

function segment(id: string) {
  if (!id || id === '.' || id === '..') throw failure(400);
  return encodeURIComponent(id);
}

function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// The connection signal lives for one authenticated browser session. Retain
// only the viewing capability and its scope across in-app navigation. Detail
// buffers and workers always belong to the mounted panel.
type Owner = {
  key: string;
  id?: string;
  start: Start;
  requestedAt: number;
  deadline: number;
  timer?: number;
};
type Lease = { owner?: Owner; revoke?: () => void; listeners: Set<() => void> };
const leases = new WeakMap<AbortSignal, Lease>();

function createCaptureAccess(lifetime?: AbortSignal) {
  let instance: string | undefined;
  const lease: Lease = (lifetime && leases.get(lifetime)) ?? { listeners: new Set() };
  if (lifetime) leases.set(lifetime, lease);

  function forget() {
    window.clearTimeout(lease.owner?.timer);
    lease.revoke?.();
    lease.owner = undefined;
  }

  // Only compare timestamps from the same clock. The local start request is
  // a conservative anchor, including when a lost POST is recovered later.
  function retainedUntil(owner: Owner, session: Session, end: number) {
    const elapsed = end - Date.parse(session.started_at);
    return owner.requestedAt + elapsed + session.retention_seconds * 1000;
  }

  function expire(owner: Owner) {
    if (lease.owner !== owner) return;
    forget();
    for (const notify of lease.listeners) notify();
  }

  // A background tab may resume networking before its timer runs.
  function checkExpiry() {
    const { owner } = lease;
    if (owner && Date.now() >= owner.deadline) {
      expire(owner);
      throw failure(410);
    }
  }

  function limitLifetime(owner: Owner, deadline: number) {
    if (deadline < owner.deadline) {
      window.clearTimeout(owner.timer);
      owner.deadline = deadline;
      owner.timer = window.setTimeout(() => expire(owner), deadline - Date.now());
    }
    checkExpiry();
  }

  function claim(start: Start, signal: AbortSignal) {
    assertNotAborted(signal);
    assertNotAborted(lifetime);
    forget();
    const requestedAt = Date.now();
    lease.owner = { key: newKey(), start, requestedAt, deadline: Infinity };
    limitLifetime(
      lease.owner,
      requestedAt + (start.duration_seconds + start.retention_seconds) * 1000
    );
    if (!lifetime) return;
    const revoke = () => {
      lease.revoke = undefined;
      lifetime.removeEventListener('abort', forget);
      unwatchAuth();
      unwatchConfig();
    };
    const unwatchAuth = useAuthStore.subscribe((v, previous) => {
      if (
        !v.isAuthenticated ||
        v.serverIdMismatch ||
        v.connectionGeneration !== previous.connectionGeneration ||
        v.managementKey !== previous.managementKey ||
        v.apiBase !== previous.apiBase ||
        v.managementAccessPath !== previous.managementAccessPath ||
        v.serverId !== previous.serverId
      )
        forget();
    });
    const unwatchConfig = useConfigStore.subscribe(({ config }) => {
      if (config?.runtimeRole === 'sentinel-solver') forget();
    });
    lease.revoke = revoke;
    lifetime.addEventListener('abort', forget, { once: true });
  }

  function options(signal: AbortSignal) {
    assertNotAborted(signal);
    assertNotAborted(lifetime);
    checkExpiry();
    return {
      signal,
      headers: lease.owner ? { 'X-CPA-Capture-Key': lease.owner.key } : undefined,
    };
  }

  // A second panel can take over while a read or a stop is in flight.
  function scopedRequest(signal: AbortSignal) {
    const config = options(signal);
    const expected = lease.owner;
    function validate() {
      assertNotAborted(signal);
      assertNotAborted(lifetime);
      if (lease.owner !== expected) throw new DOMException('Capture changed', 'AbortError');
      checkExpiry();
    }
    // A late 403 must not cause the panel to revoke a newer owner either.
    return { config, validate };
  }

  function accept(data: Current) {
    if (
      typeof data?.allowed !== 'boolean' ||
      (data.allowed && (!data.limits || !data.instance_id))
    ) {
      throw failure(405);
    }
    if (instance && data.instance_id !== instance) {
      forget();
      instance = undefined;
      throw failure(409);
    }
    instance = data.instance_id;
    const session = data.session;
    if (
      !data.allowed ||
      !session?.owned ||
      !lease.owner ||
      (lease.owner.id && lease.owner.id !== session.id)
    ) {
      forget();
      return { ...data, session: session ? { ...session, owned: false } : null };
    }
    lease.owner.id = session.id;
    const end = session.running ? session.expires_at : session.stopped_at;
    limitLifetime(
      lease.owner,
      end
        ? retainedUntil(lease.owner, session, Date.parse(end))
        : Date.now() + session.retention_seconds * 1000
    );
    return data;
  }

  function sessionPath(id: string) {
    if (!lease.owner || id !== lease.owner.id) throw failure(403);
    return `${root}/${segment(id)}`;
  }

  function assertReadable(id: string, signal: AbortSignal) {
    assertNotAborted(signal);
    assertNotAborted(lifetime);
    checkExpiry();
    // Losing ownership can race a resolved response before React runs cleanup.
    if (!lease.owner || lease.owner.id !== id) throw failure(403);
  }

  function recordPath(session: string, record: string) {
    return `${sessionPath(session)}/records/${segment(record)}`;
  }

  const controls = {
    forget,
    onExpire(notify: () => void) {
      lease.listeners.add(notify);
      return () => {
        lease.listeners.delete(notify);
      };
    },
    recordDeadline(session: Session, record: Summary) {
      const { owner } = lease;
      if (!owner || owner.id !== session.id) return;
      // A completed single capture shares the session's exact stop deadline.
      if (!session.running && session.mode === 'next' && session.stopped_at) return;
      if (record.state === 'pending' || record.state === 'streaming') return;
      const end = Date.parse(record.started_at) + record.duration_ms;
      const deadline = retainedUntil(owner, session, end);
      return deadline < owner.deadline ? deadline : undefined;
    },
    settings: () => lease.owner?.start,
    pendingStart: () => !!lease.owner && lease.owner.id === undefined,
  };
  return {
    controls,
    claim,
    scopedRequest,
    accept,
    assertReadable,
    recordPath,
    sessionPath,
    isOwnerKey: (value: string) => value === lease.owner?.key,
  };
}

export function createCaptureApi(connection: ApiClientConnectionSnapshot, lifetime?: AbortSignal) {
  const {
    controls,
    claim,
    scopedRequest,
    accept,
    assertReadable,
    recordPath,
    sessionPath,
    isOwnerKey,
  } = createCaptureAccess(lifetime);
  return {
    connection,
    ...controls,
    async current(signal: AbortSignal) {
      const { config, validate } = scopedRequest(signal);
      const data = await apiClient
        .getAtConnection<Current>(connection, root + '/current', config)
        .finally(validate);
      return accept(data);
    },
    async start(start: Start, signal: AbortSignal) {
      // A lost POST response may still have created the session. Reconcile via /current.
      claim(start, signal);
      const { config, validate } = scopedRequest(signal);
      const data = await apiClient
        .postAtConnection<Current>(connection, root, start, config)
        .finally(validate);
      return accept(data);
    },
    async change(session: Session, command: Command, signal: AbortSignal) {
      const { config, validate } = scopedRequest(signal);
      if (!session.owned && command === 'destroy') {
        const result = await apiClient
          .deleteAtConnection<Current>(connection, `${root}/${segment(session.id)}`, {
            ...config,
            params: { confirm: 'destroy' },
          })
          .finally(validate);
        return result;
      }
      const path = sessionPath(session.id);
      if (command === 'stop') {
        const data = await apiClient
          .postAtConnection<Current>(connection, path + '/stop', undefined, config)
          .finally(validate);
        if (data) return accept(data);
        return;
      }
      await apiClient
        .deleteAtConnection(connection, command === 'clear' ? path + '/records' : path, config)
        .finally(validate);
      if (command === 'destroy') controls.forget();
    },
    async list(session: string, query: Query, signal: AbortSignal) {
      if (
        query.requestId &&
        (isOwnerKey(query.requestId) || query.requestId === connection.managementKey)
      )
        throw failure(400);
      const params = {
        limit: pageSize,
        offset: query.offset,
        ...(query.requestId ? { request_id: query.requestId } : {}),
        ...(query.failed ? { failed: true } : {}),
      };
      const { config, validate } = scopedRequest(signal);
      const data = await apiClient
        .getAtConnection<RecordPage>(connection, sessionPath(session) + '/records', {
          ...config,
          params,
        })
        .finally(validate);
      assertReadable(session, signal);
      if (!data || (data.items != null && !Array.isArray(data.items))) throw failure(502);
      return { ...data, items: data.items ?? [] };
    },
    async directory(session: string, id: string, signal: AbortSignal): Promise<Directory> {
      const { config, validate } = scopedRequest(signal);
      const data = await apiClient
        .getAtConnection<Directory>(connection, recordPath(session, id), config)
        .finally(validate);
      assertReadable(session, signal);
      if (data?.record?.id !== id) throw failure(410);
      return {
        record: data.record,
        attempts: data.attempts ?? [],
        parts: data.parts ?? [],
        events: data.events ?? [],
      };
    },
    async part(session: string, id: string, part: string, offset: number, signal: AbortSignal) {
      const { config, validate } = scopedRequest(signal);
      const data = await apiClient
        .getAtConnection<Chunk>(connection, `${recordPath(session, id)}/parts/${segment(part)}`, {
          ...config,
          params: { offset, limit: chunkSize },
        })
        .finally(validate);
      assertReadable(session, signal);
      if (typeof data?.text !== 'string' || data.text.length > chunkSize) throw failure(502);
      return data;
    },
    async export(session: string, id: string, signal: AbortSignal) {
      const { config, validate } = scopedRequest(signal);
      const blob = await apiClient
        .getAtConnection<Blob>(connection, recordPath(session, id) + '/export', {
          ...config,
          responseType: 'blob',
          // Large exports use the detail viewer's independent cancellation signal.
          timeout: 0,
        })
        .finally(validate);
      assertReadable(session, signal);
      if (!(await completeExport(blob))) throw failure(502);
      assertReadable(session, signal);
      return blob;
    },
  };
}

export type CaptureApi = ReturnType<typeof createCaptureApi>;
