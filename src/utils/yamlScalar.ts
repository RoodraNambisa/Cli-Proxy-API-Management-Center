import { isAlias, isMap, isScalar, isSeq, type Document } from 'yaml';

// The server resolves aliases in keys as well as values. YAMLMap.get only handles
// literal keys. Check direct entries first, then merged mappings in source order.
function policyField(doc: Document, root: unknown, name: string): unknown {
  const resolve = (node: unknown) => (isAlias(node) ? node.resolve(doc) : node);
  const pending = [root];
  const seen = new Set<unknown>();
  while (pending.length) {
    const map = resolve(pending.pop());
    if (!isMap(map) || seen.has(map)) continue;
    seen.add(map);
    for (const { key, value } of map.items) {
      const field = resolve(key);
      if (!isScalar(field)) continue;
      const text =
        field.tag === 'tag:yaml.org,2002:binary' && ArrayBuffer.isView(field.value)
          ? new TextDecoder().decode(field.value)
          : field.value;
      if (text === name) return resolve(value);
      if (
        isScalar(key) &&
        key.source === '<<' &&
        (key.tag ? key.tag === 'tag:yaml.org,2002:merge' : key.type === 'PLAIN')
      ) {
        const source = resolve(value);
        if (isSeq(source)) {
          for (let i = source.items.length - 1; i >= 0; i--) pending.push(source.items[i]);
        } else pending.push(source);
      }
    }
  }
}

export function effectiveYamlNode(doc: Document, path: string) {
  let node: unknown = doc.contents;
  for (const key of path.split('.')) {
    node = policyField(doc, node, key);
    if (node === undefined) break;
  }
  return node;
}

export function scalarSource(node: unknown, type: 'int' | 'bool') {
  if (!isScalar(node)) return undefined;
  if (node.tag ? node.tag !== 'tag:yaml.org,2002:' + type : node.type !== 'PLAIN') return undefined;
  return node.source;
}

// yaml.v3 resolves grouped digits and legacy octal integers even without a 1.1 directive.
// A JS number alone cannot distinguish an integer from 1.0, 1e2 or an explicit !!float.
export function readYamlInteger(doc: Document, path: string) {
  const node = effectiveYamlNode(doc, path);
  if (node === undefined) return undefined;
  const raw = scalarSource(node, 'int');
  if (!raw || !/^[+-]?\d/.test(raw)) return null;
  const digits = raw.replace(/^[+-]/, '').replace(/_/g, '');
  if (!/^(?:0|[1-9]\d*|0[0-7]+|0o[0-7]+|0b[01]+|0x[\da-f]+)$/i.test(digits)) return null;
  const magnitude = /^0[0-7]+$/.test(digits) ? parseInt(digits, 8) : Number(digits);
  return raw.startsWith('-') ? -magnitude : magnitude;
}
