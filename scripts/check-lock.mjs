// Deliberately no third-party imports. This runs before npm installs the dependencies.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function checkLock(lock) {
  const packages = Object.entries(lock.packages ?? {}).filter(([name]) => name !== '');
  if (!packages.length || !lock.packages['']) throw new Error('Incomplete npm lockfile');
  for (const [name, entry] of packages) {
    if (!entry?.version || !/^https:\/\/[^/]+\/.+/.test(entry.resolved ?? '')) {
      throw new Error('Missing version or HTTPS tarball for ' + name);
    }
    if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity ?? '')) {
      throw new Error('Missing SHA-512 integrity for ' + name);
    }
  }
  return packages.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  console.log(checkLock(lock), 'packages have pinned downloads and SHA-512 integrity');
}
