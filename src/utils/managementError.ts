// Read only the management response status. Upstream statuses in a
// diagnostic payload describe a different request.
export function managementErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('status' in error)) return undefined;
  return typeof error.status === 'number' ? error.status : undefined;
}

export function isTaskUnavailable(error: unknown) {
  const status = managementErrorStatus(error);
  return status === 404 || status === 410;
}
