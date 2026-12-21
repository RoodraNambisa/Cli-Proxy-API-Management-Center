import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { matchesConnection } from './managementSession';
import { staleConnectionError } from './serverIdentity';

// Verify the owner before dispatching the next operation of a multi-step edit.
// A connection captured before initial identification can acquire its server ID.
export function isCurrentManagementConnection(connection: ApiClientConnectionSnapshot) {
  const active = apiClient.captureConnection();
  return (
    !apiClient.sessionSignal?.aborted &&
    matchesConnection(active, connection) &&
    (!connection.serverId || connection.serverId === active.serverId)
  );
}

export function assertCurrentManagementConnection(connection: ApiClientConnectionSnapshot) {
  if (!isCurrentManagementConnection(connection)) throw staleConnectionError();
}
