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
} from '@/configuration/yaml/stream';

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

  it('preserves the spelling of YAML 1.1 string fields across a visual edit and a list addition', () => {
    const tokens = [
      '2026-12-13T11:15:07.123456Z',
      '2026-12-13 13:14:15+09:00',
      '2026-1-2',
      '1:20:30',
      '12:34.050',
      '-001:02:03.000',
      '999999999999999999:01',
    ];
    const source =
      '\uFEFF%YAML 1.1\r\n--- # retained\r\nport: 8123\r\napi-keys:\r\n' +
      tokens.map((v) => '  - ' + v + '\r\n').join('') +
      '  - "12:34.010"\r\n  - !!str 2026-12-13\r\n' +
      'stamp: &when 2026-12-13T11:15:07.123456789+01:00\r\ncopy: *when\r\n' +
      tail;
    const after = edit(source, { port: '8124' });
    expect(after).toBe(source.replace('8123', '8124'));
    const keys = [...tokens, '12:34.010', '2026-12-13'];
    expect(readVisualDocument(source).apiKeysText).toBe(keys.join('\n'));
    const appended = edit(after, { apiKeysText: [...keys, 'demo'].join('\n') });
    expect(appended).toBe(after.replace('stamp: &when', '  - demo\r\nstamp: &when'));
  });

  it.each(['', '%YAML 1.1\n---\n'])(
    'keeps explicit timestamp tags and string styles under %j',
    (start) => {
      const source =
        start +
        'debug: false\napi-keys:\n' +
        '  - !!timestamp "2026-12-13T11:15:07.123456Z"\n' +
        "  - '1:20:30'\n" +
        '  - !!str 2026-01-02\n' +
        tail;
      expect(readVisualDocument(source).apiKeysText).toBe(
        '2026-12-13T11:15:07.123456Z\n1:20:30\n2026-01-02'
      );
      expect(edit(source, { debug: true })).toBe(source.replace('debug: false', 'debug: true'));
      expect(() => parseEditableStream(start + 'bad: !!timestamp invalid')).toThrow();
    }
  );

  it('retains unquoted string keys, aliases and group restrictions when adding a row', () => {
    const source =
      '%YAML 1.1\n---\nport: &p 8123\napi-keys:\n' +
      '  - *p\n  - 00123\n  - YES\n  - 900719925474099312345\n' +
      'api-key-groups:\n  - api-key: 00123\n    name: Sample\n    providers: [ codex ]\n';
    const before = readVisualDocument(source);
    expect(before.port).toBe('8123');
    expect(before.apiKeysText).toBe('8123\n00123\nYES\n900719925474099312345');
    expect(before.apiKeyNames).toEqual({ '00123': 'Sample' });
    expect(edit(source, { apiKeysText: before.apiKeysText + '\nnext' })).toBe(
      source.replace('api-key-groups:', '  - next\napi-key-groups:')
    );
  });

  it('keeps the same string identity through a merged list, group and scalar alias', () => {
    const source =
      '%YAML 1.1\n---\n' +
      'clients: &keys [ &id 00123, YES, 1:20:30 ]\ngroup: &group {api-key: *id, name: Sample}\n' +
      'defaults: &defaults\n  api-keys: *keys\n  api-key-groups:\n    - <<: *group\n      providers: [ codex ]\n<<: *defaults\n';
    const keys = '00123\nYES\n1:20:30';
    expect(readVisualDocument(source)).toMatchObject({
      apiKeysText: keys,
      apiKeyNames: { '00123': 'Sample' },
    });
    const added = edit(source, { apiKeysText: keys + '\nnext' });
    expect(readVisualDocument(added)).toMatchObject({
      apiKeysText: keys + '\nnext',
      apiKeyNames: { '00123': 'Sample' },
    });
    expect(added).toContain('providers:');
    expect(added).toContain('codex');
  });

  it('keeps YAML 1.1 inherited strings and scalar aliases when changing an override', () => {
    const source =
      '%YAML 1.1\n---\nbase: &base\n  api-keys:\n    - 1:20:30\n' +
      '  auth-dir: 2026-12-13T11:15:07.123456Z\n<<: *base\n' +
      'proxy-url: &old 12:34.050\ncopy: *old\n' +
      tail;
    const before = readVisualDocument(source);
    expect(before.apiKeysText).toBe('1:20:30');
    expect(before.authDir).toBe('2026-12-13T11:15:07.123456Z');
    const result = edit(source, { proxyUrl: 'http://demo.invalid' });
    expect(result).toContain('proxy-url: &old http://demo.invalid');
    expect(result).toContain('copy: 12:34.050');
    expect(result).toContain('<<: *base');
    expect(result.endsWith(tail)).toBe(true);
  });

  it.each([
    ['%YAML 1.1\n---\n', '<<'],
    ['', '!!merge <<'],
    ['%YAML 1.1\n---\n', '!!merge <<'],
  ])(
    'retains the inherited settings with %j and %s without activating a quoted key',
    (start, merge) => {
      const source =
        start +
        'base: &base\n  tls:\n    enable: true\n    cert: 12:34.050\n' +
        '    key: 2026-01-02\n' +
        merge +
        ': *base\nextra:\n  "<<": literal\n';
      const values = readVisualDocument(source);
      expect(values).toMatchObject({ tlsEnable: true, tlsCert: '12:34.050', tlsKey: '2026-01-02' });
      const changed = edit(source, { tlsCert: 'test.crt' });
      expect(changed).toContain('  "<<": literal');
      expect(changed).toContain('<<: *base');
      expect(readVisualDocument(changed)).toMatchObject({
        tlsEnable: true,
        tlsCert: 'test.crt',
        tlsKey: '2026-01-02',
      });
    }
  );

  it.each(['', '%YAML 1.1\n---\n'])(
    'never inherits a quoted mapping named << under %j',
    (start) => {
      const source = start + 'debug: false\n"<<":\n  routing:\n    strategy: fill-first\n';
      expect(readVisualDocument(source).routingStrategy).toBe('round-robin');
      expect(edit(source, { debug: true })).toBe(source.replace('false', 'true'));
    }
  );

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

  it('checks inactive aliases without constructing JS values or weakening the active document', () => {
    const repeated = 'b: &item 2\nc: [' + Array(250).fill('*item').join(', ') + ']\n';
    const later = '---\n' + repeated;
    const toJS = vi.spyOn(Document.prototype, 'toJS');
    expect(parseConfigStream('a: 1\n' + later.repeat(2)).tail).toBe(later.repeat(2));
    expect(toJS).not.toHaveBeenCalled();
    expect(() => parseConfigStream(repeated + later)).toThrow(/BAD_ALIAS/);
    expect(edit('port: 8\n' + later, { port: '9' })).toBe('port: 9\n' + later);
  });

  it('resets alias costs and uses the latest preceding definition within each document', () => {
    const many =
      '---\na: &a [' +
      Array(250).fill('1').join(', ') +
      ']\n' +
      'b: [' +
      Array(300).fill('*a').join(', ') +
      ']\n' +
      'c: &a {k: v}\nd: {<<: *a}\n';
    expect(parseConfigStream('debug: false\n' + many.repeat(3)).multiple).toBe(true);
    expect(() => parseConfigStream('a: 1\n' + many + '---\nref: *a\n')).toThrow(/BAD_ALIAS/);
    expect(() => parseConfigStream('a: 1\n' + many + 'e: &a {<<: *a}')).toThrow(/BAD_ALIAS/);
  });

  it('bounds recursive expansion, repeated merges and byte cost independently without hydration', () => {
    const toJS = vi.spyOn(Document.prototype, 'toJS');
    const nested = Array.from(
      { length: 18 },
      (_, i) => 'k' + (i + 1) + ': &a' + (i + 1) + ' {<<: [*a' + i + ', *a' + i + ']}'
    ).join('\n');
    // 32,766 two-byte characters plus the short !!str tag exceed 64 KiB.
    const large =
      'a: &text ' + 'é'.repeat(32766) + '\nrows: [' + Array(1024).fill('*text').join(',') + ']\n';
    for (const body of ['start: &a0 {v: 1}\n' + nested, large]) {
      expect(() => parseConfigStream('ok: true\n---\n' + body)).toThrow(/ALIAS_LIMIT/);
    }
    expect(toJS).not.toHaveBeenCalled();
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
