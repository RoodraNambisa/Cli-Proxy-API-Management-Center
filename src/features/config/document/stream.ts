import i18n from 'i18next';
import {
  Composer,
  Parser,
  isAlias,
  isScalar,
  parseDocument,
  visit,
  type Alias,
  type Document,
  type Node,
  type ParseOptions,
  type SchemaOptions,
} from 'yaml';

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

type HeadOptions = Pick<ParseOptions, 'intAsBigInt' | 'uniqueKeys'> &
  Pick<SchemaOptions, 'customTags'>;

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
  checkKeys: boolean
) {
  const error = doc.errors[0];
  if (error) invalidYaml(source, index, start + error.pos[0], error.code);
  const aliases = new Map<Alias, Node>();
  let aliasOffset: number | undefined;
  if (hasAliases) {
    const anchors = new Map<string, Node>();
    visit(doc, {
      Value(_, node) {
        if (node.anchor) anchors.set(node.anchor, node);
      },
      Alias(_, alias, path) {
        const target = anchors.get(alias.source);
        aliasOffset = alias.range?.[0] ?? doc.range[0];
        if (!target || path.includes(target)) {
          invalidYaml(source, index, start + aliasOffset, 'BAD_ALIAS');
        }
        aliases.set(alias, target);
      },
    });
  }
  // The default duplicate check scans all preceding entries for each key.
  // A set keeps large maps linear and resolves aliased keys as well.
  if (checkKeys || aliases.size) {
    visit(doc, {
      Map(_, node) {
        if (node.items.length < 2) return;
        const seen = new Set<unknown>();
        for (const { key } of node.items) {
          const actual = isAlias(key) ? aliases.get(key) : key;
          if (!isScalar(actual)) continue;
          const value =
            typeof actual.value === 'bigint' && Number.isSafeInteger(Number(actual.value))
              ? Number(actual.value)
              : actual.value;
          if (seen.has(value)) {
            const offset = (isAlias(key) ? key : actual).range?.[0] ?? doc.range[0];
            invalidYaml(source, index, start + offset, 'DUPLICATE_KEY');
          }
          seen.add(value);
        }
      },
    });
  }
  if (aliasOffset !== undefined) {
    try {
      // Apply the library's expansion limits without coercing arbitrary map keys.
      doc.toJS({ mapAsMap: true });
    } catch {
      invalidYaml(source, index, start + aliasOffset, 'BAD_ALIAS');
    }
  }
  return aliases;
}

export function visitYamlDocuments(
  source: string,
  start: number,
  inspect?: (doc: Document.Parsed, aliases: ReadonlyMap<Alias, Node>) => void
) {
  const view = yamlParserView(source.slice(start));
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
      true
    );
    inspect?.(doc, aliases);
  }
  // Composer may attach a dangling directive to the preceding document.
  if (directive !== undefined) invalidYaml(source, index + 1, start + directive, 'BAD_DIRECTIVE');
}

export function parseConfigHead(source: string, options: HeadOptions = {}) {
  const parts = splitConfigStream(source);
  const large = parts.first.length > 32768;
  const doc = parseDocument(yamlParserView(parts.first), {
    prettyErrors: false,
    logLevel: 'error',
    ...options,
    uniqueKeys: large ? false : options.uniqueKeys,
  });
  validateDocument(doc, source, 1, 0, parts.first.includes('*'), large);
  return { ...parts, doc };
}

export function parseConfigStream(source: string, options: HeadOptions = {}) {
  const stream = parseConfigHead(source, options);
  if (stream.tail) visitYamlDocuments(source, stream.first.length);
  return stream;
}

const editableOptions: HeadOptions = {
  intAsBigInt: true,
  // Go may decode an unquoted number into a string. Keep the spelling of
  // unchanged numeric scalars (including leading zeroes and exact integers).
  customTags: (tags) =>
    tags.map((tag) => {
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
            if (
              (typeof node.value === 'bigint' &&
                /^(?:[-+]?\d+|0x[\da-f]+|0o[0-7]+)$/i.test(raw) &&
                BigInt(raw) === node.value) ||
              (typeof node.value === 'number' && Object.is(Number(raw), node.value))
            )
              return raw;
          }
          return stringify(node, ctx, onComment, onChompKeep);
        },
      };
    }),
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
