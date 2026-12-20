import { expect, test } from 'vitest';
import { cycles, runtimeImports } from './imports.mjs';

test('tracks value imports, re-exports and side effects, excluding types and async imports', () => {
  const names = runtimeImports(
    'cache.ts',
    `
    import type { User } from './types';
    import { Token } from './contracts';
    import { run } from '@/tasks';
    import './install';
    export { reset } from './reset';
    export function load(u: User, t: Token) { return run(u, t, () => import('./lazy')); }
  `
  );
  expect(names).toEqual(['@/tasks', './install', './reset']);
});

test('finds back edges and self imports without flagging repeated imports', () => {
  const graph = new Map([
    ['auth', ['models', 'usage']],
    ['models', ['auth', 'client']],
    ['usage', ['client', 'session']],
    ['session', ['auth']],
    ['client', []],
    ['self', ['self']],
  ]);
  expect(cycles(graph)).toEqual([
    ['auth', 'models', 'auth'],
    ['auth', 'usage', 'session', 'auth'],
    ['self', 'self'],
  ]);
  graph.set('auth', []);
  graph.delete('self');
  expect(cycles(graph)).toEqual([]);
});
