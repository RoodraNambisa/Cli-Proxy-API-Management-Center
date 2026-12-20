import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { staleConnectionError } from './serverIdentity';

// Verify the owner before dispatching the next operation of a multi-step edit.
// A connection captured before initial identification can acquire its server ID.
export function isCurrentManagementConnection(connection: ApiClientConnectionSnapshot) {
  const active = apiClient.captureConnection();
  return (
    active.apiBase === connection.apiBase &&
    active.managementKey === connection.managementKey &&
    (connection.generation === undefined || connection.generation === active.generation) &&
    (!connection.serverId || connection.serverId === active.serverId)
  );
}

export function assertCurrentManagementConnection(connection: ApiClientConnectionSnapshot) {
  if (!isCurrentManagementConnection(connection)) throw staleConnectionError();
}
