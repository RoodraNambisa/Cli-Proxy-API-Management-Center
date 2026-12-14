export type CompareInput = {
  format: 'json' | 'diff';
  left?: string;
  right?: string;
  headers: boolean;
  plain: boolean;
};
export type Delta = {
  path: string;
  before?: string;
  after?: string;
  masked?: boolean;
};
export type Comparison = {
  left?: string;
  right?: string;
  changes?: Delta[];
  limited?: boolean;
  fallback?: boolean;
};

type Tree = {
  kind: 'array' | 'object' | 'value';
  text: string;
  children?: Map<string, Tree>;
  masked: boolean;
};
const concealed =
  /(?:\*{3,}|[<[(](?:redacted|masked|omitted|filtered|hidden)[^\])>]{0,64}[>\])]|^(?:redacted|masked)$)/i;
const maxChanges = 128;
const maxNodes = 4096;

function scalar(text: string, value = text): Tree {
  return { kind: 'value', text, masked: concealed.test(value) };
}

function group(kind: 'array' | 'object', children: Map<string, Tree>, text: string): Tree {
  return {
    kind,
    text,
    children,
    masked: Array.from(children.values()).some((child) => child.masked),
  };
}

// Scan tokens without converting numeric literals to doubles. Decode keys to catch
// escaped duplicates, and bound nesting and node count even within a single page.
function parse(text: string) {
  const token =
    /"(?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}[\],:]/y;
  let index = 0;
  let nodes = 0;
  const output: string[] = [];
  const fail = (): never => {
    throw new Error('Uncomparable JSON');
  };
  const spaces = () => {
    while (index < text.length && /[ \n\r\t]/.test(text[index])) index++;
  };
  const take = () => {
    spaces();
    token.lastIndex = index;
    const value = token.exec(text)?.[0] ?? fail();
    index += value.length;
    output.push(value);
    return value;
  };
  const indent = (depth: number) => output.push('\n', '  '.repeat(depth));
  const read = (depth: number): Tree => {
    if (++nodes > maxNodes || depth > 32) fail();
    spaces();
    const start = index;
    const first = take();
    if (first !== '{' && first !== '[') {
      if (/^[\]},:]/.test(first)) fail();
      if (first.startsWith('"')) {
        const decoded: string = JSON.parse(first);
        return scalar(JSON.stringify(decoded), decoded);
      }
      return scalar(first);
    }
    const object = first === '{';
    const end = object ? '}' : ']';
    const children = new Map<string, Tree>();
    spaces();
    if (text[index] !== end) {
      do {
        if (children.size && take() !== ',') fail();
        indent(depth + 1);
        let key = String(children.size);
        if (object) {
          const name = take();
          if (!name.startsWith('"') || take() !== ':') fail();
          key = JSON.parse(name);
          if (children.has(key) || key.length > 512) fail();
          output.push(' ');
        }
        children.set(key, read(depth + 1));
        spaces();
      } while (text[index] !== end);
      indent(depth);
    }
    take();
    return group(object ? 'object' : 'array', children, text.slice(start, index));
  };
  const tree = read(0);
  spaces();
  if (index !== text.length) fail();
  return { tree, pretty: output.join('') };
}

// Compare header names case-insensitively, preserving the order of repeated values.
function headerTree(text: string): Tree {
  const fields = new Map<string, string[]>();
  const add = (name: string, value: string) => {
    const key = name.trim().toLowerCase();
    if (!key || key.length > 512) throw new Error('Invalid header');
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key)!.push(value);
  };
  if (text.trimStart().startsWith('{')) {
    const { tree } = parse(text);
    for (const [key, node] of tree.children!) {
      const values = node.kind === 'array' ? Array.from(node.children!.values()) : [node];
      for (const value of values) {
        if (value.kind !== 'value') throw new Error('Invalid header value');
        add(key, value.text);
      }
    }
  } else {
    for (const line of text.trim().split(/\r?\n/)) {
      const split = line.indexOf(':');
      if (split <= 0 || fields.size > maxNodes) throw new Error('Invalid header line');
      add(line.slice(0, split), JSON.stringify(line.slice(split + 1).trim()));
    }
  }
  return group(
    'object',
    new Map(Array.from(fields, ([key, values]) => [key, scalar('[' + values.join(', ') + ']')])),
    text
  );
}

function changes(left: Tree, right: Tree): Comparison {
  const result: Delta[] = [];
  let limited = false;
  const visit = (a: Tree | undefined, b: Tree | undefined, path: string) => {
    if (result.length >= maxChanges || path.length > 1024) {
      limited = true;
      return;
    }
    if (a && b && a.kind === b.kind && a.children && b.children) {
      for (const name of new Set([...a.children.keys(), ...b.children.keys()])) {
        const suffix =
          a.kind === 'array'
            ? `[${name}]`
            : /^[A-Za-z_][\w-]*$/.test(name)
              ? '.' + name
              : `[${JSON.stringify(name)}]`;
        visit(a.children.get(name), b.children.get(name), path + suffix);
        if (limited) break;
      }
    } else if (a?.masked || b?.masked) {
      result.push({ path, masked: true });
    } else if (a?.text !== b?.text) {
      result.push({ path, before: a?.text, after: b?.text });
    }
  };
  visit(left, right, '$');
  return { changes: result, limited };
}

function lines(text: string) {
  const values = text.split(/\r?\n/);
  if (values.length > maxNodes) throw new Error('Too many lines');
  return group(
    'array',
    new Map(values.map((value, index) => [String(index), scalar(value)])),
    text
  );
}

export function compare({ format, left, right, headers, plain }: CompareInput): Comparison {
  if (format === 'json') {
    const result: Comparison = {};
    for (const [side, text] of [
      ['left', left],
      ['right', right],
    ] as const) {
      if (text === undefined) continue;
      try {
        result[side] = parse(text).pretty;
      } catch {
        result.fallback = true;
      }
    }
    return result;
  }
  if (left === undefined || right === undefined) return { fallback: true };
  try {
    if (headers) return changes(headerTree(left), headerTree(right));
    if (plain && !/^\s*[[{]/.test(left) && !/^\s*[[{]/.test(right))
      return changes(lines(left), lines(right));
    return changes(parse(left).tree, parse(right).tree);
  } catch {
    return { fallback: true };
  }
}
