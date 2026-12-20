import { expect, test } from 'vitest';
import { checkLock } from './check-lock.mjs';

const entry = {
  version: '1.0.0',
  resolved: 'https://registry.npmjs.org/example/-/example-1.0.0.tgz',
  integrity: 'sha512-' + 'a'.repeat(86) + '==',
};
const lock = (value) => ({
  packages: {
    '': {},
    'node_modules/example': entry,
    'node_modules/example/node_modules/nested': value,
  },
});

test('verifies nested, development and platform-specific packages as well', () => {
  expect(checkLock(lock({ ...entry, dev: true, optional: true }))).toBe(2);
  expect(() => checkLock({})).toThrow(/incomplete/i);
  for (const missing of ['version', 'resolved', 'integrity']) {
    expect(() => checkLock(lock({ ...entry, [missing]: undefined, optional: true }))).toThrow(
      /nested/
    );
  }
  expect(() => checkLock(lock({ ...entry, integrity: 'sha512-broken' }))).toThrow(/integrity/);
});
