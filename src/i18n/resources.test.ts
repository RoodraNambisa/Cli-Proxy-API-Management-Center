import { expect, test } from 'vitest';

// Check raw resources. i18next's fallback language masks missing keys at runtime.
const locales = import.meta.glob<unknown>('./locales/*.json', { eager: true, import: 'default' });

function messages(tree: unknown, prefix = '', entries = new Map<string, string>()) {
  if (typeof tree === 'string') {
    const fields = Array.from(tree.matchAll(/{{\s*-?\s*([^{}\s,]+)/g), (m) => m[1]);
    entries.set(prefix, [...new Set(fields)].sort().join(','));
  } else if (tree !== null && typeof tree === 'object') {
    for (const [name, value] of Object.entries(tree)) {
      messages(value, prefix ? prefix + '.' + name : name, entries);
    }
  } else {
    throw new Error('Unexpected message at ' + prefix);
  }
  return entries;
}

const reference = messages(locales['./locales/en.json']);
for (const [path, data] of Object.entries(locales)) {
  test(path + ' has the same messages and interpolation fields as English', () => {
    const translated = messages(data);
    const keys = new Set([...reference.keys(), ...translated.keys()]);
    const mismatches = [...keys].filter((key) => reference.get(key) !== translated.get(key));
    expect(mismatches).toEqual([]);
  });
}
