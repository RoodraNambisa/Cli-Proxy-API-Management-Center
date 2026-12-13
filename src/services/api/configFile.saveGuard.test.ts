import { beforeEach, expect, it, vi } from 'vitest';
import { parseDocument } from 'yaml';
import { configFileApi } from './configFile';
import { ConfigWriteVersion } from './configVersion';

const api = vi.hoisted(() => ({
  captureConnection: vi.fn(),
  requestRawAtConnection: vi.fn(),
  getAtConnection: vi.fn(),
  putAtConnection: vi.fn(),
  put: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: api }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));
vi.mock('yaml', async (importOriginal) => {
  const yaml = await importOriginal<typeof import('yaml')>();
  return { ...yaml, parseDocument: vi.fn(yaml.parseDocument) };
});

const connection = { apiBase: 'https://first.invalid', managementKey: 'fixture', timeout: 1000 };
const original = 'port: 8317\r\n';
const next = '# preserve\nport: 8318\n';
const policy = 'usage-correlation-id-mode: off\nrouting: {service-tier-policy: force-fast}\n';

beforeEach(() => {
  vi.clearAllMocks();
  api.captureConnection.mockReturnValue(connection);
  api.getAtConnection.mockResolvedValue({
    'usage-correlation-id-mode': 'masked',
    'service-tier-policy-supported': true,
  });
  api.requestRawAtConnection.mockResolvedValue({ data: original, headers: {} });
});

it('parses each distinct YAML once and preserves raw vs merged checks', async () => {
  const content = `source: &source
  chatgpt-web: {tls-trust-anchors-enabled: false}
  images: {chatgpt-web: {n-aggregation-max-retries: 0}}
<<: *source
`;
  await configFileApi.saveConfigYaml(content, { previousContent: content });
  expect(parseDocument).toHaveBeenCalledTimes(1);
  expect(api.getAtConnection).not.toHaveBeenCalled();
  expect(api.put).toHaveBeenCalledWith('/config.yaml', content, expect.anything());

  vi.clearAllMocks();
  api.getAtConnection.mockResolvedValue({ features: ['image_n_refill_delivery_v1'] });
  await configFileApi.saveConfigYaml(content, { previousContent: original });
  expect(vi.mocked(parseDocument).mock.calls.map(([text]) => text)).toEqual([content, original]);
  expect(api.getAtConnection).toHaveBeenCalledTimes(1);
  expect(api.putAtConnection).toHaveBeenCalledWith(
    connection,
    '/config.yaml',
    content,
    expect.anything()
  );
});

it('finishes capability validation before rechecking the original text on the same connection', async () => {
  const signal = new AbortController().signal;
  const content = next + policy;
  api.requestRawAtConnection.mockResolvedValueOnce({
    data: original,
    headers: { etag: 'W/"weak"' },
  });
  await configFileApi.saveConfigYaml(content, {
    connection,
    signal,
    previousContent: '',
    expectedContent: original,
  });
  expect(api.getAtConnection).toHaveBeenCalledExactlyOnceWith(connection, '/config', { signal });
  expect(api.requestRawAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    expect.objectContaining({
      method: 'GET',
      url: '/config.yaml',
      responseType: 'arraybuffer',
      signal,
    })
  );
  expect(api.getAtConnection).toHaveBeenCalledBefore(api.requestRawAtConnection);
  expect(api.requestRawAtConnection).toHaveBeenCalledBefore(api.putAtConnection);
  expect(api.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    content,
    expect.objectContaining({ signal })
  );
  expect(api.put).not.toHaveBeenCalled();
});

it.each([
  ['only line endings changed', 'port: 8317\n', {}],
  ['a new comment was saved', '# concurrent\n' + original, {}],
  ['the backend now supplies a strong ETag', original, { ETag: '"generation"' }],
] as const)('blocks legacy writes when %s', async (_, data, headers) => {
  api.requestRawAtConnection.mockResolvedValueOnce({ data, headers });
  await expect(
    configFileApi.saveConfigYaml(next, { connection, expectedContent: original })
  ).rejects.toMatchObject({ status: 412 });
  expect(api.putAtConnection).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
});

it('observes an intervening edit during capability checks even with an empty baseline', async () => {
  let serverText = '';
  api.getAtConnection.mockImplementationOnce(async () => {
    serverText = original;
    return { 'service-tier-policy-supported': true };
  });
  api.requestRawAtConnection.mockImplementationOnce(async () => ({
    data: serverText,
    headers: {},
  }));
  await expect(
    configFileApi.saveConfigYaml('routing: {service-tier-policy: force-fast}', {
      connection,
      expectedContent: '',
    })
  ).rejects.toMatchObject({ status: 412 });
  expect(api.putAtConnection).not.toHaveBeenCalled();
});

it('does not read the source or write after a rejected capability or preflight cancellation', async () => {
  api.getAtConnection.mockResolvedValueOnce({ 'usage-correlation-id-mode': 'off' });
  await expect(
    configFileApi.saveConfigYaml(policy, { connection, expectedContent: original })
  ).rejects.toThrow('tier_policy.upgrade');
  const controller = new AbortController();
  controller.abort();
  await expect(
    configFileApi.saveConfigYaml(next, {
      connection,
      expectedContent: original,
      signal: controller.signal,
    })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(api.requestRawAtConnection).not.toHaveBeenCalled();
  expect(api.putAtConnection).not.toHaveBeenCalled();
});

it('does not write after a failed reread or an abort even if the transport resolves', async () => {
  const failure = { status: 503 };
  api.requestRawAtConnection.mockRejectedValueOnce(failure);
  await expect(
    configFileApi.saveConfigYaml(next, { connection, expectedContent: original })
  ).rejects.toBe(failure);
  const controller = new AbortController();
  api.requestRawAtConnection.mockImplementationOnce(async () => {
    controller.abort();
    return { data: original, headers: {} };
  });
  await expect(
    configFileApi.saveConfigYaml(next, {
      connection,
      expectedContent: original,
      signal: controller.signal,
    })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(api.putAtConnection).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
});

it('keeps the versioned path and skips legacy rereads without an explicit connection or baseline', async () => {
  await configFileApi.saveConfigYaml(next, { connection, previousContent: original });
  await configFileApi.saveConfigYaml(policy, { expectedContent: original });
  expect(api.putAtConnection).toHaveBeenCalledTimes(2);
  expect(api.requestRawAtConnection).not.toHaveBeenCalled();
  const signal = new AbortController().signal;
  const version = new ConfigWriteVersion(connection, '"initial"', signal);
  await configFileApi.saveConfigYaml(next, {
    connection,
    version,
    signal,
    expectedContent: 'different',
  });
  expect(api.requestRawAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    expect.objectContaining({
      method: 'PUT',
      data: next,
      signal,
      headers: expect.objectContaining({ 'If-Match': '"initial"' }),
    })
  );
});

it('checks the original connection again if credentials change during the legacy reread', async () => {
  api.getAtConnection.mockResolvedValueOnce({ features: ['tls_trust_anchors_v1'] });
  api.requestRawAtConnection.mockImplementationOnce(async () => {
    api.captureConnection.mockReturnValue({ ...connection, managementKey: 'changed-fixture' });
    return { data: original, headers: {} };
  });
  await expect(
    configFileApi.saveConfigYaml('chatgpt-web: {tls-trust-anchors-enabled: false}', {
      connection,
      expectedContent: original,
    })
  ).rejects.toThrow('tls_trust_anchors.connection_changed');
  expect(api.putAtConnection).not.toHaveBeenCalled();
});

it('uses one snapshot for mixed image checks and compares it once before an ordinary save', async () => {
  const source = `chatgpt-web: {tls-trust-anchors-enabled: false}
images: {chatgpt-web: {gif-allow-aspect-ratio-mismatch: false, n-aggregation-concurrency: 2}}
`;
  api.getAtConnection.mockResolvedValue({
    features: ['image_n_parallel_v2', 'gif_aspect_ratio_exception_v1', 'tls_trust_anchors_v1'],
  });
  await configFileApi.saveConfigYaml(source);
  expect(api.captureConnection).toHaveBeenCalledTimes(2);
  expect(api.getAtConnection.mock.calls.every(([snapshot]) => snapshot === connection)).toBe(true);
  expect(api.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    source,
    expect.anything()
  );
});

it('isolates concurrent checks and writes for identical drafts on different connections', async () => {
  const second = { ...connection, apiBase: 'https://second.invalid' };
  const firstSignal = new AbortController().signal;
  const secondSignal = new AbortController().signal;
  let finishFirst!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });
  api.requestRawAtConnection.mockImplementation(async (scope, request) => {
    if (scope === connection) {
      expect(request.signal).toBe(firstSignal);
      await pending;
      return { data: 'port: 9999\n', headers: {} };
    }
    expect(scope).toBe(second);
    expect(request.signal).toBe(secondSignal);
    return { data: original, headers: {} };
  });
  const first = configFileApi.saveConfigYaml(next, {
    connection,
    signal: firstSignal,
    expectedContent: original,
  });
  await configFileApi.saveConfigYaml(next, {
    connection: second,
    signal: secondSignal,
    expectedContent: original,
  });
  finishFirst();
  await expect(first).rejects.toMatchObject({ status: 412 });
  expect(api.requestRawAtConnection).toHaveBeenCalledTimes(2);
  expect(api.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    second,
    '/config.yaml',
    next,
    expect.objectContaining({ signal: secondSignal })
  );
  expect(api.put).not.toHaveBeenCalled();
});
