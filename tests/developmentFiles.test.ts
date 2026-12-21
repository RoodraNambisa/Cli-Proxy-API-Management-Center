import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';

test('development serves source and prebundles while protecting hidden project files', () => {
  const blocked = [
    '.env',
    'src/.env.test',
    '.git/config',
    'certs/server.pem',
    'certs/client.crt',
    '.notes',
    '.scratch/nested/notes.md',
  ];
  const allowed = ['src/main.tsx', 'node_modules/.vite/deps/react.js'];
  // Load the actual development config in Node, outside the DOM test sandbox.
  const check = `
    import { isFileLoadingAllowed, resolveConfig } from 'vite';
    const config = await resolveConfig({ envFile: false, logLevel: 'silent' }, 'serve');
    const files = process.argv.slice(1);
    console.log(JSON.stringify(files.filter(file => isFileLoadingAllowed(config, config.root + '/' + file))));
  `;
  const output = execFileSync(
    process.execPath,
    ['--input-type=module', '--eval', check, ...blocked, ...allowed],
    { encoding: 'utf8' }
  );
  expect(JSON.parse(output)).toEqual(allowed);
});
