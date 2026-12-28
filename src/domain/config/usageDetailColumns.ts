// Count all IDs, including those understood only by another panel version.
export const maxUsageDetailColumns = 128;

export function sharedColumnLimit(advertised: unknown): number {
  return typeof advertised === 'number' && Number.isSafeInteger(advertised) && advertised > 0
    ? Math.min(advertised, maxUsageDetailColumns)
    : 64;
}

export function validUsageDetailColumns(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxUsageDetailColumns &&
    value.every((id) => typeof id === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(id)) &&
    new Set(value).size === value.length
  );
}
