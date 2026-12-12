import { isMap, isAlias, isScalar, parseDocument, visit, type Scalar, type Alias } from 'yaml';
import i18n from 'i18next';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export type YamlDocument = ReturnType<typeof parseDocument>;
export type YamlPath = string[];

export function requireSettingsRoot(doc: YamlDocument) {
  const root = doc.contents;
  if (root == null || isMap(root) || (isScalar(root) && root.value === null && !root.source))
    return;
  throw new Error(i18n.t('settings_hub.invalid_document') || 'The YAML root must be a mapping');
}

// YAML setIn may update an anchored scalar in place. Keep its aliases bound
// to the value that was displayed before editing, even within the same group.
export function preserveScalarAliases(doc: YamlDocument) {
  const references = new Map<Alias, { target: Scalar; original: Scalar }>();
  visit(doc, {
    Alias(_, alias) {
      const target = alias.resolve(doc);
      if (isScalar(target)) references.set(alias, { target, original: target.clone() as Scalar });
    },
  });
  return () => {
    if (!references.size) return;
    visit(doc, {
      Alias(_, alias) {
        const ref = references.get(alias);
        if (
          !ref ||
          (Object.is(ref.target.value, ref.original.value) && alias.resolve(doc) === ref.target)
        )
          return;
        const value = ref.original;
        delete value.anchor;
        value.comment = alias.comment;
        value.commentBefore = alias.commentBefore;
        value.spaceBefore = alias.spaceBefore;
        return value;
      },
    });
  };
}

export function docHas(doc: YamlDocument, path: YamlPath): boolean {
  return doc.hasIn(path);
}

export function ensureMapInDoc(doc: YamlDocument, path: YamlPath): void {
  const existing = doc.getIn(path, true);
  if (isMap(existing)) {
    if (existing.anchor) detachErrorRuleAliases(doc, existing);
    return;
  }
  // Materialize the effective map before changing one of its children. A
  // shallow replacement with {} would discard every other inherited field.
  let inherited: unknown;
  if (
    isAlias(existing) ||
    (existing === undefined && (doc.hasIn(['<<']) || doc.hasIn([...path.slice(0, -1), '<<'])))
  ) {
    inherited = readMergedYamlField(doc, [path[0]]);
    for (const key of path.slice(1)) inherited = asRecord(inherited)?.[key];
  }
  doc.setIn(path, doc.createNode(asRecord(inherited) ?? {}));
}

export function deleteIfMapEmpty(doc: YamlDocument, path: YamlPath): void {
  const value = doc.getIn(path, true);
  if (!isMap(value) || value.items.length) return;
  doc.deleteIn(path);
  if (!doc.hasIn([...path.slice(0, -1), '<<'])) return;
  // Shadow a merged group only when removing it would actually restore settings.
  let inherited = readMergedYamlField(doc, [path[0]]);
  for (const key of path.slice(1)) inherited = asRecord(inherited)?.[key];
  if (asRecord(inherited)) doc.setIn(path, null);
}

export function setBooleanInDoc(doc: YamlDocument, path: YamlPath, value: boolean): void {
  if (value || doc.hasIn([...path.slice(0, -1), '<<'])) {
    doc.setIn(path, value);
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
  if (docHas(doc, path) || doc.hasIn([...path.slice(0, -1), '<<'])) {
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
