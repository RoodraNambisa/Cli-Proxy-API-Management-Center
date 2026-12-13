import { beforeEach, expect, it, vi } from 'vitest';
import { configFileApi } from './configFile';
import { ConfigWriteVersion, isConfigConflict, strongConfigETag } from './configVersion';

const client = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'fixture', managementKey: 'fixture', timeout: 500 }),
  requestRawAtConnection: vi.fn(),
  putAtConnection: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: client }));
vi.mock('./routingCredentials', () => ({ requireRoutingCredentialSupport: vi.fn() }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));

beforeEach(() => vi.clearAllMocks());
const yaml = '# preserved\nrequest-retry: 1\n';
it('binds the YAML body and ETag to the same server, then chains only successful writes', async () => {
  const connection = client.captureConnection();
  const signal = new AbortController().signal;
  const read = vi.fn();
  client.requestRawAtConnection.mockResolvedValueOnce({ data: yaml, headers: { etag: '"first"' } });
  expect(await configFileApi.fetchConfigYaml(connection, signal, read)).toBe(yaml);
  expect(read).toHaveBeenCalledWith('"first"', 'utf-8');
  const version = new ConfigWriteVersion(connection, '"first"', signal);
  client.requestRawAtConnection.mockResolvedValueOnce({ data: {}, headers: { etag: '"second"' } });
  await configFileApi.saveConfigYaml(yaml, { connection, version, signal });
  expect(version.matchesSnapshot('"second"')).toBe(true);
  expect(version.matchesSnapshot('"first"')).toBe(false);
  expect(version.matchesSnapshot(undefined)).toBe(false);
  expect(client.requestRawAtConnection).toHaveBeenLastCalledWith(
    connection,
    expect.objectContaining({
      signal,
      method: 'PUT',
      url: '/config.yaml',
      data: yaml,
      headers: expect.objectContaining({
        'If-Match': '"first"',
        'Content-Type': 'application/yaml',
      }),
    })
  );
  client.requestRawAtConnection.mockRejectedValueOnce({ status: 412 });
  await expect(version.write('PATCH', '/debug', {})).rejects.toMatchObject({ status: 412 });
  expect(client.requestRawAtConnection).toHaveBeenLastCalledWith(
    connection,
    expect.objectContaining({ headers: { 'If-Match': '"second"' } })
  );
  await expect(version.write('PATCH', '/debug', {})).rejects.toMatchObject({ status: 412 });
  expect(client.requestRawAtConnection).toHaveBeenCalledTimes(3);
  expect(client.putAtConnection).not.toHaveBeenCalled();
});

it('retains legacy writes and never promotes weak validators or unrelated conflicts', async () => {
  const connection = client.captureConnection();
  expect(strongConfigETag({ etag: 'W/"old"' })).toBeUndefined();
  expect(strongConfigETag({ ETag: '"strong"' })).toBe('"strong"');
  expect(isConfigConflict({ status: 409, data: { error: 'config_changed' } })).toBe(true);
  expect(isConfigConflict({ status: 409, data: { error: 'busy' } })).toBe(false);
  await configFileApi.saveConfigYaml(yaml, { connection });
  expect(client.putAtConnection).toHaveBeenCalledWith(
    connection,
    '/config.yaml',
    yaml,
    expect.anything()
  );
  expect(client.putAtConnection.mock.calls[0][3].headers).not.toHaveProperty('If-Match');
});

it('does not fall back to an unconditional panel write if the next ETag is missing', async () => {
  const v = new ConfigWriteVersion(
    client.captureConnection(),
    '"v1"',
    new AbortController().signal
  );
  client.requestRawAtConnection.mockResolvedValueOnce({ data: {}, headers: {} });
  await v.write('PATCH', '/debug', {});
  expect(v.matchesSnapshot(undefined)).toBe(false);
  await expect(v.write('PATCH', '/debug', {})).rejects.toMatchObject({ status: 412 });
  expect(client.requestRawAtConnection).toHaveBeenCalledTimes(1);
});
