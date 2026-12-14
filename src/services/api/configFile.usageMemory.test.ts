import { beforeEach, expect, it, vi } from 'vitest';
import { configFileApi } from './configFile';

const client = vi.hoisted(() => ({
  captureConnection: vi.fn(),
  getAtConnection: vi.fn(),
  putAtConnection: vi.fn(),
  put: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: client }));
vi.mock('./routingCredentials', () => ({ requireRoutingCredentialSupport: vi.fn() }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));

const connection = { apiBase: 'fixture', managementKey: 'fixture', generation: 1 };
const count = 'usage-statistics-memory-max-details';
const days = 'usage-statistics-memory-retention-days';
const supported = { 'usage-memory-retention-supported': true };

beforeEach(() => {
  vi.clearAllMocks();
  client.captureConnection.mockReturnValue(connection);
  client.getAtConnection.mockResolvedValue(supported);
});

it.each([undefined, false, 'true', 1])('rejects memory edits with capability %s', async (flag) => {
  client.getAtConnection.mockResolvedValue({ 'usage-memory-retention-supported': flag });
  const yaml = `limits: &limits {${days}: 7}\n<<: *limits\n`;
  await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow('usage_memory_upgrade');
  await expect(configFileApi.saveConfigYaml(`${count}: 0\n`)).rejects.toThrow(
    'usage_memory_upgrade'
  );
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});

it('checks an explicit override even if the inherited limit is identical', async () => {
  const previousContent = `limits: &limits {${days}: 7}\n<<: *limits\n`;
  client.getAtConnection.mockResolvedValue({});
  await expect(
    configFileApi.saveConfigYaml(previousContent + days + ': 7\n', { previousContent })
  ).rejects.toThrow('usage_memory_upgrade');
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});

it('shares a same-connection capability check and leaves the source unchanged', async () => {
  const yaml = `usage-correlation-id-mode: masked\n${count}: 2147483647 # max\n${days}: 36500\n`;
  client.getAtConnection.mockResolvedValue({ ...supported, 'usage-correlation-id-mode': 'masked' });
  await configFileApi.saveConfigYaml(yaml);
  expect(client.getAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config',
    expect.anything()
  );
  expect(client.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    yaml,
    expect.anything()
  );
});

it('cannot write if the checked server changed', async () => {
  client.getAtConnection.mockImplementationOnce(async () => {
    client.captureConnection.mockReturnValue({ ...connection, generation: 2 });
    return supported;
  });
  await expect(configFileApi.saveConfigYaml(`${days}: 3\n`)).rejects.toThrow('connection_changed');
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});

it('checks only the changed memory policy, leaving older files editable', async () => {
  const previousContent = `${count}: 0 # keep\n${days}: 7\n`;
  const yaml = previousContent + 'usage-statistics-persistence-enabled: false\n';
  await configFileApi.saveConfigYaml(yaml, { previousContent });
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', yaml, expect.anything());
  await configFileApi.saveConfigYaml(`${count}: 1\n${days}: 0\n`, { previousContent });
  expect(client.getAtConnection).toHaveBeenCalledOnce();
});

it('accepts grouped integers and aliases, and checks a change from an integer to an equal float', async () => {
  const yaml = `rows: &cap 1_000_000\n${count}: *cap # default\n<<: {${days}: 3_650}\n`;
  await configFileApi.saveConfigYaml(yaml);
  expect(client.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    yaml,
    expect.anything()
  );
  vi.clearAllMocks();
  const previousContent = `n: &n 1\n<<: {${days}: *n}\n`;
  await expect(
    configFileApi.saveConfigYaml(previousContent.replace('&n 1', '&n 1.0'), { previousContent })
  ).rejects.toThrow(days);
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});

it('rejects invalid YAML values before any request', async () => {
  for (const [key, invalid] of [
    [count, '2147483648'],
    [days, '36501'],
  ] as const) {
    for (const value of [
      invalid,
      '-1',
      '1.25',
      '1.0',
      '1e2',
      '!!float 1',
      'true',
      '"7"',
      '"1_000"',
      'null',
      '[1]',
    ]) {
      await expect(configFileApi.saveConfigYaml(`${key}: ${value}\n`)).rejects.toThrow(key);
    }
  }
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});
