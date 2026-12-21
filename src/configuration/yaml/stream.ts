import i18n from 'i18next';
import {
  Composer,
  Parser,
  Schema,
  isAlias,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type Alias,
  type Document,
  type Node,
  type ParseOptions,
  type SchemaOptions,
  type ScalarTag,
} from 'yaml';
import { resolveAliases } from './aliases';

// The backend also accepts bare CR and YAML 1.1 line breaks. Keep UTF-16
// offsets identical and always take the suffix from the untouched source.
export function yamlParserView(source: string) {
  return source.replace(/\r(?!\n)|[\u0085\u2028\u2029]/g, '\n');
}

export function splitConfigStream(source: string) {
  const view = yamlParserView(source);
  // This is only a fast negative check. The parser decides which markers are
  // real, including a leading document start, empty documents and block text.
  if (/^\uFEFF?(?:---|\.\.\.)(?=[ \t\r\n]|$)/m.test(view)) {
    const parser = new Parser();
    for (const token of parser.parse(view)) {
      if (token.type !== 'document') continue;
      // At the first completed document the parser is positioned on the
      // next marker. Stop before constructing a potentially very large tail.
      const end = parser.offset;
      if (view.startsWith('---', end) || view.startsWith('...', end)) {
        const tail = source.slice(end);
        const multiple =
          tail.startsWith('---') || /\n\uFEFF?[ \t]*[^# \t\r\n]/.test(view.slice(end));
        return { first: source.slice(0, end), tail, multiple };
      }
      break;
    }
  }
  return { first: source, tail: '', multiple: false };
}

type HeadOptions = Pick<ParseOptions, 'intAsBigInt'> & Pick<SchemaOptions, 'customTags'>;

function invalidYaml(source: string, document: number, offset: number, code: string): never {
  // Parser messages can include credentials or entire lines of the file.
  const prefix = yamlParserView(source.slice(0, offset));
  let line = 1;
  let last = -1;
  for (let i = prefix.indexOf('\n'); i !== -1; i = prefix.indexOf('\n', i + 1)) {
    line++;
    last = i;
  }
  const column = prefix.length - last;
  if (code === 'UNSUPPORTED_VERSION') {
    const fallback =
      'Unsupported YAML version in document ' +
      document +
      ', line ' +
      line +
      '. Use %YAML 1.1 or omit the version directive.';
    throw new Error(
      i18n.t('yaml_documents.version', { document, line, defaultValue: fallback }) || fallback
    );
  }
  const fallback = `Invalid YAML in document ${document}, line ${line}, column ${column} (${code}).`;
  throw new Error(
    i18n.t('yaml_documents.invalid', { document, line, column, code, defaultValue: fallback }) ||
      fallback
  );
}

function validateDocument(
  doc: Document.Parsed,
  source: string,
  index: number,
  start: number,
  hasAliases: boolean,
  checkVersion = true
) {
  const error = doc.errors[0];
  if (error) invalidYaml(source, index, start + error.pos[0], error.code);
  // yaml.v3 accepts an explicit 1.1 directive only. Keep the privacy
  // scanner able to mask rejected input without displaying a parser error.
  const version = doc.directives.yaml;
  if (checkVersion && version.explicit && version.version !== '1.1') {
    const offset = start + doc.range[0];
    invalidYaml(
      source,
      index,
      Math.max(start, source.lastIndexOf('%YAML', offset)),
      'UNSUPPORTED_VERSION'
    );
  }
  const aliases = hasAliases
    ? resolveAliases(doc.contents, (alias, code) =>
        invalidYaml(source, index, start + (alias.range?.[0] ?? doc.range[0]), code)
      )
    : new Map<Alias, Node>();
  // yaml.v3 compares decoded physical key text, not JS numeric values.
  // This also avoids the parser's quadratic scan of preceding entries.
  const resolve = (node: unknown) => (isAlias(node) ? aliases.get(node) : node);
  visit(doc, {
    Map(_, node) {
      const seen = new Set<string>();
      for (const { key, value } of node.items) {
        const actual = resolve(key);
        const offset =
          start + ((isNode(key) ? key.range?.[0] : undefined) ?? node.range?.[0] ?? doc.range[0]);
        if (!isScalar(actual)) invalidYaml(source, index, offset, 'INVALID_KEY');
        const text =
          actual.tag === 'tag:yaml.org,2002:binary' && actual.value instanceof Uint8Array
            ? new TextDecoder().decode(actual.value)
            : (actual.source ?? String(actual.value));
        if (seen.has(text)) invalidYaml(source, index, offset, 'DUPLICATE_KEY');
        seen.add(text);
        if (text !== '<<' || !isScalar(key)) continue;
        const merge = key.tag ? key.tag === 'tag:yaml.org,2002:merge' : key.type === 'PLAIN';
        if (!merge) continue;
        const valid = isSeq(value)
          ? value.items.every((item) => isMap(resolve(item)))
          : isMap(resolve(value));
        if (!valid) invalidYaml(source, index, offset, 'INVALID_MERGE');
      }
    },
    Scalar(_, node) {
      if (!node.tag || !node.tag.startsWith('tag:yaml.org,2002:')) return;
      const value = node.source ?? '';
      // Unresolved standard tags are warnings in yaml-js, but a decoding
      // error in the service. Leave opaque application tags alone.
      let invalid = false;
      switch (node.tag.slice('tag:yaml.org,2002:'.length)) {
        case 'int':
          invalid =
            typeof node.value === 'string' &&
            !/^[-+]?(?:0x[\da-f]+|0b[01]+|0o[0-7]+|\d+)$/i.test(value.replace(/_/g, ''));
          break;
        case 'float':
          invalid =
            typeof node.value === 'string' &&
            !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value.replace(/_/g, ''));
          break;
        case 'bool':
        case 'null':
          invalid = typeof node.value === 'string';
          break;
        case 'binary': {
          const compact = value.replace(/[\r\n]/g, '');
          invalid = compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact);
          break;
        }
      }
      if (invalid)
        invalidYaml(source, index, start + (node.range?.[0] ?? doc.range[0]), 'INVALID_TAG');
    },
  });
  return aliases;
}

export function visitYamlDocuments(
  source: string,
  start: number,
  inspect?: (doc: Document.Parsed, aliases: ReadonlyMap<Alias, Node>) => void
) {
  const view = yamlParserView(source.slice(start));
  if (!inspect && view.includes('\uFEFF')) {
    const boundary = /\n\uFEFF(?=---(?:[ \t\r\n]|$))/.exec(view);
    if (boundary) invalidYaml(source, 2, start + boundary.index + 1, 'UNEXPECTED_BOM');
  }
  // An initial "..." completes an empty placeholder for the already parsed
  // head. Parsing it also checks for illegal content on the end marker line.
  let index = start === 0 || view.startsWith('...') ? 0 : 1;
  let directive: number | undefined;
  function* tokens() {
    for (const token of new Parser().parse(view)) {
      if (token.type === 'directive') directive ??= token.offset;
      if (token.type === 'document') directive = undefined;
      yield token;
    }
  }
  // Keep at most the current and next document in memory. Do not materialize
  // application settings from any of these documents.
  const composer = new Composer({
    prettyErrors: false,
    logLevel: 'silent',
    intAsBigInt: true,
    uniqueKeys: false,
  });
  for (const doc of composer.compose(tokens(), true, view.length)) {
    const [from, , to] = doc.range;
    const aliases = validateDocument(
      doc,
      source,
      ++index,
      start,
      view.slice(from, to).includes('*'),
      !inspect
    );
    inspect?.(doc, aliases);
  }
  // Composer may attach a dangling directive to the preceding document.
  if (directive !== undefined) invalidYaml(source, index + 1, start + directive, 'BAD_DIRECTIVE');
}

export function parseConfigHead(source: string, options: HeadOptions = {}) {
  const parts = splitConfigStream(source);
  const doc = parseDocument(yamlParserView(parts.first), {
    prettyErrors: false,
    logLevel: 'error',
    ...options,
    uniqueKeys: false,
  });
  const aliases = validateDocument(doc, source, 1, 0, parts.first.includes('*'));
  if (aliases.size) {
    // Only the active document will be converted to JS by configuration readers.
    // Keep their library expansion limit in addition to the structural budget.
    try {
      doc.toJS({ mapAsMap: true });
    } catch {
      const alias = aliases.keys().next().value;
      invalidYaml(source, 1, alias?.range?.[0] ?? doc.range[0], 'BAD_ALIAS');
    }
  }
  return { ...parts, doc };
}

// An empty document is useful as an editing surface, but it cannot be a
// successful server snapshot. The first persisted document must be a map.
export function requirePersistedConfig(doc: Document) {
  if (!isMap(doc.contents)) {
    throw new Error(
      i18n.t('settings_hub.invalid_document', {
        defaultValue: 'Expected a YAML configuration mapping.',
      }) || 'Expected a YAML configuration mapping.'
    );
  }
}

export function parseConfigStream(source: string, options: HeadOptions = {}) {
  const stream = parseConfigHead(source, options);
  if (stream.tail) visitYamlDocuments(source, stream.first.length);
  return stream;
}

const knownTags = new Schema({ schema: 'core', resolveKnownTags: true }).knownTags;
const timestamp = 'tag:yaml.org,2002:timestamp';
const nativeTimestamp = knownTags[timestamp] as ScalarTag;
// Validate explicit !!timestamp with the same decoder, but keep its full
// precision and offset, including in documents without a version directive.
const explicitTimestamp: ScalarTag = {
  tag: timestamp,
  resolve(text, onError, options) {
    nativeTimestamp.resolve(text, onError, options);
    return text;
  },
};

// yaml.v3 can re-emit a plain merge as "!!merge <<". Keep the text
// addressable by the same path as an untagged merge.
const explicitMerge: ScalarTag = { tag: 'tag:yaml.org,2002:merge', resolve: (text) => text };

const editableOptions: HeadOptions = {
  intAsBigInt: true,
  // yaml.v3 keeps these spellings for string fields. Avoid converting them
  // to JS dates or base-60 numbers before reading, copying or editing a row.
  customTags: (tags) => {
    // Readers resolve merges explicitly. A quoted "<<" must stay a literal key.
    const active = tags.filter(
      (tag) =>
        typeof tag === 'string' ||
        (tag.format !== 'TIME' && tag.tag !== timestamp && tag.tag !== explicitMerge.tag)
    );
    active.push(explicitTimestamp, explicitMerge);
    return active.map((tag) => {
      // Keep the spelling of unchanged numeric scalars, including leading zeroes.
      if (
        typeof tag === 'string' ||
        !tag.stringify ||
        !['tag:yaml.org,2002:int', 'tag:yaml.org,2002:float'].includes(tag.tag)
      )
        return tag;
      const stringify = tag.stringify;
      return {
        ...tag,
        stringify(node, ctx, onComment, onChompKeep) {
          if (node.type === 'PLAIN' && node.source) {
            const raw = node.source;
            const digits = raw.replace(/_/g, '');
            if (typeof node.value === 'bigint') {
              const sign = digits.startsWith('-') ? -1n : 1n;
              let magnitude = digits.replace(/^[-+]/, '');
              // An explicit YAML 1.1 document can use legacy octal spelling.
              if (node.format === 'OCT' && /^0[0-7]+$/.test(magnitude))
                magnitude = '0o' + magnitude.slice(1);
              if (
                /^(?:\d+|0x[\da-f]+|0o[0-7]+|0b[01]+)$/i.test(magnitude) &&
                BigInt(magnitude) * sign === node.value
              )
                return raw;
            } else if (typeof node.value === 'number' && Object.is(Number(digits), node.value)) {
              return raw;
            }
          }
          return stringify(node, ctx, onComment, onChompKeep);
        },
      };
    });
  },
};

export function parseEditableHead(source: string) {
  return parseConfigHead(source, editableOptions);
}

export function parseEditableStream(source: string) {
  return parseConfigStream(source, editableOptions);
}

export function serializeConfigStream({ doc, first, tail }: ReturnType<typeof parseConfigStream>) {
  const newline = first.match(/\r\n?|[\n\u0085\u2028\u2029]/)?.[0] ?? '\n';
  const [start, end] = doc.range;
  const explicit = doc.directives.docStart && first.startsWith('---', start);
  const root = doc.contents;
  const rootStart = root?.range?.[0] ?? end;
  // Keep the raw preamble (including unused %TAG directives). A tag or
  // anchor on the root itself must still be emitted by the serializer.
  let prefix = first.startsWith('\uFEFF') ? '\uFEFF' : '';
  let keepHeader = false;
  if (explicit) {
    const leading = yamlParserView(first.slice(start + 3, rootStart));
    keepHeader = leading.endsWith('\n') && !/^[ \t]*[^ \t#\r\n]/m.test(leading);
    prefix = keepHeader ? first.slice(0, rootStart) : first.slice(0, start + 3) + newline;
  }

  // range[1] excludes trailing document comments and blank lines but
  // includes the final newline of a block scalar (including |+ chomping).
  const trailing = tail ? first.slice(end) : '';
  const before = doc.commentBefore;
  const after = doc.comment;
  const rootComment = root?.commentBefore;
  let text: string;
  try {
    if (explicit) doc.commentBefore = null;
    if (keepHeader && root) root.commentBefore = undefined;
    if (trailing) doc.comment = null;
    text = doc.toString({ directives: false, indent: 2, lineWidth: 120, minContentWidth: 0 });
  } finally {
    doc.commentBefore = before;
    doc.comment = after;
    if (root) root.commentBefore = rootComment;
  }
  const lastBreak = tail && first.slice(0, end).match(/(?:\r\n|[\r\n\u0085\u2028\u2029])$/)?.[0];
  const head = text.replace(/\r?\n/g, (match, offset) =>
    lastBreak && offset + match.length === text.length ? lastBreak : newline
  );
  return prefix + head + trailing + tail;
}
