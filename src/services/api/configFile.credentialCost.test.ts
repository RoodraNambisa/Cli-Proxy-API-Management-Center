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
const capability = 'credential-usage-cost-supported';
const enabled = 'management-ui: {credential-usage-cost: true}\n';
const disabled = 'management-ui: {credential-usage-cost: false}\n';
const empty = 'port: 8317\n';
const inherited = 'prefs: &prefs {credential-usage-cost: true}\nmanagement-ui:\n  <<: *prefs\n';

beforeEach(() => {
  vi.clearAllMocks();
  client.captureConnection.mockReturnValue(connection);
  client.getAtConnection.mockResolvedValue({});
});

function expectNoWrite() {
  expect(client.put).not.toHaveBeenCalled();
  expect(client.putAtConnection).not.toHaveBeenCalled();
}

it.each([undefined, false, 'true', 1])('requires explicit support, received %s', async (flag) => {
  client.getAtConnection.mockResolvedValue({ [capability]: flag });
  await expect(configFileApi.saveConfigYaml(disabled)).rejects.toThrow('credential_cost_upgrade');
  expectNoWrite();
});

it.each([
  [empty, enabled],
  [enabled, disabled],
  [disabled, empty],
  [empty, 'defaults: &defaults {management-ui: {credential-usage-cost: true}}\n<<: *defaults\n'],
  [inherited, inherited.replace('true', 'false')],
  [inherited, inherited + '  credential-usage-cost: true\n'],
])('guards changes from %s to %s', async (previousContent, yaml) => {
  await expect(configFileApi.saveConfigYaml(yaml, { previousContent })).rejects.toThrow(
    'traffic.credential_cost_upgrade'
  );
  expectNoWrite();
});

it.each([
  enabled,
  disabled,
  inherited,
  empty,
  'management-ui: {credential-usage-cost: {future: true}}\n',
])(
  'keeps untouched preferences on older servers when changing other settings in %s',
  async (base) => {
    const previousContent = '# keep\n' + base + 'debug: false\n';
    const yaml = previousContent.replace('debug: false', 'debug: true');
    await configFileApi.saveConfigYaml(yaml, { previousContent });
    expect(client.getAtConnection).not.toHaveBeenCalled();
    expect(client.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', yaml, expect.anything());
  }
);

it('does not check the cost capability for changes to a neighboring display preference', async () => {
  const previousContent = inherited + '  credential-traffic: true\n';
  const yaml = previousContent.replace('credential-traffic: true', 'credential-traffic: false');
  await configFileApi.saveConfigYaml(yaml, { previousContent });
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', yaml, expect.anything());
});

it('shares one capability read and preserves the original YAML stream', async () => {
  client.getAtConnection.mockResolvedValue({
    [capability]: true,
    'usage-memory-retention-supported': true,
    'yaml-multi-document-supported': true,
  });
  const yaml = inherited + 'usage-statistics-memory-retention-days: 7 # keep\n---\n' + disabled;
  const signal = new AbortController().signal;
  await configFileApi.saveConfigYaml(yaml, { previousContent: empty, signal });
  expect(client.getAtConnection).toHaveBeenCalledExactlyOnceWith(connection, '/config', { signal });
  expect(client.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    yaml,
    expect.objectContaining({ signal })
  );
});

it('ignores the setting in later documents', async () => {
  client.getAtConnection.mockResolvedValue({ 'yaml-multi-document-supported': true });
  const yaml = empty + '---\n' + enabled;
  await configFileApi.saveConfigYaml(yaml, { previousContent: empty });
  expect(client.putAtConnection).toHaveBeenCalledWith(
    connection,
    '/config.yaml',
    yaml,
    expect.anything()
  );
});

it('propagates a denied read without writing or falling back to another connection', async () => {
  const denied = Object.assign(new Error('forbidden'), { status: 403 });
  client.getAtConnection.mockRejectedValueOnce(denied);
  await expect(configFileApi.saveConfigYaml(enabled)).rejects.toBe(denied);
  expectNoWrite();
});

it('does not write after a reconnect during the capability check', async () => {
  client.getAtConnection.mockImplementationOnce(async () => {
    client.captureConnection.mockReturnValue({ ...connection, generation: 2 });
    return { [capability]: true };
  });
  await expect(configFileApi.saveConfigYaml(enabled)).rejects.toThrow('connection_changed');
  expectNoWrite();
});
