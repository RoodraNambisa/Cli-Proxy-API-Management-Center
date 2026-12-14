import { expect, test, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { logsApi } from '@/services/api/logs';

test('uses management-relative routes, opaque IDs, explicit offsets and separate redacted export', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
  const raw = vi
    .spyOn(apiClient, 'getRaw')
    .mockResolvedValue({ data: new Blob([]) } as Awaited<ReturnType<typeof apiClient.getRaw>>);
  const { signal } = new AbortController();
  const query = { kind: 'error' as const, request_id: 'deadbeef', limit: 50, cursor: 'next&page' };
  await logsApi.status(signal);
  await logsApi.fetchLogs({ cursor: 'opaque/offset', limit: 10000 }, signal);
  await logsApi.requests(query, signal);
  await logsApi.request('file=/a', signal);
  await logsApi.part('file=/a', 'section #1', 1130, signal);
  await logsApi.exportRequest('file=/a', signal);
  expect(get.mock.calls.map(([url]) => url)).toEqual([
    '/logs/status',
    '/logs',
    '/logs/requests',
    '/logs/requests/file%3D%2Fa',
    '/logs/requests/file%3D%2Fa/parts/section%20%231',
  ]);
  expect(get.mock.calls.every(([, options]) => options?.signal === signal)).toBe(true);
  expect(get.mock.calls[1][1]?.params).toEqual({ cursor: 'opaque/offset', limit: 10000 });
  expect(get.mock.calls[2][1]?.params).toEqual(query);
  expect(get.mock.calls[4][1]?.params).toEqual({ offset: 1130, limit: 65536 });
  expect(raw).toHaveBeenCalledWith(
    '/logs/requests/file%3D%2Fa/export',
    expect.objectContaining({ signal, responseType: 'blob' })
  );
  expect(() => logsApi.request('..')).toThrow();
  expect(() => logsApi.part('id', '.', 0)).toThrow();
});

test('sends a typed preview and a versioned execute request without affecting legacy system cleanup', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});
  const rules = { kind: 'main' as const, older_than_days: 1, max_storage_megabytes: 2 };
  const { signal } = new AbortController();
  await logsApi.previewPrune(rules, signal);
  await logsApi.prune({ ...rules, version: 'preview' }, signal);
  expect(post).toHaveBeenNthCalledWith(
    1,
    '/logs/prune/preview',
    rules,
    expect.objectContaining({ signal })
  );
  expect(post).toHaveBeenNthCalledWith(
    2,
    '/logs/prune',
    { ...rules, version: 'preview' },
    expect.objectContaining({ signal })
  );
});
