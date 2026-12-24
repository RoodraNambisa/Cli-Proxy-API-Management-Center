import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { analyze, declaredImports, dependencies } from './imports.mjs';
import { violations } from './import-boundaries.mjs';

function inspect(fixtures) {
  const dir = mkdtempSync(join(tmpdir(), 'panel-imports-'));
  try {
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] }, moduleResolution: 'bundler' },
        include: ['src'],
      })
    );
    for (const [file, body] of Object.entries(fixtures)) {
      const target = join(dir, 'src', file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, body);
    }
    return analyze(dependencies(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('reads type queries, lazy imports and re-exports without treating strings as edges', () => {
  expect([
    ...declaredImports(
      'a.ts',
      `
     type Id = import('./schema').Id;
     import model = require('./model');
     const fake = "import('./ignored')";
     const lazy = () => import('./loader');
     export type { Id } from './schema';
     export * from './other';
  `
    ),
  ]).toEqual(['./schema', './model', './loader', './other']);
});

test('session and task policy cannot reach transport through a barrel or type import', () => {
  const result = inspect({
    'services/api/managementSession.ts': "import type {Wire} from './shared';",
    'services/api/shared.ts': "export type {Wire} from './client';",
    'services/api/client.ts': 'export type Wire = unknown;',
    'services/api/taskAdapter.ts': "import './taskRequests';",
    'services/api/taskRequests.ts': 'export {};',
  });
  expect(result.issues.join('\n')).toContain(
    'src/services/api/managementSession.ts -> src/services/api/shared.ts -> src/services/api/client.ts'
  );
  expect(result.issues.join('\n')).toContain(
    'src/services/api/taskAdapter.ts -> src/services/api/taskRequests.ts'
  );
  expect(violations(new Map([['src/services/api/requestSignal.ts', ['axios']]]))).toHaveLength(1);
  expect(
    violations(
      new Map([
        ['src/services/api/taskRequests.ts', ['src/services/api/taskAdapter.ts']],
        ['src/services/api/client.ts', ['src/services/api/managementSession.ts']],
      ])
    )
  ).toEqual([]);
});

test('reports a feature cycle across different files, a barrel, types and a lazy import', () => {
  const result = inspect({
    'features/a/read.ts': "import type { T } from '@/shared';",
    'shared/index.ts': "export type {T} from '@/features/b/type';",
    'features/b/type.ts': 'export type T=number;',
    'features/b/run.ts': "export const open = () => import('../c/run');",
    'features/c/run.ts': "import '../a/other';",
    'features/a/other.ts': 'export {}',
  });
  expect(result.runtimeCycles).toBe(0);
  expect(result.featureCycles).toBe(1);
  expect(result.issues.join('\n')).toContain(
    'src/features/a/read.ts -> src/shared/index.ts -> src/features/b/type.ts'
  );
  expect(result.issues.join('\n')).toContain('src/features/b/run.ts -> src/features/c/run.ts');
});

test('detects a style dependency on the feature importing a component', () => {
  const result = inspect({
    'features/a/screen.ts': "import '../b/field';",
    'features/b/field.ts': "import styles from '@/features/a/styles.module.scss';",
  });
  expect(result.featureCycles).toBe(1);
  expect(result.issues.join('\n')).toContain('src/features/a/styles.module.scss');
});

test('allows local type cycles, shared helpers and tests importing a page', () => {
  const result = inspect({
    'features/a/type.ts': "export type X=import('./schema').X;",
    'features/a/schema.ts': "import type { X as Y } from './type'; export type X=number;",
    'features/a/test.test.ts': "import '@/pages/editor';",
    'features/b/field.ts': "import '@/features/a/schema';",
    'pages/editor.ts': "import '@/features/a/type';",
  });
  expect(result.modules).toBe(4);
  expect(result.declaredCycles).toHaveLength(1);
  expect(result.issues).toEqual([]);
});

test('type declarations may import a shape without executing the implementation', () => {
  const result = inspect({
    'types/form.ts': "import type { Form } from '@/utils/editor'; export type Draft = Form;",
    'types/row.ts': "export { nextRow } from '@/utils/editor';",
    'utils/editor.ts': 'export type Form = string; export const nextRow = () => 1;',
  });
  expect(result.issues).toEqual([
    'Type module loads implementation: src/types/row.ts -> src/utils/editor.ts',
  ]);
});

test.each([
  ['components/quota/providers/items.ts', 'components/quota/Card.tsx'],
  ['features/config/document/form.ts', 'features/config/Editor.tsx'],
  ['features/auth/hooks/useCredentials.ts', 'features/auth/Card.tsx'],
  ['features/editor/rowDraft.ts', 'features/editor/Field.tsx'],
  ['services/api/client.ts', 'features/auth/session.ts'],
  ['stores/things.ts', 'pages/Page.tsx'],
  ['features/data/rows.ts', 'router/routes.tsx'],
  ['components/ui/Text.tsx', 'components/data/Row.tsx'],
  ['domain/price.ts', 'services/api/price.ts'],
  ['types/config.ts', 'i18n/index.ts'],
])('reports hidden dependency from %s into %s', (file, target) => {
  const route = ['src/' + file, 'src/shared/index.ts', 'src/' + target];
  const diagnostics = violations(
    new Map([
      [route[0], [route[1]]],
      [route[1], [route[2]]],
    ])
  );
  expect(diagnostics.join('\n')).toContain(route.join(' -> '));
});

test('keeps adapters out of domain logic and UI frameworks out of data modules', () => {
  expect(
    violations(
      new Map([
        ['src/domain/a.ts', ['axios']],
        ['src/utils/b.ts', ['zustand/vanilla']],
        ['src/services/c.ts', ['react']],
      ])
    )
  ).toHaveLength(3);
});
