import { describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { Document, parseAllDocuments } from 'yaml';
import type { VisualConfigValues } from '@/types/visualConfig';
import { readVisualDocument } from './read';
import { writeVisualDocument } from './write';
import { getNextDirtyFields } from './dirty';
import { applySourceEdit, sourceEditorText } from './sourceText';
import {
  parseConfigStream,
  parseEditableStream,
  serializeConfigStream,
  splitConfigStream,
} from './stream';

const edit = (source: string, patch: Partial<VisualConfigValues>) => {
  const before = readVisualDocument(source);
  const after = { ...before, ...patch };
  const dirty = getNextDirtyFields(new Set(), patch, after, before);
  return writeVisualDocument(source, after, before, dirty);
};

const head = [
  '\uFEFF%YAML 1.1',
  '--- # primary',
  'port: 8123',
  'logs-retention-days: &days 7 # keep the alias',
  'other: *days',
  'large: 900719925474099312345',
  'spelling: [000123, +9, 1e3, 3.100, 0x0A]',
  'body: |-',
  '  ---',
  '  ...',
  '  # this is scalar content',
  '  emoji 🐬',
  '---not-a-marker: retained',
  '...not-a-marker: retained',
  '',
].join('\r\n');

const tail = [
  '...  # keep this exact ending  ',
  '# between documents',
  '%YAML 1.1',
  '%TAG !test! tag:example.invalid,2026:',
  '---    # other document',
  'port: 9182',
  'debug: false',
  'opaque: !test!item &days [00, 900719925474099312345]',
  'next: *days',
  'codex: {live-enabled: "invalid only for form fields"}',
  '... # another end',
  '---',
  '- "text with --- and ..."',
  '- |+',
  '  ---',
  '  ...',
  '',
  '--- # empty, no final newline',
].join('\r\n');

describe('configuration document streams', () => {
  it('keeps the full input on no-op and edits only the first mapping', () => {
    const source = head + tail;
    expect(splitConfigStream(source)).toEqual({ first: head, tail, multiple: true });
    expect(readVisualDocument(source)).toMatchObject({ port: '8123', logsRetentionDays: '7' });
    expect(edit(source, {})).toBe(source);
    expect(edit(source, { port: '8123' })).toBe(source);
    const result = edit(source, { debug: true, logsRetentionDays: '', port: '8124' });
    const parts = splitConfigStream(result);
    expect(parts.tail).toBe(tail);
    expect(parts.first).toMatch(/^\uFEFF%YAML 1.1\r\n---/);
    expect(parts.first).not.toMatch(/(?<!\r)\n/);
    expect(parts.first).toContain('# primary');
    expect(parts.first).toContain('900719925474099312345');
    for (const term of ['000123', '+9', '1e3', '3.100', '0x0A'])
      expect(parts.first).toContain(term);
    const docs = parseAllDocuments(result, { intAsBigInt: true });
    expect(docs).toHaveLength(4);
    expect(docs.every((doc) => !doc.errors.length)).toBe(true);
    const config = docs[0].toJS();
    expect(config).toMatchObject({
      debug: true,
      port: 8124n,
      other: 7n,
      large: 900719925474099312345n,
      body: '---\n...\n# this is scalar content\nemoji 🐬',
      '---not-a-marker': 'retained',
      '...not-a-marker': 'retained',
    });
    expect(config).not.toHaveProperty('logs-retention-days');
    expect(serializeConfigStream(parseEditableStream(source)).endsWith(tail)).toBe(true);
  });

  it('retains original preambles, mixed separator whitespace and block chomping', () => {
    const prefix =
      '\uFEFF# title\n%YAML 1.1\n%TAG !custom! tag:example.invalid,2026:\n---  # top  \r\n# keep exactly\r\n';
    const separator = '\r\n\r\n# before the next document  \r\n\n---  # next\r\nname: example';
    const source = prefix + 'port: 1' + separator;
    const saved = edit(source, { port: '2' });
    expect(saved).toBe(prefix + 'port: 2' + separator);
    const block = 'port: 1\nbody: |+\n  example\n\n\n# note\n---\nport: 9';
    const changed = edit(block, { port: '2' });
    expect(parseConfigStream(changed).doc.get('body')).toBe('example\n\n\n');
    expect(changed).toBe(block.replace('port: 1', 'port: 2'));
  });

  it('preserves explicit root anchors and avoids doubling CR in comments', () => {
    const source = '%YAML 1.1\r\n--- &primary\r\nport: 1\r\n---\nname: second';
    const saved = edit(source, { port: '2' });
    expect(saved).toContain('&primary');
    expect(saved).not.toContain('\r\r\n');
    expect(readVisualDocument(saved).port).toBe('2');
    const empty = '--- # first\r\n# still here\r\n---\nname: second';
    const filled = edit(empty, { port: '2' });
    expect(filled).toBe(empty.replace('\r\n---\n', '\r\nport: 2\r\n---\n'));
  });

  it.each(['\n', '\r\n', '\r', '\u0085', '\u2028', '\u2029'])(
    'respects marker offsets with line break %j',
    (eol) => {
      const first = ['# title', '---', 'port: 8000', 'block: |', '  ---', ''].join(eol);
      const later = ['---\t# next', 'port: 9000', '... # preserved'].join(eol);
      const result = edit(first + later, { debug: true });
      expect(result.endsWith(eol + later)).toBe(true);
      expect(readVisualDocument(result)).toMatchObject({ port: '8000', debug: true });
    }
  );

  it.each([
    ['--- # first\n', '---\nport: 9'],
    ['---\n# comment only\n', '...\n---\nport: 9'],
    ['# before\n', '... # implicit empty head\n---\nport: 9'],
    ['---\n', '---\n---\n'],
    ['port: 1\n', '...\n%YAML 1.1\n---\nport: 9'],
    ['port: 1\n', '--- # secondary\n- 3\n- true\n--- scalar'],
  ])('preserves the delimiter after a short first document %j', (first, later) => {
    const saved = edit(first + later, { debug: true });
    expect(saved.endsWith(later)).toBe(true);
    expect(readVisualDocument(saved).debug).toBe(true);
    expect(readVisualDocument(saved).port).not.toBe('9');
    if (first.includes('#')) expect(saved).toContain(first.slice(first.indexOf('#')).trim());
  });

  it.each([
    ['---\nport: 1\n...  # finish\n# trailing\n', '...  # finish\n# trailing\n'],
    ['body: |\n  ---\n  ...\nvalue: "---"\n', ''],
    ['---\n---abc: 1\n...abc: 2\n', ''],
    ['# ---\n--- # first\nport: 1\n', ''],
    ['port: 1\n...', '...'],
  ])('does not gate a single document %j', (source, trailing) => {
    expect(parseConfigStream(source)).toMatchObject({ multiple: false, tail: trailing });
    expect(edit(source, { debug: true }).endsWith(trailing)).toBe(true);
  });

  it.each([
    ['port: [\n---\nport: 9', 1],
    ['port: 8\n---\nsecrets: [fixture-no-disclosure', 2],
    ['port: 8\n---\n- x\n---\nkey: {x: 1, x: 2}', 3],
    ['port: &p 8\n...\n---\nkey: *p', 2],
    ['port: 8\n---\nkey: &p [*p]', 2],
    ['port: 8\n---\nkey: &p key\n*p : 3', 2],
    ['port: 8\n---\nkey: {1: true, "1": false}', 2],
    ['port: 8\n... illegal text\n---\nx: 1', 1],
    ['port: 8\n...\n%YAML 1.1\n', 2],
    ['port: 8\n---\nx: 1\n...\n%YAML 1.1\nfoo: value', 3],
  ])('rejects malformed input %j with a safe document and line number', (source, document) => {
    const baseline = readVisualDocument('');
    for (const action of [
      () => readVisualDocument(source),
      () => writeVisualDocument(source, { ...baseline, debug: true }, baseline, new Set(['debug'])),
      () => parseConfigStream(source),
    ]) {
      expect(action).toThrow(new RegExp('document ' + document + ', line [0-9]+, column [0-9]+'));
      expect(action).not.toThrow(/fixture-no-disclosure/);
    }
  });

  it('compares physical keys without rounding large or normalizing numeric keys', () => {
    const keys = '001: one\n1: two\n1.0: three\n9007199254740992: x\n9007199254740993: y\n';
    const first = 'port: 8123\nopaque:\n' + keys.replace(/^(.+)/gm, '  $1');
    const tail = '---\n' + keys;
    const saved = edit(first + tail, { port: '9000' });
    expect(saved).toBe(first.replace('8123', '9000') + tail);
    expect(() => parseConfigStream('port: 8\n---\n1: x\n"1": y\n')).toThrow(/DUPLICATE_KEY/);
  });

  it.each([
    ['invalid:\n  <<: 42', 'INVALID_MERGE'],
    ['list: &bad [1]\nrecord: {<<: *bad}', 'INVALID_MERGE'],
    ['a: &one {ok: true}\nresult: {<<: [*one, false]}', 'INVALID_MERGE'],
    ['invalid: !!int value', 'INVALID_TAG'],
    ['invalid: !!binary mistake', 'INVALID_TAG'],
    ['? [a, b]\n: value', 'INVALID_KEY'],
  ])('rejects a server-incompatible mapping or tag in any document (%s)', (value, code) => {
    for (const prefix of ['port: 8\n', 'port: 8\n---\n', 'port: 8\n---\n{}\n---\n']) {
      expect(() => parseConfigStream(prefix + value)).toThrow(new RegExp(code));
    }
  });

  it('keeps literal merge keys, custom tags, aliases and version-like text in blocks', () => {
    const suffix =
      '...\n%YAML 1.1\n---\nbase: &base {x: 1}\nvia: {<<: [*base]}\nextra: !future {a: 2}\n';
    const original = 'port: 8\nliteral: {"<<": 42}\nbody: |\n  %YAML 1.2\n  ---\n';
    expect(edit(original + suffix, { port: '9' }).endsWith(suffix)).toBe(true);
    expect(() => parseConfigStream('port: 1\n...\n\uFEFF---\nvalue: ok')).toThrow(/UNEXPECTED_BOM/);
    expect(() => parseConfigStream('port: 1\n...\n%YAML 1.2\n---\nvalue: ok')).toThrow(
      /document 2, line 3/
    );
  });

  it('uses the document-local alias expansion limit', () => {
    const repeated = Array(110).fill('*item').join(', ');
    expect(() => parseConfigStream('a: 1\n---\nb: &item 2\nc: [' + repeated + ']')).toThrow(
      /BAD_ALIAS/
    );
    const local = '---\nb: &item 2\nc: [*item, *item]\n';
    expect(() => parseConfigStream('a: 1\n' + local.repeat(80))).not.toThrow();
  });

  it('does not hydrate unused documents or miss late duplicates in a large map', () => {
    const source =
      'port: 1\n---\n' +
      Array.from({ length: 6000 }, (_, i) => 'row-' + i + ': ' + i + '\n').join('');
    const toJS = vi.spyOn(Document.prototype, 'toJS');
    expect(parseConfigStream(source).multiple).toBe(true);
    expect(toJS).not.toHaveBeenCalled();
    expect(() => parseConfigStream(source + 'row-3999: 0')).toThrow(/DUPLICATE_KEY/);
    expect(() => parseConfigStream(source.slice(12) + 'row-3999: 0')).toThrow(/DUPLICATE_KEY/);
  });
});

describe('source editor line endings', () => {
  it.each(['\n', '\r\n', '\r'])('keeps a file BOM outside CodeMirror offsets with %j', (eol) => {
    const suffix = '...\r\n%YAML 1.1\r\n---\ntext: "a\uFEFFb"\n';
    const raw = '\uFEFFport: 8654' + eol + 'debug: false' + eol + suffix;
    const input = sourceEditorText(raw);
    expect(input.startsWith('port: 8654')).toBe(true);
    expect(input).toContain('a\uFEFFb');
    const state = EditorState.create({ doc: input });
    const edit = state.update({
      changes: [
        { from: 0, insert: 'host: "127.0.0.1"\n' },
        { from: input.indexOf('false'), to: input.indexOf('false') + 5, insert: 'true' },
      ],
    });
    const next = applySourceEdit(raw, edit.newDoc.toString(), edit.changes);
    expect(next).toBe(
      '\uFEFFhost: "127.0.0.1"' + eol + 'port: 8654' + eol + 'debug: true' + eol + suffix
    );
    expect(sourceEditorText(next)).toBe(edit.newDoc.toString());
    const undo = edit.changes.invert(state.doc);
    expect(applySourceEdit(next, input, undo)).toBe(raw);
    expect(parseConfigStream(next).doc.get('port')).toBe(8654);
  });

  it.each(['\n', '\r\n'])(
    'retains one file signature on replacement and clearing with %j',
    (eol) => {
      const raw = '\uFEFFport: 8654' + eol;
      expect(applySourceEdit(raw, '')).toBe('\uFEFF');
      expect(applySourceEdit(raw, '\uFEFFport: 8655\n')).toBe('\uFEFFport: 8655' + eol);
      expect(applySourceEdit(raw, '# title\nport: 8654\n')).toBe(
        '\uFEFF# title' + eol + raw.slice(1)
      );
      expect(applySourceEdit(raw, sourceEditorText(raw))).toBe(raw);
    }
  );

  it('preserves mixed line endings across disjoint CodeMirror edits', () => {
    const text = 'port: 8000\r\n# 🌏\n---\r\nother: 1\r... # end\r\n---\n- 3';
    const input = sourceEditorText(text);
    const state = EditorState.create({ doc: input });
    const { newDoc, changes } = state.update({
      changes: [
        { from: 6, to: 10, insert: '7' },
        { from: input.indexOf('other:'), insert: '# inserted\n' },
        { from: input.length - 1, to: input.length, insert: '42' },
      ],
    });
    const raw = applySourceEdit(text, newDoc.toString(), changes);
    expect(raw).toBe('port: 7\r\n# 🌏\n---\r\n# inserted\r\nother: 1\r... # end\r\n---\n- 42');
    expect(sourceEditorText(raw)).toBe(newDoc.toString());
  });

  it('supports plain editor callbacks, replacing and deleting lines without touching the suffix', () => {
    const source = 'port: 1\r\n# old\n' + tail;
    expect(applySourceEdit(source, sourceEditorText(source))).toBe(source);
    const changed = sourceEditorText(source).replace('port: 1\n# old', 'port: 2\n# new');
    expect(applySourceEdit(source, changed)).toBe('port: 2\r\n# new\n' + tail);
    expect(applySourceEdit(source, sourceEditorText(tail))).toBe(tail);
  });
});
