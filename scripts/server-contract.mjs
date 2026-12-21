// No npm dependencies. The paired CI job reads only the checked-in panel
// fixtures, a reviewed commit ID and a separate public server checkout.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export function parseServerRevision(text) {
  if (!/^[0-9a-f]{40}(?:\r?\n)?$/.test(text)) {
    throw new Error('Expected a single full commit ID in scripts/contracts/server-revision.txt');
  }
  return text.slice(0, 40);
}

export function serverRevision(root) {
  return parseServerRevision(
    readFileSync(resolve(root, 'scripts/contracts/server-revision.txt'), 'utf8')
  );
}

export function verifyServerFixtures(root, server) {
  const read = (base, name) => readFileSync(resolve(base, name), 'utf8').replaceAll('\r\n', '\n');
  const fixture = (name) => read(server, 'internal/api/testdata/' + name);
  const snapshot = read(root, 'scripts/contracts/management-routes.txt');
  if (snapshot !== fixture('management-routes.txt')) {
    throw new Error(
      'Server and panel inventories differ. Review the API diff and update the panel fixture.'
    );
  }
  const defaults = JSON.parse(read(root, 'src/contracts/server-defaults.json'));
  if (!isDeepStrictEqual(defaults, JSON.parse(fixture('server-defaults.json')))) {
    throw new Error(
      'Server defaults changed. Review model and storage defaults before updating the panel fixture.'
    );
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const root = process.cwd();
  const expected = serverRevision(root);
  const server = process.argv[2];
  if (server === '--revision') {
    console.log(expected);
  } else {
    if (!server) throw new Error('Expected the path to the paired server checkout');
    const actual = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
      cwd: server,
      encoding: 'utf8',
    }).trim();
    if (actual !== expected) throw new Error('Expected server ' + expected + ', found ' + actual);
    verifyServerFixtures(root, server);
    console.log('Matched management routes and public defaults for server ' + actual);
  }
}
