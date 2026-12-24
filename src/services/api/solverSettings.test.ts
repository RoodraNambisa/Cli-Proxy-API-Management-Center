import { expect, it, vi } from 'vitest';
import { chatGptWebApi } from './chatgptWeb';

const client = vi.hoisted(() => ({
  getRaw: vi.fn(),
  requestRaw: vi.fn(),
  getAtConnection: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: client }));

it('keeps a strong config version outside the writable solver settings', async () => {
  const signal = new AbortController().signal;
  const config = { enabled: false };
  client.getRaw.mockResolvedValue({ data: { config, status: null }, headers: { etag: '"first"' } });
  client.requestRaw.mockResolvedValue({ headers: { etag: '"next"' } });
  const draft = await chatGptWebApi.getSentinelSolver(signal);
  expect(draft.etag).toBe('"first"');
  expect(client.getRaw).toHaveBeenCalledWith('/sentinel-solver', { signal });
  const updated = await chatGptWebApi.patchSentinelSolver(draft.config, draft.etag, signal);
  expect(client.requestRaw).toHaveBeenCalledWith({
    method: 'PATCH',
    url: '/sentinel-solver',
    data: config,
    headers: { 'If-Match': '"first"' },
    signal,
  });
  expect(updated).toBe('"next"');
});

it('keeps legacy servers writable without inventing a version', async () => {
  client.getRaw.mockResolvedValue({
    data: { config: { enabled: false }, status: null },
    headers: {},
  });
  client.requestRaw.mockResolvedValue({ headers: {} });
  const draft = await chatGptWebApi.getSentinelSolver();
  expect(draft.etag).toBeUndefined();
  await chatGptWebApi.patchSentinelSolver(draft.config, draft.etag);
  expect(client.requestRaw.mock.lastCall?.[0].headers).toBeUndefined();
});

it('reads the embedded Web settings at the original connection with a cancel signal', async () => {
  const connection = { apiBase: '/fixture', managementKey: '', timeout: 1200, generation: 1 };
  const signal = new AbortController().signal;
  await chatGptWebApi.getSentinel(connection, signal);
  expect(client.getAtConnection).toHaveBeenCalledWith(connection, '/chatgpt-web/sentinel', {
    signal,
  });
});
