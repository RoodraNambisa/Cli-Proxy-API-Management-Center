export const IMAGE_REFILL_KEYS = [
  'n-aggregation-max-retries',
  'n-aggregation-return-partial',
] as const;
export function readImageRefillRetries(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 3)
    throw new Error('n-aggregation-max-retries must be an integer between 0 and 3');
  return value;
}
export function readImageReturnPartial(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new Error('n-aggregation-return-partial must be a boolean');
  return value;
}
