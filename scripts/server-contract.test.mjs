import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { parseServerRevision, verifyServerFixtures } from './server-contract.mjs';

test('pinned pair verification requires a single immutable revision', () => {
  const sha = 'abc0123456'.repeat(4);
  expect(parseServerRevision(sha + '\r\n')).toBe(sha);
  for (const invalid of [
    '',
    'main',
    sha.slice(0, 12),
    sha + '\nother=value',
    sha + '\n\n',
    'g'.repeat(40),
  ]) {
    expect(() => parseServerRevision(invalid)).toThrow('full commit ID');
  }
});

test('fixture comparison rejects either kind of server drift independently', () => {
  const root = mkdtempSync(join(tmpdir(), 'panel-pair-'));
  try {
    const fixtures = join(root, 'server/internal/api/testdata');
    for (const dir of [fixtures, join(root, 'scripts/contracts'), join(root, 'src/contracts')])
      mkdirSync(dir, { recursive: true });
    const verify = () => verifyServerFixtures(root, join(root, 'server'));
    const routes = join(fixtures, 'management-routes.txt');
    const defaults = join(fixtures, 'server-defaults.json');
    writeFileSync(join(root, 'scripts/contracts/management-routes.txt'), 'GET /one read\r\n');
    writeFileSync(
      join(root, 'src/contracts/server-defaults.json'),
      '{"image":["one"],"enabled":false}'
    );
    writeFileSync(defaults, '{"enabled":false,"image":["one"]}');
    writeFileSync(routes, 'POST /one read\n');
    expect(verify).toThrow('inventories differ');
    writeFileSync(routes, 'GET /one read\n');
    expect(verify).not.toThrow();
    writeFileSync(defaults, '{"enabled":true,"image":["one"]}');
    expect(verify).toThrow('defaults changed');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
