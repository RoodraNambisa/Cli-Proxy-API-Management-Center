import type { AxiosAdapter, CreateAxiosDefaults } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatGptWebApi } from './chatgptWeb';
import { apiClient } from './client';
import { historyStorageApi } from './historyStorage';

// Run the real request interceptors, but replace the transport for every client in this suite.
const adapter = vi.hoisted(() => vi.fn<AxiosAdapter>());
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: CreateAxiosDefaults) => actual.default.create({ ...config, adapter }),
    },
  };
});

const first = {
  apiBase: 'https://first.invalid',
  managementAccessPath: '/panel',
  managementKey: '',
  timeout: 2500,
};
const second = { ...first, apiBase: 'https://second.invalid', timeout: 5000 };
const policy = { older_than_days: 5, max_storage_megabytes: 64 };
const id = 'image/a b';

describe('system task and log connections', () => {
  beforeEach(() => {
    apiClient.setConfig(first);
    adapter.mockReset().mockImplementation(async (config) => {
      const responses: Record<string, unknown> = {
        get: { active: 1, tasks: [{ id, status: 'running' }, {}] },
        delete: { status: 'canceling' },
        post: { removed_files: 2, removed_bytes: 120, failed_files: 0 },
      };
      const data = responses[config.method ?? ''];
      if (!data) throw new Error('Unexpected request method');
      return { config, data, status: 200, statusText: 'OK', headers: {} };
    });
  });

  afterEach(() => {
    apiClient.setConfig({ apiBase: '', managementAccessPath: '', managementKey: '' });
  });

  it.each([{ id: 'different', status: 'canceling' }, { id, status: 'running' }, {}])(
    'rejects a misleading image cancellation result %o',
    async (data) => {
      adapter.mockImplementationOnce(async (config) => ({
        config,
        data,
        status: 202,
        statusText: 'Accepted',
        headers: {},
      }));
      await expect(chatGptWebApi.cancelImageTask(id)).rejects.toMatchObject({
        code: 'invalid_task_response',
      });
    }
  );

  it('accepts the acknowledgement for a task already canceled', async () => {
    const data = { id, status: 'already_canceled' };
    adapter.mockImplementationOnce(async (config) => ({
      config,
      data,
      status: 202,
      statusText: 'Accepted',
      headers: {},
    }));
    await expect(chatGptWebApi.cancelImageTask(id)).resolves.toEqual(data);
  });

  it.each(['explicit snapshot', 'legacy call'])(
    'sends requests to the original server with %s',
    async (mode) => {
      const { signal } = new AbortController();
      const scope = apiClient.captureConnection();
      if (mode === 'explicit snapshot') apiClient.setConfig(second);
      const requests =
        mode === 'explicit snapshot'
          ? ([
              chatGptWebApi.getImageTasks(signal, scope),
              chatGptWebApi.cancelImageTask(id, scope),
              historyStorageApi.pruneLogs(policy, scope),
            ] as const)
          : ([
              chatGptWebApi.getImageTasks(signal),
              chatGptWebApi.cancelImageTask(id),
              historyStorageApi.pruneLogs(policy),
            ] as const);
      // Change the active connection before Axios runs the queued request interceptors.
      apiClient.setConfig(second);
      const [list, canceled, logs] = await Promise.all(requests);
      expect(adapter).toHaveBeenCalledTimes(3);
      for (const [config] of adapter.mock.calls) {
        expect(config.baseURL).toBe('https://first.invalid/panel/v0/management');
        expect(config.timeout).toBe(first.timeout);
      }
      const calls = adapter.mock.calls.map(([config]) => config);
      const get = calls.find((config) => config.method === 'get');
      const remove = calls.find((config) => config.method === 'delete');
      const post = calls.find((config) => config.method === 'post');
      expect(get?.url).toBe('/chatgpt-web/image-tasks');
      expect(get?.signal).toBe(signal);
      expect(remove?.url).toBe('/chatgpt-web/image-tasks/image%2Fa%20b');
      expect(post?.url).toBe('/logs/prune');
      expect(JSON.parse(post?.data)).toEqual(policy);
      expect(list).toMatchObject({ active: 1, tasks: [{ id, status: 'running' }] });
      expect(canceled).toEqual({ id, status: 'canceling' });
      expect(logs).toMatchObject({ removed_files: 2, removed_bytes: 120, failed_files: 0 });
    }
  );

  it('supports signal-free reads and respects an aborted signal on a bound read', async () => {
    const scope = apiClient.captureConnection();
    apiClient.setConfig(second);
    await chatGptWebApi.getImageTasks();
    await chatGptWebApi.getImageTasks(undefined, scope);
    expect(adapter.mock.calls.map(([config]) => config.baseURL)).toEqual([
      apiClient.captureConnection().apiBase,
      scope.apiBase,
    ]);
    const controller = new AbortController();
    controller.abort();
    await expect(chatGptWebApi.getImageTasks(controller.signal, scope)).rejects.toThrow();
    expect(adapter).toHaveBeenCalledTimes(2);
  });
});
