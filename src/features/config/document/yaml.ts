import { isMap, parseDocument } from 'yaml';

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export type YamlDocument = ReturnType<typeof parseDocument>;
export type YamlPath = string[];

export function docHas(doc: YamlDocument, path: YamlPath): boolean {
  return doc.hasIn(path);
}

export function ensureMapInDoc(doc: YamlDocument, path: YamlPath): void {
  const existing = doc.getIn(path, true);
  if (isMap(existing)) return;
  // Use a YAML node here; plain objects are not treated as collections by subsequent `setIn`.
  doc.setIn(path, doc.createNode({}));
}

export function deleteIfMapEmpty(doc: YamlDocument, path: YamlPath): void {
  const value = doc.getIn(path, true);
  if (!isMap(value)) return;
  if (value.items.length === 0) doc.deleteIn(path);
}

export function setBooleanInDoc(doc: YamlDocument, path: YamlPath, value: boolean): void {
  if (value) {
    doc.setIn(path, true);
    return;
  }
  if (docHas(doc, path)) doc.setIn(path, false);
}

export function setStringInDoc(doc: YamlDocument, path: YamlPath, value: unknown): void {
  const safe = typeof value === 'string' ? value : '';
  const trimmed = safe.trim();
  if (trimmed !== '') {
    doc.setIn(path, safe);
    return;
  }
  // Preserve existing empty-string keys to avoid dropping template blocks/comments.
  // Only keep the key when it already exists in the YAML.
  if (docHas(doc, path)) {
    doc.setIn(path, '');
  }
}

export function parseBooleanValue(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'n', 'off'].includes(normalized)) return false;
  }
  return false;
}

export function setIntFromStringInDoc(doc: YamlDocument, path: YamlPath, value: unknown): void {
  const safe = typeof value === 'string' ? value : '';
  const trimmed = safe.trim();
  if (trimmed === '') {
    if (docHas(doc, path)) doc.deleteIn(path);
    return;
  }

  if (!/^-?\d+$/.test(trimmed)) {
    return;
  }

  const parsed = Number(trimmed);
  if (Number.isFinite(parsed)) {
    doc.setIn(path, parsed);
    return;
  }
}

export function setNumberFromStringInDoc(doc: YamlDocument, path: YamlPath, value: unknown): void {
  const safe = typeof value === 'string' ? value : '';
  const trimmed = safe.trim();
  if (trimmed === '') {
    if (docHas(doc, path)) doc.deleteIn(path);
    return;
  }

  const parsed = Number(trimmed);
  if (Number.isFinite(parsed)) doc.setIn(path, parsed);
}

export function parseIntegerList(raw: unknown): string {
  if (!Array.isArray(raw)) return '';

  return raw
    .reduce<string[]>((result, item) => {
      if (typeof item === 'number' && Number.isFinite(item) && Number.isInteger(item)) {
        result.push(String(item));
        return result;
      }

      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (/^-?\d+$/.test(trimmed)) {
          result.push(trimmed);
        }
      }

      return result;
    }, [])
    .join(', ');
}

export function parseIntegerListText(value: string): { values: number[]; valid: boolean } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { values: [], valid: true };
  }

  const items = value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (items.length === 0) {
    return { values: [], valid: false };
  }

  const seen = new Set<string>();
  const values: number[] = [];
  for (const item of items) {
    if (!/^-?\d+$/.test(item)) {
      return { values: [], valid: false };
    }

    if (seen.has(item)) {
      continue;
    }

    seen.add(item);
    values.push(Number(item));
  }

  return { values, valid: true };
}

export function setIntListFromTextInDoc(
  doc: YamlDocument,
  path: YamlPath,
  value: unknown,
  options: { preserveEmpty?: boolean } = {}
): void {
  const safe = typeof value === 'string' ? value : '';
  const { values, valid } = parseIntegerListText(safe);
  if (!valid) {
    return;
  }

  if (values.length === 0) {
    if (options.preserveEmpty) {
      doc.setIn(path, []);
      return;
    }
    if (docHas(doc, path)) doc.deleteIn(path);
    return;
  }

  doc.setIn(path, values);
}

export function parseStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];

  return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
}

export function parseIntegerStringList(raw: unknown): string[] {
  if (raw === undefined) return [];
  const values = Array.isArray(raw) ? raw : [raw];
  return values.map((item) => String(item ?? '').trim());
}

export function normalizeStringListItems(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function setStringListInDoc(
  doc: YamlDocument,
  path: YamlPath,
  value: unknown,
  options: { preserveEmpty?: boolean } = {}
): void {
  const items = Array.isArray(value)
    ? normalizeStringListItems(value.map((item) => String(item ?? '')))
    : [];
  if (items.length > 0) {
    doc.setIn(path, items);
    return;
  }
  if (options.preserveEmpty || docHas(doc, path)) {
    doc.setIn(path, []);
  }
}

export function parsePositiveIntegerString(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseHttpStatusCodeString(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 100 && parsed <= 599 ? parsed : null;
}

export function areStringArraysEqual(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

export function parseIntegerString(value: string): number | null {
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function parseNonNegativeIntegerString(value: string): number | null {
  const parsed = parseIntegerString(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

export function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}
