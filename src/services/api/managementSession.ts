import type { ApiClientConfig } from '@/types';
import { computeApiUrl } from '@/utils/connection';
import {
  ServerIdentityBinding,
  instanceMismatchError,
  normalizeServerId,
  staleConnectionError,
} from './serverIdentity';

export type ApiClientConnectionSnapshot = Readonly<{
  apiBase: string;
  managementKey: string;
  timeout: number;
  generation?: number;
  serverId?: string;
}>;

// The optional generation preserves independent SDK snapshots. Managed
// connections use the same owner for all transports and local jobs.
export function matchesConnection(
  active: Pick<ApiClientConnectionSnapshot, 'apiBase' | 'managementKey' | 'generation'>,
  requested: ApiClientConnectionSnapshot
) {
  return (
    requested.apiBase === active.apiBase &&
    requested.managementKey === active.managementKey &&
    (requested.generation === undefined || requested.generation === active.generation)
  );
}

// One instance per API client. A new login at the same address is a new
// owner. Keep only the non-secret abort signal in external work queues.
export class ManagementSession {
  private active = { apiBase: '', managementKey: '', generation: 0 };
  private identity = new ServerIdentityBinding();
  private disconnected = false;

  configure(
    config: ApiClientConfig,
    session?: { expectedServerId?: string | null },
    disconnect = false
  ) {
    const apiBase = computeApiUrl(config.apiBase, config.managementAccessPath);
    const key = config.managementKey;
    if (
      session ||
      apiBase !== this.active.apiBase ||
      key !== this.active.managementKey ||
      disconnect !== this.disconnected
    ) {
      const previous = this.identity;
      this.active = { apiBase, managementKey: key, generation: this.active.generation + 1 };
      this.identity = new ServerIdentityBinding(session?.expectedServerId);
      this.disconnected = disconnect;
      // Abort callbacks run synchronously and may inspect the current owner.
      if (disconnect) this.identity.streams.abort();
      previous.streams.abort();
    }
  }

  get signal() {
    return this.identity.streams.signal;
  }
  get generation() {
    return this.active.generation;
  }
  serverIdentity() {
    return this.identity.snapshot();
  }

  capture(timeout: number): ApiClientConnectionSnapshot {
    return { ...this.active, serverId: this.serverIdentity().serverId ?? undefined, timeout };
  }

  matches(connection: ApiClientConnectionSnapshot) {
    return matchesConnection(this.active, connection);
  }

  // A retired credential cannot authorize a queued request, even across an
  // A -> B -> A switch. Preserve independent, legacy unbound task handles.
  private checkConnection(connection: ApiClientConnectionSnapshot) {
    if (this.disconnected) throw staleConnectionError();
    if (!this.matches(connection)) {
      if (
        connection.apiBase === this.active.apiBase ||
        (connection.generation !== undefined && (connection.managementKey || connection.serverId))
      ) {
        throw staleConnectionError();
      }
      return false;
    }
    this.identity.assertUsable();
    if (connection.serverId && this.serverIdentity().serverId !== connection.serverId) {
      throw staleConnectionError();
    }
    return true;
  }

  expectedServerId(connection: ApiClientConnectionSnapshot) {
    return this.checkConnection(connection)
      ? this.serverIdentity().serverId
      : normalizeServerId(connection.serverId);
  }

  streamSignal(connection: ApiClientConnectionSnapshot): AbortSignal | undefined {
    return this.checkConnection(connection) ? this.identity.streams.signal : undefined;
  }

  verifyResponse(
    connection: ApiClientConnectionSnapshot,
    header: string | null,
    status: number,
    data?: unknown,
    url?: string
  ) {
    if (!this.checkConnection(connection)) {
      const id = normalizeServerId(header);
      if (id && connection.serverId && id !== connection.serverId) throw instanceMismatchError();
      return false;
    }
    const identityEndpoint = url?.split(/[?#]/, 1)[0] === '/server/server-id';
    this.identity.observe(header, status, data, identityEndpoint);
    return true;
  }
}
