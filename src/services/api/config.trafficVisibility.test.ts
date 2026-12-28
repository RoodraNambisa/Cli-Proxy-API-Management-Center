import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { configApi } from './config';
import { configResponse } from '../../../tests/fixtures/configResponse';
import { useConfigStore } from '@/stores/useConfigStore';

function snapshot(data: unknown, tag?: string) {
  return vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValue(configResponse(data, tag));
}

beforeEach(() => useConfigStore.getState().clearCache());
afterEach(() => {
  useConfigStore.getState().clearCache();
  vi.restoreAllMocks();
});

describe('shared traffic visibility configuration', () => {
  it('uses structured preferences when supplied by the server', async () => {
    const get = snapshot({
      'management-ui': { 'api-key-traffic': false, 'credential-traffic': true },
    });
    const data = await configApi.getConfig();
    expect(data.raw?.['management-ui']).toEqual({
      'api-key-traffic': false,
      'credential-traffic': true,
    });
    expect(get.mock.calls.map((call) => call[1].url)).toEqual(['/config']);
  });

  it('keeps the full shared column selection when preferences come from YAML', async () => {
    const columns = ['client_ip', ...Array.from({ length: 64 }, (_, i) => 'field_' + i)];
    snapshot({
      'usage-detail-columns-supported': true,
      'config-fields-supported': true,
      'usage-detail-columns-limit': 128,
    });
    vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(
      'management-ui:\n  usage-detail-columns: ' + JSON.stringify(columns)
    );
    const data = await configApi.getConfig();
    expect(data.raw?.['management-ui']).toMatchObject({ 'usage-detail-columns': columns });
  });

  it('shares and caches a YAML read, and refreshes preferences after saving', async () => {
    let yaml = 'management-ui:\n  api-key-traffic: false\n  credential-traffic: true\n';
    const json = snapshot({ debug: false });
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockImplementation(async () => yaml as never);
    const [a, b] = await Promise.all([
      useConfigStore.getState().fetchConfig(),
      useConfigStore.getState().fetchConfig(),
    ]);
    expect(a).toBe(b);
    expect(a.raw?.['management-ui']).toEqual({
      'api-key-traffic': false,
      'credential-traffic': true,
    });
    await useConfigStore.getState().fetchConfig();
    expect(json).toHaveBeenCalledOnce();
    expect(get.mock.calls.map((call) => call[1])).toEqual(['/config.yaml']);
    yaml = 'management-ui: {api-key-traffic: true, credential-traffic: false}\n';
    const updated = await useConfigStore.getState().fetchConfig(undefined, true);
    expect(updated.raw?.['management-ui']).toEqual({
      'api-key-traffic': true,
      'credential-traffic': false,
    });
  });

  it('reads YAML merge defaults without retaining the raw configuration text', async () => {
    snapshot({});
    vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(
      'defaults: &ui {api-key-traffic: false}\nmanagement-ui: {<<: *ui}\nsecret-material: fixture\n'
    );
    const data = await configApi.getConfig();
    expect(data.raw).toEqual({
      'management-ui': { 'api-key-traffic': false, 'credential-traffic': true },
    });
    expect(JSON.stringify(data)).not.toContain('fixture');
  });

  it('defaults both panels to visible when YAML omits display preferences', async () => {
    snapshot({});
    vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue('port: 8317\n');
    expect((await configApi.getConfig()).raw?.['management-ui']).toEqual({
      'api-key-traffic': true,
      'credential-traffic': true,
    });
  });

  it.each([
    '<html>not a configuration</html>',
    'management-ui: {api-key-traffic: invalid}',
    'management-ui: [false]',
    'invalid: [',
  ])('reports unreadable preferences without losing other configuration: %s', async (yaml) => {
    snapshot({ debug: true });
    vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(yaml);
    const data = await configApi.getConfig();
    expect(data.debug).toBe(true);
    expect(data.managementUIReadFailed).toBe(true);
    expect(data.raw?.['management-ui']).toBeUndefined();
  });

  it('pins both reads to a single management connection', async () => {
    const connection = {
      apiBase: 'http://fixture.invalid/v0/management',
      managementKey: 'fixture',
      timeout: 1000,
    };
    vi.spyOn(apiClient, 'captureConnection').mockReturnValueOnce(connection);
    const json = snapshot({}, '"settings"');
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockResolvedValueOnce('management-ui: {credential-traffic: false}');
    await useConfigStore.getState().fetchConfig();
    expect(json).toHaveBeenCalledOnce();
    expect(get.mock.calls.map((call) => call[1])).toEqual(['/config.yaml']);
    expect(json.mock.calls[0][0]).toBe(connection);
    expect(get.mock.calls[0][0]).toBe(connection);
    expect(get.mock.calls[0][2]?.signal).toBe(json.mock.calls[0][1].signal);
    expect(useConfigStore.getState().config?.sourceETag).toBe('"settings"');
    expect(useConfigStore.getState().config?.raw).not.toHaveProperty('sourceETag');
  });

  it('cancels a signed-out read before fetching YAML', async () => {
    const connection = {
      apiBase: 'http://old.invalid/v0/management',
      managementKey: 'fixture',
      timeout: 1000,
    };
    vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
    let finish!: () => void;
    const read = vi.spyOn(apiClient, 'requestRawAtConnection').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(configResponse({}));
        })
    );
    const yaml = vi.spyOn(apiClient, 'getAtConnection');
    const pending = useConfigStore.getState().fetchConfig();
    useConfigStore.getState().clearCache();
    finish();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(read).toHaveBeenCalledOnce();
    expect(read.mock.calls[0][0]).toBe(connection);
    expect(yaml).not.toHaveBeenCalled();
    expect(useConfigStore.getState().config).toBeNull();
  });
});

describe('credential cost preferences', () => {
  it('uses the structured setting without another read', async () => {
    const raw = {
      'credential-usage-cost-supported': true,
      'management-ui': { 'credential-usage-cost': true, 'credential-traffic': false },
    };
    const get = snapshot(raw);
    const yaml = vi.spyOn(apiClient, 'getAtConnection');
    expect((await configApi.getConfig()).raw).toEqual(raw);
    expect(get.mock.calls.map((call) => call[1].url)).toEqual(['/config']);
    expect(yaml).not.toHaveBeenCalled();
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
      snapshot({ 'credential-usage-cost-supported': flag });
      vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(yaml);
      const preferences = (await configApi.getConfig()).raw?.['management-ui'] as Record<
        string,
        unknown
      >;
      expect(preferences['credential-usage-cost']).toBe(expected);
      expect(preferences['credential-traffic']).toBe(false);
    }
  );
});
