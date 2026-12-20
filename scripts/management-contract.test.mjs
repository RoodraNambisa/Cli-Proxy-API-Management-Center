import { expect, test } from 'vitest';
import ts from 'typescript';
import { readRoutes, findRoute, callsIn } from './management-contract.mjs';

const routes = readRoutes(
  [
    '# Method path operationId',
    'GET /model-definitions/:channel listModels',
    'GET /model-definitions/status getStatus',
    'GET /config/*path getField',
    'POST /config updateConfig',
    'POST /jobs/:job/cancel stopJob',
  ].join('\n')
);

test('matches method and route shape with Gin precedence', () => {
  expect(findRoute(routes, 'GET', '/model-definitions/status?force=1')?.id).toBe('getStatus');
  expect(findRoute(routes, 'GET', '/model-definitions/{}')?.id).toBe('listModels');
  expect(findRoute(routes, 'GET', '/config/usage/price')?.id).toBe('getField');
  expect(findRoute(routes, 'GET', '/config')).toBeUndefined();
  expect(findRoute(routes, 'GET', '/config/')).toBeUndefined();
  expect(findRoute(routes, 'GET', '/jobs/1/cancel')).toBeUndefined();
  expect(findRoute(routes, 'POST', '/jobs/1/2/cancel')).toBeUndefined();
  expect(findRoute(routes, 'POST', '/jobs/1/cancelled')).toBeUndefined();
  expect(findRoute(routes, 'POST', '/jobs//cancel')).toBeUndefined();
});

test('keeps template suffixes, conditional paths, connection snapshots and raw requests', () => {
  const source = ts.createSourceFile(
    'example.ts',
    [
      'apiClient.get<T>(condition?"/config/usage":"/config/ui")',
      'apiClient.postAtConnection(scope,`/jobs/${encodeURIComponent(id)}/cancel`)',
      'apiClient.requestRaw({method:"GET",url:"/model-definitions/status?hide=1"})',
      'apiClient.get(path)',
      'client.get("/not-management")',
    ].join('\n'),
    ts.ScriptTarget.Latest,
    true
  );
  expect(callsIn(source).map((c) => [c.method, c.path])).toEqual([
    ['GET', '/config/usage'],
    ['GET', '/config/ui'],
    ['POST', '/jobs/{}/cancel'],
    ['GET', '/model-definitions/status'],
    ['GET', '{}'],
  ]);
});

test('fails closed on malformed route inventories', () => {
  expect(() => readRoutes('')).toThrow();
  expect(() => readRoutes('GET /missing-operation-id')).toThrow();
});
