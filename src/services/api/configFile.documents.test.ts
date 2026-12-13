import { beforeEach, expect, it, vi } from 'vitest';
import { configFileApi, type ConfigYamlEncoding } from './configFile';
import { ConfigWriteVersion } from './configVersion';
import { readConfigDocument } from '@/features/config/document/snapshot';

const client = vi.hoisted(() => ({
  captureConnection: vi.fn(),
  getAtConnection: vi.fn(),
  requestRawAtConnection: vi.fn(),
  putAtConnection: vi.fn(),
  put: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: client }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));

const connection = { apiBase: 'https://one.invalid', managementKey: 'fixture', timeout: 1000 };
const supported = { 'yaml-multi-document-supported': true };
const original = '\uFEFFport: 8000\r\n...  # ending\r\n%YAML 1.1\r\n---\r\nname: 🐬\n---\n';
const draft = original.replace('8000', '8001');
const signal = new AbortController().signal;

beforeEach(() => {
  vi.resetAllMocks();
  client.captureConnection.mockReturnValue(connection);
  client.getAtConnection.mockResolvedValue(supported);
  client.requestRawAtConnection.mockResolvedValue({ data: original, headers: {} });
});

function expectNoWrite() {
  expect(client.putAtConnection).not.toHaveBeenCalled();
  expect(client.put).not.toHaveBeenCalled();
  expect(
    client.requestRawAtConnection.mock.calls.some(([, request]) => request.method === 'PUT')
  ).toBe(false);
}

it.each([undefined, null, false, 'true', 1])(
  'requires a strict capability flag instead of %j',
  async (flag) => {
    client.getAtConnection.mockResolvedValue({ 'yaml-multi-document-supported': flag });
    await expect(
      configFileApi.saveConfigYaml(draft, {
        connection,
        signal,
        expectedContent: original,
        version: new ConfigWriteVersion(connection, '"v1"', signal),
      })
    ).rejects.toThrow('yaml_documents.upgrade');
    expect(client.getAtConnection).toHaveBeenCalledExactlyOnceWith(connection, '/config', {
      signal,
    });
    expect(client.requestRawAtConnection).not.toHaveBeenCalled();
    expectNoWrite();
  }
);

it.each([404, 405, 501])(
  'gives a clear upgrade message on a legacy %d response',
  async (status) => {
    client.getAtConnection.mockRejectedValue({ status });
    await expect(configFileApi.saveConfigYaml('a: 1\n---\n')).rejects.toThrow(
      'yaml_documents.upgrade'
    );
    expectNoWrite();
  }
);

it('does not convert network errors into upgrade instructions', async () => {
  const failed = { status: 503 };
  client.getAtConnection.mockRejectedValue(failed);
  await expect(configFileApi.saveConfigYaml(draft)).rejects.toBe(failed);
  expectNoWrite();
});

it('also protects an existing multi-document baseline when the submitted draft has no tail', async () => {
  client.getAtConnection.mockResolvedValue({});
  await expect(
    configFileApi.saveConfigYaml('port: 1', { previousContent: original })
  ).rejects.toThrow('yaml_documents.upgrade');
  await expect(
    configFileApi.saveConfigYaml('port: 1', { connection, expectedContent: original })
  ).rejects.toThrow('yaml_documents.upgrade');
  expectNoWrite();
});

it('keeps ordinary single documents on the original path without a probe', async () => {
  const text = '---\nbody: |\n  ---\n  ...\n... # one\n# trailing comment\n';
  await configFileApi.saveConfigYaml(text);
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', text, expect.anything());
});

it('does not use later documents for feature, merge, model or previous-value checks', async () => {
  const later = [
    '---',
    'source: &m {usage-correlation-id-mode: raw, oauth-settings: {}}',
    '<<: *m',
    'proxy-ip: {enabled: true}',
    'codex: {auto-cookie: true, response-guard: {}}',
    'images: {chatgpt-web: {n-aggregation-max-retries: bad}}',
    'routing: {session-affinity-capacity-spillover: true}',
    'chatgpt-web: {tls-trust-anchors-enabled: bad}',
    '...',
  ].join('\r\n');
  const content = 'port: 2\r\n' + later;
  await configFileApi.saveConfigYaml(content, {
    previousContent: 'port: 1\r\n' + later.replace('bad', 'other'),
    signal,
  });
  expect(client.getAtConnection).toHaveBeenCalledExactlyOnceWith(connection, '/config', { signal });
  expect(client.putAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/config.yaml',
    content,
    expect.objectContaining({ signal })
  );
  expect(client.put).not.toHaveBeenCalled();
});

it('shares the snapshot and /config probe with inherited first-document policies', async () => {
  const content =
    'settings: &s {usage-correlation-id-mode: raw, routing: {service-tier-policy: force-fast}}\n<<: *s\n---\nport: 1';
  await expect(configFileApi.saveConfigYaml(content)).rejects.toThrow('usage_id_upgrade');
  expectNoWrite();
  client.getAtConnection.mockClear().mockResolvedValue({
    ...supported,
    'usage-correlation-id-mode': 'masked',
    'service-tier-policy-supported': true,
  });
  await configFileApi.saveConfigYaml(content, { connection, signal });
  expect(client.getAtConnection).toHaveBeenCalledExactlyOnceWith(connection, '/config', { signal });
  expect(client.putAtConnection).toHaveBeenCalledOnce();
});

it.each([
  'port: [\n---\nx: true',
  'a: ok\n---\nb: [fixture-secret',
  'port: &port 1\n---\nport: *port',
  'a: ok\n---\nvalid: true\n---\nvalue: bad\nvalue: duplicate',
  'a: ok\n...\n%YAML 1.1',
])('rejects invalid input before any capability request or write', async (text) => {
  await expect(
    configFileApi.saveConfigYaml(text, { connection, expectedContent: original })
  ).rejects.toThrow(/Invalid YAML in document/);
  expect(client.getAtConnection).not.toHaveBeenCalled();
  expect(client.requestRawAtConnection).not.toHaveBeenCalled();
  expectNoWrite();
});

it.each(['port: [', 'port: 1\n---\nvalue: *unknown'])(
  'can repair the original server text %j',
  async (previousContent) => {
    client.requestRawAtConnection.mockResolvedValue({ data: previousContent, headers: {} });
    await configFileApi.saveConfigYaml(draft, {
      previousContent,
      expectedContent: previousContent,
      connection,
    });
    expect(client.putAtConnection).toHaveBeenCalledExactlyOnceWith(
      connection,
      '/config.yaml',
      draft,
      expect.anything()
    );
  }
);

it('does not reuse successful probes across concurrent connections or a later downgrade', async () => {
  const other = { ...connection, apiBase: 'https://two.invalid' };
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  client.getAtConnection
    .mockImplementationOnce(async () => {
      await pending;
      return supported;
    })
    .mockResolvedValue({});
  const first = configFileApi.saveConfigYaml(draft, { connection, signal });
  client.captureConnection.mockReturnValue(other);
  await expect(configFileApi.saveConfigYaml(draft, { connection: other })).rejects.toThrow(
    'yaml_documents.upgrade'
  );
  finish();
  await expect(first).rejects.toThrow('connection_changed');
  client.captureConnection.mockReturnValue(connection);
  await expect(configFileApi.saveConfigYaml(draft, { connection })).rejects.toThrow(
    'yaml_documents.upgrade'
  );
  expectNoWrite();
});

it('rechecks exact raw tails after probing and never replays a failed conditional PUT', async () => {
  client.requestRawAtConnection.mockResolvedValueOnce({
    data: original.replace('🐬', '🐳'),
    headers: {},
  });
  await expect(
    configFileApi.saveConfigYaml(draft, { connection, expectedContent: original, signal })
  ).rejects.toMatchObject({ status: 412 });
  expect(client.getAtConnection).toHaveBeenCalledBefore(client.requestRawAtConnection);
  expectNoWrite();
  client.requestRawAtConnection.mockClear().mockRejectedValueOnce({ status: 412 });
  const version = new ConfigWriteVersion(connection, '"v2"', signal);
  await expect(
    configFileApi.saveConfigYaml(draft, { connection, version, signal })
  ).rejects.toMatchObject({ status: 412 });
  expect(version.conflict).toBe(true);
  expect(client.requestRawAtConnection).toHaveBeenCalledExactlyOnceWith(
    connection,
    expect.objectContaining({
      method: 'PUT',
      data: draft,
      headers: expect.objectContaining({ 'If-Match': '"v2"' }),
    })
  );
  expect(client.putAtConnection).not.toHaveBeenCalled();
});

it('stops after cancellation even when the probe ignores its signal', async () => {
  const controller = new AbortController();
  client.getAtConnection.mockImplementationOnce(async () => {
    controller.abort();
    return supported;
  });
  await expect(
    configFileApi.saveConfigYaml(draft, {
      signal: controller.signal,
      connection,
      expectedContent: original,
    })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(client.requestRawAtConnection).not.toHaveBeenCalled();
  expectNoWrite();
});

function encoded(text: string, encoding: ConfigYamlEncoding) {
  if (encoding === 'utf-8') return new Uint8Array(new TextEncoder().encode(text)).buffer;
  const bytes = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const low = encoding === 'utf-16le' ? 0 : 1;
    bytes[i * 2 + low] = text.charCodeAt(i) & 255;
    bytes[i * 2 + 1 - low] = text.charCodeAt(i) >>> 8;
  }
  return bytes.buffer;
}

it.each(['utf-8', 'utf-16le', 'utf-16be'] as const)(
  'preserves %s bytes and BOM through a snapshot and save',
  async (encoding) => {
    client.requestRawAtConnection.mockResolvedValue({
      data: encoded(original, encoding),
      headers: { etag: '"doc"' },
    });
    const snapshot = await readConfigDocument(connection, signal);
    expect(snapshot).toEqual({ yaml: original, tag: '"doc"', encoding });
    await configFileApi.saveConfigYaml(draft, {
      encoding: snapshot.encoding,
      previousContent: snapshot.yaml,
      signal,
      version: new ConfigWriteVersion(connection, snapshot.tag!, signal),
    });
    const body = client.requestRawAtConnection.mock.calls[1][1].data;
    const bytes = typeof body === 'string' ? encoded(body, 'utf-8') : body;
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(encoded(draft, encoding)));
  }
);

it('refuses invalid encoded data and treats encoding-only changes as conflicts', async () => {
  client.requestRawAtConnection.mockResolvedValueOnce({
    data: new Uint8Array([255, 254, 65]).buffer,
    headers: {},
  });
  await expect(readConfigDocument(connection, signal)).rejects.toThrow('yaml_documents.encoding');
  client.requestRawAtConnection.mockResolvedValueOnce({
    data: encoded(original, 'utf-16be'),
    headers: {},
  });
  await expect(
    configFileApi.saveConfigYaml(draft, {
      connection,
      signal,
      previousContent: original,
      expectedContent: original,
      encoding: 'utf-16le',
    })
  ).rejects.toMatchObject({ status: 412 });
  expectNoWrite();
});
