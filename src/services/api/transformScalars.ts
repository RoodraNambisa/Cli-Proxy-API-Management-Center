export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const normalizeBoolean = (value: unknown): boolean | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(trimmed)) return true;
    if (['false', '0', 'no', 'n', 'off'].includes(trimmed)) return false;
  }
  return Boolean(value);
};

export const normalizeNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
};

export const normalizeString = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return undefined;
  return String(value);
};

export const normalizeStringArray = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized: string[] = [];
  for (const item of value) {
    const text = String(item ?? '').trim();
    if (text) normalized.push(text);
  }
  return normalized;
};

export const normalizeIntegerArray = (value: unknown): number[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const normalized: number[] = [];
  for (const item of value) {
    const parsed = normalizeNumber(item);
    if (parsed !== undefined && Number.isInteger(parsed)) normalized.push(parsed);
  }
  return normalized;
};

// Some API fields explicitly use null to clear an inherited value. For these
// fields only, the presence of the canonical key takes priority over its alias.
export function preferredField(record: Record<string, unknown> | null, key: string, alias: string) {
  return record && Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : record?.[alias];
}
