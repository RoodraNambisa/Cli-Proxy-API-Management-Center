import { expect, it } from 'vitest';
import type { AuthFileItem } from '@/types';
import { credentialSearch, matchesCredential, sortedCredentials } from './credentialList';

it('treats all punctuation but * as literal and keeps wildcard parts on a single line and field', () => {
  expect(credentialSearch(' ')).toBeUndefined();
  expect(credentialSearch('***')?.('')).toBe(true);
  expect(credentialSearch('  a+***[b]  ')?.('a+test[B].json')).toBe(true);
  expect(credentialSearch('a*b')?.('b-a')).toBe(false);
  expect(credentialSearch('a*b')?.('a\nb')).toBe(false);
  expect(credentialSearch('aa*aa')?.('aaa')).toBe(false);
  expect(credentialSearch('a*'.repeat(500) + 'z')?.('a'.repeat(4096))).toBe(false);
  const item = { name: 'alpha.json', email: 'beta@example.test', auth_index: '1234ff' };
  expect(matchesCredential(item, credentialSearch('alpha*beta')!)).toBe(false);
  expect(matchesCredential(item, credentialSearch('12*FF')!)).toBe(true);
  expect(matchesCredential(item, credentialSearch('b*example')!)).toBe(true);
});
it('sorts fill positions without rounding and keeps unknown positions after ranked entries', () => {
  const row = (name: string, position: string, priority = 0): AuthFileItem => ({
    name,
    priority,
    fill_order: { position, record_id: name, joined_sequence: position },
  });
  const items = [
    row('later', '9007199254740993'),
    row('before', '9007199254740992'),
    row('bad', 'n/a'),
    row('zero', '0'),
    row('first', '01'),
    row('priority', '0', 5),
  ];
  expect(sortedCredentials(items, 'fill-order').map((row) => row.name)).toEqual([
    'priority',
    'first',
    'before',
    'later',
    'bad',
    'zero',
  ]);
  expect(items[0].name).toBe('later');
});
