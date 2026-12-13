import type { ChangeSet } from '@codemirror/state';

// CodeMirror stores a single LF for each line break, even on CRLF input.
// Keep that view out of snapshots, comparisons and PUT request bodies.
export function sourceEditorText(raw: string) {
  return raw.includes('\r') ? raw.replace(/\r\n?/g, '\n') : raw;
}

export function applySourceEdit(raw: string, text: string, changes?: ChangeSet) {
  if (!raw.includes('\r')) return text;
  const newline = raw.match(/\r\n?|\n/)?.[0] ?? '\n';
  const parts: string[] = [];
  let cursor = 0;
  let extra = 0;
  let nextCRLF = raw.indexOf('\r\n');
  // ChangeSet ranges are ordered and refer to the old LF-only buffer.
  function rawOffset(offset: number) {
    while (nextCRLF >= 0 && nextCRLF < offset + extra) {
      extra++;
      nextCRLF = raw.indexOf('\r\n', nextCRLF + 2);
    }
    return offset + extra;
  }
  function replace(from: number, to: number, insert: string) {
    const start = rawOffset(from);
    const end = rawOffset(to);
    parts.push(raw.slice(cursor, start));
    if (insert.includes('\n')) {
      const oldBreaks = raw.slice(start, end).match(/\r\n?|\n/g);
      let index = 0;
      insert = insert.replace(/\n/g, () => oldBreaks?.[index++] ?? newline);
    }
    parts.push(insert);
    cursor = end;
  }

  if (changes && changes.newLength === text.length) {
    changes.iterChanges((from, to, _fromB, _toB, inserted) =>
      replace(from, to, inserted.toString())
    );
  } else {
    // A plain text input may supply only the replacement value.
    const before = sourceEditorText(raw);
    if (text === before) return raw;
    let start = 0;
    const limit = Math.min(text.length, before.length);
    while (start < limit && text[start] === before[start]) start++;
    let suffix = 0;
    while (
      suffix < limit - start &&
      text[text.length - 1 - suffix] === before[before.length - 1 - suffix]
    )
      suffix++;
    replace(start, before.length - suffix, text.slice(start, text.length - suffix));
  }
  parts.push(raw.slice(cursor));
  return parts.join('');
}
