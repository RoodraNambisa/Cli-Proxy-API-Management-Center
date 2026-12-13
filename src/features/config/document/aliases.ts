import { isAlias, isNode, isPair, isScalar, type Alias, type Node } from 'yaml';

type Anchor = { node: Node; nodes: number; bytes: number; height: number };

const utf8 = new TextEncoder();
const size = (text?: string | null) =>
  !text ? 0 : /[\u0080-\uFFFF]/.test(text) ? utf8.encode(text).length : text.length;

// Bound each document like the service. Traverse only physical nodes.
// A reference charges the precomputed cost of its target, including any
// nested references, without following those edges or materializing merges.
export function resolveAliases(root: unknown, fail: (alias: Alias, code: string) => never) {
  const anchors = new Map<string, Anchor>();
  const aliases = new Map<Alias, Node>();
  let addedNodes = 0;
  let addedBytes = 0;

  function walk(node: unknown, parent?: Anchor, depth = 1): number {
    if (isPair(node))
      return Math.max(walk(node.key, parent, depth), walk(node.value, parent, depth));
    if (!isNode(node)) return 0;
    if (isAlias(node)) {
      const target = anchors.get(node.source);
      // An open anchor is an ancestor, even when it shadows an earlier name.
      if (!target?.height) fail(node, 'BAD_ALIAS');
      addedNodes += target.nodes;
      addedBytes += target.bytes;
      if (addedNodes > 100_000 || addedBytes > 64 * 1024 * 1024 || depth + target.height > 10_000)
        fail(node, 'ALIAS_LIMIT');
      aliases.set(node, target.node);
      if (parent) {
        parent.nodes += 1 + target.nodes;
        parent.bytes +=
          size(node.source) + size(node.commentBefore) + size(node.comment) + target.bytes;
      }
      return 1 + target.height;
    }
    let anchor: Anchor | undefined;
    if (node.anchor) {
      anchor = { node, nodes: 0, bytes: 0, height: 0 };
      anchors.set(node.anchor, anchor);
    }
    const cost = anchor ?? parent;
    if (cost) {
      cost.nodes++;
      // The service counts short YAML tags and comments as well as the value.
      const tagSize = node.tag ? size(node.tag.replace(/^tag:yaml.org,2002:/, '!!')) : 5;
      cost.bytes +=
        tagSize +
        size(node.commentBefore) +
        size(node.comment) +
        (isScalar(node) ? size(node.source) : 0);
    }
    let height = 1;
    if (!isScalar(node)) {
      for (const child of node.items) height = Math.max(height, 1 + walk(child, cost, depth + 1));
    }
    if (anchor) {
      anchor.height = height;
      if (parent) {
        parent.nodes += anchor.nodes;
        parent.bytes += anchor.bytes;
      }
    }
    return height;
  }

  walk(root);
  return aliases;
}
