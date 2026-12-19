import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { effectiveYamlNode, readYamlInteger } from './yamlScalar';

describe('server-compatible YAML scalars', () => {
  it('uses explicit keys before aliases and resolves the original number spelling', () => {
    const doc = parseDocument(`a: &a {status-code: 0100}
b: &b {status-code: 600}
merged: {<<: [*a, *b]}
explicit: {<<: *a, status-code: 529}
`);
    expect(readYamlInteger(doc, 'merged.status-code')).toBe(64);
    expect(readYamlInteger(doc, 'explicit.status-code')).toBe(529);
  });

  it('terminates a recursive merge and still finds subsequent branches', () => {
    const doc = parseDocument('value: &v {<<: [*v, {count: 400}]}');
    expect(effectiveYamlNode(doc, 'value.missing')).toBeUndefined();
    expect(readYamlInteger(doc, 'value.count')).toBe(400);
  });

  it('distinguishes absent, explicit zero and non-integral syntax', () => {
    const doc = parseDocument('a: 0\nb: 429.0\nc: "429"\nd: !!float 429');
    expect(readYamlInteger(doc, 'a')).toBe(0);
    for (const name of ['b', 'c', 'd']) expect(readYamlInteger(doc, name)).toBeNull();
    expect(readYamlInteger(doc, 'e')).toBeUndefined();
  });
});
