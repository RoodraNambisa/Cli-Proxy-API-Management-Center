import { expect, it } from 'vitest';
import { CredentialSelectionChanged, selectedRevisions } from './selection';

it('accepts legacy lists but never drops a partial or malformed selection', () => {
  const rows = new Map([
    ['a', { credential_revision: 'v1' }],
    ['b', {}],
    ['c', { credential_revision: ' ' }],
  ]);
  expect(selectedRevisions(['b'], rows)).toBeUndefined();
  expect(selectedRevisions([], rows)).toBeUndefined();
  for (const names of [['a', 'b'], ['b', 'a'], ['c'], ['a', 'missing']]) {
    expect(() => selectedRevisions(names, rows)).toThrow(CredentialSelectionChanged);
  }
});

it('captures only selected names including object property names', () => {
  const rows = new Map([
    ['__proto__', { credential_revision: 'v1' }],
    ['outside', { credential_revision: 'ignored' }],
  ]);
  const result = selectedRevisions(['__proto__'], rows);
  rows.get('__proto__')!.credential_revision = 'v2';
  expect(JSON.stringify(result)).toBe('{"__proto__":"v1"}');
});
