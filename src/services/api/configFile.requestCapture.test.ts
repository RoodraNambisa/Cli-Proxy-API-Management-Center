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
const supported = { 'request-capture-supported': true, 'log-management-v2-supported': true };
const policy = (entries: string) => 'remote-management:\n  request-capture: { ' + entries + ' }\n';

beforeEach(() => {
  vi.clearAllMocks();
  client.captureConnection.mockReturnValue(connection);
  client.getAtConnection.mockResolvedValue(supported);
});

it.each([undefined, false, 'true', 1])(
  'requires a strict top-level capability on the target connection (%s)',
  async (flag) => {
    client.getAtConnection.mockResolvedValue({
      'request-capture-supported': flag,
      'remote-management': { 'request-capture-supported': true },
      'log-management-v2-supported': true,
    });
    const inherited =
      'policy: &limits { max-in-flight: 0 }\nremote-management: { request-capture: { <<: *limits } }\n';
    for (const yaml of [policy('allowed: false'), policy('max-record-kib: 0'), inherited]) {
      await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow('upgrade_required');
    }
    expect(client.putAtConnection).not.toHaveBeenCalled();
    expect(client.put).not.toHaveBeenCalled();
  }
);

it('checks only the modified flags and shares one /config read with the file policy', async () => {
  const yaml =
    policy('allowed: false, max-memory-mib: 0, max-record-kib: 1048576, max-in-flight: 0') +
    'request-error-log: false\nrequest-log-retention: { days: 36500 }\n';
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
  client.getAtConnection.mockResolvedValue({ 'request-capture-supported': true });
  await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow('upgrade_required');
  expect(client.putAtConnection).toHaveBeenCalledOnce();
});

it('leaves a legacy document editable when opaque or unsupported policy keys are untouched', async () => {
  const previousContent =
    policy('allowed: false, max-memory-mib: 0, max-in-flight: 0, future: 42') +
    'request-log-retention: { days: 0, extension: 7 }\n';
  client.getAtConnection.mockResolvedValue({});
  const next = previousContent + 'logging-to-file: true\n';
  await configFileApi.saveConfigYaml(next, { previousContent });
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', next, expect.anything());
});

it('prevents changes across connections after checking support', async () => {
  client.getAtConnection.mockImplementationOnce(async () => {
    client.captureConnection.mockReturnValue({ ...connection, generation: 2 });
    return supported;
  });
  await expect(configFileApi.saveConfigYaml(policy('max-records: 31'))).rejects.toThrow(
    'connection_changed'
  );
  expect(client.putAtConnection).not.toHaveBeenCalled();
});

it.each([
  'allowed: 1',
  'max-duration-seconds: 86401',
  'max-retention-seconds: -1',
  'max-records: 100001',
  'max-memory-mib: 16385',
  'max-memory-mib: 0, max-record-kib: 1048577',
  'max-memory-mib: 1, max-record-kib: 1025',
  'max-in-flight: 100001',
  'max-in-flight: 1.5',
])('validates the same limits before saving raw YAML with %s', async (entries) => {
  await expect(configFileApi.saveConfigYaml(policy(entries))).rejects.toThrow(/request-capture/);
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.getAtConnection).not.toHaveBeenCalled();
});

it('checks request retention when the policy is edited in source mode', async () => {
  await expect(
    configFileApi.saveConfigYaml('request-log-retention: { days: 36501 }\n')
  ).rejects.toThrow('36500');
  await expect(
    configFileApi.saveConfigYaml('request-log-retention: { max-total-size-mb: -1 }\n')
  ).rejects.toThrow('non_negative_integer');
  expect(client.putAtConnection).not.toHaveBeenCalled();
});

it.each([
  ['remote-management: { request-capture: null }', 'request-capture'],
  ['remote-management: { request-capture: [] }', 'request-capture'],
  ['remote-management: { request-capture: false }', 'request-capture'],
  [policy('allowed: off'), 'request-capture.allowed'],
  [policy('allowed: null'), 'request-capture.allowed'],
  [policy('allowed: "true"'), 'request-capture.allowed'],
  ['%YAML 1.1\n---\n' + policy('allowed: yes'), 'request-capture.allowed'],
  [policy('max-memory-mib: "42"'), 'request-capture.max-memory-mib'],
  [policy('max-duration-seconds: null'), 'request-capture.max-duration-seconds'],
  [policy('max-records: [42]'), 'request-capture.max-records'],
  [policy('max-in-flight: 1e2'), 'request-capture.max-in-flight'],
  ['request-error-log: no', 'request-error-log'],
  ['request-error-log: null', 'request-error-log'],
  ['request-error-log: "false"', 'request-error-log'],
  ['request-error-log: 0', 'request-error-log'],
  ['request-log-retention: null', 'request-log-retention'],
  ['request-log-retention: []', 'request-log-retention'],
  ['request-log-retention: 7', 'request-log-retention'],
  ['request-log-retention: { days: null }', 'request-log-retention.days'],
  [
    'request-log-retention: { max-total-size-mb: !!float 2 }',
    'request-log-retention.max-total-size-mb',
  ],
  ['base: &base { request-error-log: on }\n<<: *base', 'request-error-log'],
  ['base: &base { days: "7" }\nrequest-log-retention: *base', 'request-log-retention.days'],
  ['key: &key request-error-log\n*key : no', 'request-error-log'],
  [
    'key: &key allowed\nbase: &base { *key : off }\n' + policy('<<: *base'),
    'request-capture.allowed',
  ],
])('rejects invalid policy nodes before any request (%s)', async (yaml, path) => {
  await expect(
    configFileApi.saveConfigYaml(yaml, { previousContent: 'debug: false\n' })
  ).rejects.toThrow(path);
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});

it.each([
  ['limit: &n 7\n' + policy('max-memory-mib: *n'), 'request-capture.max-memory-mib'],
  ['limit: &n 7\nrequest-log-retention: { <<: { days: *n } }', 'request-log-retention.days'],
])('detects equal-valued YAML floats in inherited scalars (%s)', async (previousContent, path) => {
  const next = previousContent.replace('&n 7', '&n 7.0');
  await expect(configFileApi.saveConfigYaml(next, { previousContent })).rejects.toThrow(path);
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});

it('keeps unchanged opaque policy nodes editable on older servers but checks a changed node', async () => {
  const previousContent =
    policy('allowed: off, max-memory-mib: "42"') +
    'request-error-log: no\nrequest-log-retention: null\n';
  client.getAtConnection.mockResolvedValue({});
  const next = previousContent + 'debug: true\n';
  await configFileApi.saveConfigYaml(next, { previousContent });
  expect(client.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', next, expect.anything());
  await expect(
    configFileApi.saveConfigYaml(next.replace('off', 'on'), { previousContent })
  ).rejects.toThrow('allowed');
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.put).toHaveBeenCalledOnce();
});

it('accepts effective boolean and integer nodes with merge overrides and aliases', async () => {
  const yaml =
    'limit: &memory 1_024\n' +
    'base: &base { allowed: no, max-memory-mib: *memory }\n' +
    policy('<<: *base, allowed: FALSE, max-record-kib: 0, max-in-flight: 0') +
    'request-error-log: !!bool "true"\nrequest-log-retention: { days: !!int "7" }\n';
  await configFileApi.saveConfigYaml(yaml);
  expect(client.getAtConnection).toHaveBeenCalledOnce();
  expect(client.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    yaml,
    expect.anything()
  );
});

it('checks explicit overrides of inherited log limits even when the value is unchanged', async () => {
  const previousContent = 'base: &base { days: 3 }\nrequest-log-retention: { <<: *base }\n';
  client.getAtConnection.mockResolvedValue({});
  const next = previousContent.replace('<<: *base', '<<: *base, days: 3');
  await expect(configFileApi.saveConfigYaml(next, { previousContent })).rejects.toThrow(
    'upgrade_required'
  );
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
});
