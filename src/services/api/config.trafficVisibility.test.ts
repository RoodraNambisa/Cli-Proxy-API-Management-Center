import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { configApi } from './config';
import { useConfigStore } from '@/stores/useConfigStore';

beforeEach(() => useConfigStore.getState().clearCache());
afterEach(() => { useConfigStore.getState().clearCache(); vi.restoreAllMocks(); });

describe('shared traffic visibility configuration', () => {
  it('uses structured preferences when supplied by the server', async () => {
    const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({
      'management-ui': { 'api-key-traffic': false, 'credential-traffic': true },
    });
    const data = await configApi.getConfig();
    expect(data.raw?.['management-ui']).toEqual({ 'api-key-traffic': false, 'credential-traffic': true });
    expect(get.mock.calls.map(call => call[1])).toEqual(['/config']);
  });

  it('shares and caches a YAML read, and refreshes preferences after saving', async () => {
    let yaml = 'management-ui:\n  api-key-traffic: false\n  credential-traffic: true\n';
    const get = vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async (_connection, path) =>
      (path === '/config' ? { debug: false } : yaml) as never);
    const [a, b] = await Promise.all([
      useConfigStore.getState().fetchConfig(),
      useConfigStore.getState().fetchConfig(),
    ]);
    expect(a).toBe(b);
    expect(a.raw?.['management-ui']).toEqual({ 'api-key-traffic': false, 'credential-traffic': true });
    await useConfigStore.getState().fetchConfig();
    expect(get.mock.calls.map(call => call[1])).toEqual(['/config', '/config.yaml']);
    yaml = 'management-ui: {api-key-traffic: true, credential-traffic: false}\n';
    const updated = await useConfigStore.getState().fetchConfig(undefined, true);
    expect(updated.raw?.['management-ui']).toEqual({ 'api-key-traffic': true, 'credential-traffic': false });
  });

  it('reads YAML merge defaults without retaining the raw configuration text', async () => {
    vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async (_connection, path) =>
      (path === '/config' ? {} : 'defaults: &ui {api-key-traffic: false}\nmanagement-ui: {<<: *ui}\nsecret-material: fixture\n') as never);
    const data = await configApi.getConfig();
    expect(data.raw).toEqual({ 'management-ui': { 'api-key-traffic': false, 'credential-traffic': true } });
    expect(JSON.stringify(data)).not.toContain('fixture');
  });

  it('defaults both panels to visible when YAML omits display preferences', async () => {
    vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async (_connection, path) =>
      (path === '/config' ? {} : 'port: 8317\n') as never);
    expect((await configApi.getConfig()).raw?.['management-ui']).toEqual({
      'api-key-traffic': true, 'credential-traffic': true,
    });
  });

  it.each(['<html>not a configuration</html>', 'management-ui: {api-key-traffic: invalid}', 'management-ui: [false]', 'invalid: ['])(
    'reports unreadable preferences without losing other configuration: %s', async (yaml) => {
      vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async (_connection, path) =>
        (path === '/config' ? { debug: true } : yaml) as never);
      const data = await configApi.getConfig();
      expect(data.debug).toBe(true);
      expect(data.managementUIReadFailed).toBe(true);
      expect(data.raw?.['management-ui']).toBeUndefined();
    }
  );

  it('pins both reads to a single management connection', async () => {
    const connection = { apiBase: 'http://fixture.invalid/v0/management', managementKey: 'fixture', timeout: 1000 };
    vi.spyOn(apiClient, 'captureConnection').mockReturnValueOnce(connection);
    const get = vi.spyOn(apiClient, 'getAtConnection')
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce('management-ui: {credential-traffic: false}');
    await useConfigStore.getState().fetchConfig();
    expect(get.mock.calls.map(call => call[1])).toEqual(['/config', '/config.yaml']);
    expect(get.mock.calls.every(call => call[0] === connection)).toBe(true);
    expect(get.mock.calls[0][2]?.signal).toBe(get.mock.calls[1][2]?.signal);
  });

  it('cancels a signed-out read before fetching YAML', async () => {
    const connection = { apiBase: 'http://old.invalid/v0/management', managementKey: 'fixture', timeout: 1000 };
    vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
    let finish!: (value: unknown) => void;
    const get = vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async (_connection, path) =>
      path === '/config' ? new Promise(resolve => { finish = resolve; }) as never
        : 'management-ui: {credential-traffic: false}\n' as never);
    const pending = useConfigStore.getState().fetchConfig();
    useConfigStore.getState().clearCache();
    finish({});
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls.every(call => call[0] === connection)).toBe(true);
    expect(useConfigStore.getState().config).toBeNull();
  });
});

describe('credential cost preferences', () => {
  it('uses the structured setting without another read', async () => {
    const raw = {
      'credential-usage-cost-supported': true,
      'management-ui': { 'credential-usage-cost': true, 'credential-traffic': false },
    };
    const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(raw);
    expect((await configApi.getConfig()).raw).toEqual(raw);
    expect(get.mock.calls.map((call) => call[1])).toEqual(['/config']);
  });

  it.each([
    [true, 'true', true],
    [true, '"true"', false],
    [true, 'false', false],
    ['true', 'true', undefined],
    [false, 'true', undefined],
  ])(
    'reads only boolean opt-ins from YAML with support %s and value %s',
    async (flag, value, expected) => {
      const yaml =
        'management-ui: {credential-traffic: false, credential-usage-cost: ' + value + '}';
      vi.spyOn(apiClient, 'getAtConnection').mockImplementation(
        async (_, path) =>
          (path === '/config' ? { 'credential-usage-cost-supported': flag } : yaml) as never
      );
      const preferences = (await configApi.getConfig()).raw?.['management-ui'] as Record<
        string,
        unknown
      >;
      expect(preferences['credential-usage-cost']).toBe(expected);
      expect(preferences['credential-traffic']).toBe(false);
    }
  );
});
