import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { assertCurrentManagementConnection } from './connection';
import { staleConnectionError } from './serverIdentity';
import type { ManagementTaskRef } from './taskAdapter';

// Handles may be held by a view after logout. A managed handle only needs
// its generation and public settings. Legacy independent clients have no
// session owner and must continue to supply their original snapshot.
type Origin =
  | { generation: number; timeout: number; serverId?: string }
  | { external: ApiClientConnectionSnapshot };

const origins = new WeakMap<ManagementTaskRef, Origin>();

export function assertTaskConnection(connection: ApiClientConnectionSnapshot) {
  if (connection.generation !== undefined) assertCurrentManagementConnection(connection);
}

export function bindTaskOrigin(task: ManagementTaskRef, scope: ApiClientConnectionSnapshot) {
  assertTaskConnection(scope);
  const { generation, timeout, serverId } = scope;
  origins.set(
    task,
    generation === undefined ? { external: scope } : { generation, timeout, serverId }
  );
}

export function taskOrigin(task: ManagementTaskRef, connection?: ApiClientConnectionSnapshot) {
  const saved = origins.get(task);
  if (!saved) {
    const first = connection ?? apiClient.captureConnection();
    bindTaskOrigin(task, first);
    return first;
  }
  if ('external' in saved) {
    const original = saved.external;
    if (
      connection &&
      (connection.apiBase !== original.apiBase ||
        connection.managementKey !== original.managementKey ||
        connection.serverId !== original.serverId ||
        connection.generation !== undefined)
    )
      throw staleConnectionError();
    return connection ?? original;
  }
  const current = connection ?? apiClient.captureConnection();
  if (
    current.generation !== saved.generation ||
    (saved.serverId && current.serverId !== saved.serverId)
  )
    throw staleConnectionError();
  assertTaskConnection(current);
  return !connection && current.timeout !== saved.timeout
    ? { ...current, timeout: saved.timeout }
    : current;
}
