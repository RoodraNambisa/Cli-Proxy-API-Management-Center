// A stable, non-secret identifier for resources owned by a single login.
export const managementConnectionKey = (state: {
  apiBase: string;
  managementAccessPath?: string;
  connectionGeneration?: number;
}) => JSON.stringify([state.apiBase, state.managementAccessPath, state.connectionGeneration ?? 0]);
