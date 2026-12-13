import { isAlias, isMap, isScalar, isSeq, type Node } from 'yaml';
import { visitYamlDocuments } from '@/features/config/document/stream';

const fieldName = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[_. ]+/g, '-');

const secretField =
  /(?:^|-)(?:api-?keys?|api-key-entries|secret(?:-key)?|(?:private|access|auth|admin|management|signing|session)-key|password|passwd|passphrase|token|authorization|credential|session-id)$/;
const keyCollection = /(?:^|-)(?:api-?keys?|api-key-entries|api-key-groups|credentials?)$/;
const headerField = /(?:^|-)(?:headers?|header-defaults)$/;
const secretHeader =
  /(?:^|-)(?:auth|authorization|key|apikey|token|secret|signature|session|cookie)$/;

function isSensitive(field: string, parent: string) {
  return (
    secretField.test(field) ||
    /^(?:tokens|credentials|cookies?|set-cookie|session-cookie|bearer|proxy-auth)$/.test(field) ||
    ((parent === 'remote-management' || parent === 'sentinel-solver') && field === 'access-path') ||
    (parent === 'ice-servers' && field === 'username') ||
    ((keyCollection.test(parent) || secretField.test(parent)) && /^(?:key|value)$/.test(field)) ||
    (headerField.test(parent) && secretHeader.test(field))
  );
}

type Mask = (value: string) => string;

// Preserve the destination and other non-sensitive URL parameters.
function maskUrl(value: string, mask: Mask) {
  return value
    .replace(/\/\/([^/?#\s\u0085]+)@/g, (_, userInfo) => `//${mask(userInfo)}@`)
    .replace(/([?&])([\w.-]+)=([^&#\s\u0085"']+)/g, (match, sep, key, content) =>
      isSensitive(fieldName(key), '') || /^(?:key|auth|signature)$/i.test(key)
        ? `${sep}${key}=${mask(content)}`
        : match
    );
}

type CommentOwner = {
  indent: number;
  field: string;
  sensitive: boolean;
  commented: boolean;
};

const commentEntry = /^["']?([\w.-]+)["']?[ \t]*:(?:[ \t]+|$)(.*)$/;

function sensitiveComment(field: string, parent: string, value: string) {
  // A disabled setting may be shown without its original parent.
  if (isSensitive(field, parent) || field === 'access-path') return true;
  if (field.startsWith('x-') && secretHeader.test(field)) return true;
  if (field === 'value' && headerField.test(parent)) return true;

  // Keep ambiguous flow mappings together. An inner key can belong to a
  // management, credential or header section anywhere inside the mapping.
  if (value.startsWith('{') || value.startsWith('[')) {
    if (headerField.test(field) || keyCollection.test(field)) return true;
    for (const [, key] of value.matchAll(/[{,]\s*["']?([\w.-]+)["']?\s*:/g)) {
      const name = fieldName(key);
      if (isSensitive(name, '') || name === 'access-path' || headerField.test(name)) return true;
    }
  }
  if (!headerField.test(field)) return false;
  const header = value.match(/^["']?([\w-]+)\s*[:=]/)?.[1];
  return header ? secretHeader.test(fieldName(header)) : /^[|>]/.test(value);
}

// Scan once, treating the leading "# " as transparent to YAML indentation.
// Keep live owners so a disabled child of an enabled setting is protected too.
function maskComments(source: string, mask: Mask) {
  if (!source.includes('#')) return source;
  const owners: CommentOwner[] = [];
  let scalar: { indent: number; block: boolean } | undefined;

  function visit(text: string, indent: number, kind: 'live' | 'disabled' | 'inline') {
    if (!text) return text;
    const inner = text.replace(/^(?:#[ \t]*)+/, '');
    const dash = inner.match(/^-(?:[ \t]+|$)/)?.[0] ?? '';
    const body = inner.slice(dash.length);
    const entry = body.match(commentEntry);
    const value = entry ? entry[2] : body;
    const opens = !value || value.startsWith('#');

    if (kind === 'disabled') {
      // Block contents can look exactly like settings. For broken indentation
      // keep masking until there is a recognizable sibling.
      if (scalar && (indent > scalar.indent || (scalar.block && !entry))) return mask(text);
      if (!entry && !dash) return text;
      // A second comment marker makes headings like "#   # Next:" prose.
      if (inner !== text && opens && entry && !sensitiveComment(fieldName(entry[1]), '', value))
        return text;
    }
    if (kind !== 'inline') {
      scalar = undefined;
      // A note such as "# Note: example" must not detach later list items.
      if (kind === 'live' || opens || dash) {
        while (owners.length) {
          const owner = owners[owners.length - 1];
          if (owner.indent < indent || (dash && owner.indent === indent)) break;
          owners.pop();
        }
      }
    }

    if (kind === 'live' && !(entry && opens)) return text;
    const parent = kind === 'inline' ? undefined : owners[owners.length - 1];
    const field = entry ? fieldName(entry[1]) : (parent?.field ?? '');
    const sensitive =
      (!entry && parent?.sensitive) || sensitiveComment(field, parent?.field ?? '', value);
    const keyIndent = indent + (entry ? dash.length : 0);
    if (opens && entry && kind !== 'inline') {
      owners.push({ indent: keyIndent, field, sensitive, commented: kind === 'disabled' });
    }
    if (kind === 'live' || !sensitive) return text;
    const block = /^[|>]/.test(value);
    if (kind === 'disabled' && (!opens || !keyCollection.test(field))) {
      scalar = { indent: keyIndent, block };
    }
    if (opens || /^[|>][+\d-]*[ \t]*$/.test(value)) return text;
    return text.slice(0, -value.length) + mask(value);
  }

  // Match the same physical breaks as the parser, including NEL (which
  // JavaScript's multiline anchors do not recognize).
  return source.replace(
    /(^|[\r\n\u0085\u2028\u2029])(\uFEFF?[ \t]*)([^\s\u0085][^\r\n\u0085\u2028\u2029]*)/g,
    (line, eol: string, leading: string, content: string) => {
      const marker = content.match(/^#[ \t]?([ \t]*)/);
      if (marker) {
        const indent = leading.length + marker[1].length;
        return (
          eol + leading + marker[0] + visit(content.slice(marker[0].length), indent, 'disabled')
        );
      }

      while (owners[owners.length - 1]?.commented) owners.pop();
      visit(content, leading.length, 'live');
      return line.replace(
        /([ \t]#[ \t]*)(.*)$/,
        (_: string, prefix: string, text: string) => prefix + visit(text, 0, 'inline')
      );
    }
  );
}

function maskYaml(source: string, mask: Mask) {
  const replacements = new Map<number, { end: number; text: string }>();
  visitYamlDocuments(source, 0, (doc, aliases) => {
    const aliasContexts = new Map<Node, Set<string>>();

    // Keep the owning field across sequences. In a provider mapping, classify
    // each child separately so that model names, priorities and URLs stay visible.
    function walk(node: unknown, field = '', parent = '') {
      if (isAlias(node)) {
        const target = aliases.get(node);
        if (!target) throw new Error('Invalid YAML alias');
        // Visit an anchor once per use context, even if it first appeared as
        // public data. Repeated or recursive references must stay bounded.
        const context = `${parent}\0${field}`;
        const seen = aliasContexts.get(target) ?? new Set<string>();
        if (seen.has(context)) return;
        seen.add(context);
        aliasContexts.set(target, seen);
        walk(target, field, parent);
      } else if (isSeq(node)) {
        node.items.forEach((item) => walk(item, field, parent));
      } else if (isMap(node)) {
        const label =
          headerField.test(field) && node.has('value')
            ? (node.get('name', true) ?? node.get('key', true))
            : null;
        const resolved = isAlias(label) ? aliases.get(label) : label;
        const header = isScalar(resolved) ? resolved.value : null;
        for (const pair of node.items) {
          const key = isAlias(pair.key) ? aliases.get(pair.key) : pair.key;
          if (!isScalar(key)) throw new Error('Invalid YAML field');
          const child = fieldName(String(key.value));
          if (child === '<<' || (key.source === '<<' && typeof key.value === 'symbol')) {
            // A merged header or management field inherits the use-site context.
            walk(pair.value, field, parent);
            continue;
          }
          if (typeof header === 'string' && child === 'key') continue;
          walk(
            pair.value,
            child === 'value' && typeof header === 'string' ? fieldName(header) : child,
            field
          );
        }
      } else if (isScalar(node) && node.range && node.value !== null && node.source) {
        const [start, end] = node.range;
        const raw = source.slice(start, end);
        const inlineHeader =
          headerField.test(field) &&
          node.source.split('\n').some((part) => {
            const name = part.match(/^\s*([\w-]+)\s*[:=]/)?.[1];
            return name && secretHeader.test(fieldName(name));
          });
        const bareProxy =
          /^(?:proxy|proxy-url|url)$/.test(field) && /^[^/\s]+:[^/\s]*@/.test(node.source);
        const escapedUrl = !raw.includes(node.source) && maskUrl(node.source, mask) !== node.source;
        if (isSensitive(field, parent) || inlineHeader || bareProxy || escapedUrl) {
          const label = mask(node.source);
          replacements.set(start, {
            end,
            text: raw.replace(/[^\s\u0085][^\r\n\u0085\u2028\u2029]*/g, label),
          });
        }
      }
    }
    walk(doc.contents);
  });

  // Apply ranges to the original text without serializing the YAML. Every
  // newline survives, including those inside block and quoted scalars.
  const parts: string[] = [];
  let offset = 0;
  for (const [start, { end, text }] of [...replacements].sort(([a], [b]) => a - b)) {
    parts.push(source.slice(offset, start), text);
    offset = end;
  }
  parts.push(source.slice(offset));
  return maskComments(maskUrl(parts.join(''), mask), mask);
}

// A number is local to this preview and shared by both sides of the diff.
// Never expose a prefix, length, hash or other fragment of the original value.
export function configDiffPrivacy(original: string, modified: string) {
  const ids = new Map<string, number>();
  const mask = (value: string) => {
    if (!ids.has(value)) ids.set(value, ids.size + 1);
    return `••••[${ids.get(value)}]`;
  };

  function maskedLines(source: string) {
    let display: string;
    try {
      display = maskYaml(source, mask);
    } catch {
      // When parsing fails, no line can safely be assumed to be public.
      display = source.replace(/[^\s\u0085][^\r\n\u0085\u2028\u2029]*/g, mask);
    }
    const lines = new Map<number, string>();
    const raw = source.split('\n');
    display.split('\n').forEach((line, index) => {
      if (line !== raw[index]) lines.set(index + 1, line);
    });
    return lines;
  }

  return { original: maskedLines(original), modified: maskedLines(modified) };
}
