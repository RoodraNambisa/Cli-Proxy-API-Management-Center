import {
  AxiosError,
  type AxiosAdapter,
  type CreateAxiosDefaults,
  type InternalAxiosRequestConfig,
} from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from './client';
import { ConfigWriteVersion } from './configVersion';
import { streamLiveLogs } from './liveLogs';
import { sameTaskConnection } from './taskRequests';
import { EXPECTED_SERVER_ID_HEADER, SERVER_ID_HEADER, SERVER_ID_MISMATCH } from './serverIdentity';

const adapter = vi.hoisted(() => vi.fn<AxiosAdapter>());
vi.mock('axios', async (original) => {
  const actual = await original<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: CreateAxiosDefaults) => actual.default.create({ ...config, adapter }),
    },
  };
});

const A = 'e8f10ac0-25f2-4f52-b309-ff4351a310e5';
const B = 'e312af47-f41b-4ec5-b9b5-48d5e37236e4';
const target = {
  apiBase: 'https://fixture.invalid',
  managementAccessPath: '/console',
  managementKey: 'fictional-key',
};
const other = { ...target, apiBase: 'https://other.invalid', managementKey: 'other-fictional-key' };
const mismatch = { status: 409, code: SERVER_ID_MISMATCH, data: { error: SERVER_ID_MISMATCH } };
function response(
  config: InternalAxiosRequestConfig,
  id?: string,
  data: unknown = {},
  status = 200,
  headers: Record<string, string> = {}
) {
  return {
    config,
    status,
    statusText: 'fixture',
    data,
    headers: { ...(id ? { 'x-CpA-SeRvEr-Id': id } : {}), ...headers },
  };
}
function rejected(
  config: InternalAxiosRequestConfig,
  status: number,
  id?: string,
  error = 'failed'
): never {
  throw new AxiosError(
    'fixture',
    AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    response(config, id, { error }, status)
  );
}
function gate() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, pending };
}

beforeEach(() => {
  apiClient.setConfig(target, {});
  adapter.mockReset().mockImplementation(async (config) => response(config, A));
});
afterEach(() => {
  apiClient.disconnect();
  vi.unstubAllGlobals();
});

describe('temporary management IP restrictions', () => {
  it.each([
    { code: 'management_ip_banned', retry_after: 153, error: 'fixture' },
    { error: 'IP banned due to too many failed attempts. Try again in 2m33s' },
  ])('explains a temporary restriction without an automatic retry', async (data) => {
    await i18n.changeLanguage('en');
    const now = new Date(2026, 9, 10, 12, 0, 0);
    vi.spyOn(Date, 'now').mockReturnValue(now.getTime());
    adapter.mockImplementationOnce(async (config) => {
      throw new AxiosError('fixture', undefined, config, {}, response(config, A, data, 403));
    });
    await expect(apiClient.get('/config')).rejects.toMatchObject({
      status: 403,
      code: 'management_ip_banned',
      data,
      message: expect.stringContaining('12:02:33'),
    });
    expect(adapter).toHaveBeenCalledOnce();
  });
  it.each([
    [403, 'remote management disabled'],
    [403, 'IP banned due to too many failed attempts. Try again in 2m93s'],
    [429, 'IP banned due to too many failed attempts. Try again in 2m33s'],
  ] as const)('keeps unrelated errors intact (%d)', async (status, message) => {
    adapter.mockImplementationOnce(async (config) => rejected(config, status, A, message));
    await expect(apiClient.get('/config')).rejects.toMatchObject({
      status,
      message,
      code: AxiosError.ERR_BAD_REQUEST,
    });
  });
});

describe('management instance binding', () => {
  it('pins all verbs, raw bodies, forms and pre-discovery snapshots without losing caller options', async () => {
    const snapshot = apiClient.captureConnection();
    adapter.mockImplementationOnce(async (config) => response(config, A.toUpperCase()));
    await apiClient.get('/config');
    expect(apiClient.captureConnection().serverId).toBe(A);
    expect(adapter.mock.calls[0][0].headers.has(EXPECTED_SERVER_ID_HEADER)).toBe(false);
    const options = {
      headers: {
        'If-Match': '"original"',
        'x-cpa-expected-server-id': B,
        'X-Management-Key': 'other',
      },
      timeout: 123456,
    };
    await Promise.all([
      apiClient.getRaw('/config.yaml', options),
      apiClient.getAtConnection(snapshot, '/config', options),
      apiClient.post('/operation', {}, options),
      apiClient.put('/config.yaml', 'fixture', options),
      apiClient.patch('/debug', {}, options),
      apiClient.delete('/logs', options),
      apiClient.postForm('/auth-files', new FormData(), options),
      apiClient.requestRawAtConnection(snapshot, { method: 'PATCH', url: '/debug', ...options }),
      apiClient.requestRaw({ method: 'GET', url: '/models', ...options }),
    ]);
    expect(adapter).toHaveBeenCalledTimes(10);
    for (const [config] of adapter.mock.calls.slice(1)) {
      expect(config.headers.get('Authorization')).toBe('Bearer fictional-key');
      expect(config.headers.has('X-Management-Key')).toBe(false);
      expect(config.headers.get(EXPECTED_SERVER_ID_HEADER)).toBe(A);
      expect(config.headers.get('If-Match')).toBe('"original"');
      expect(config.baseURL).toBe('https://fixture.invalid/console/v0/management');
      expect(config.timeout).toBe(123456);
    }
  });

  it('rejects an unexpected success before accepting a build or advancing a write validator', async () => {
    await apiClient.get('/config');
    const version = new ConfigWriteVersion(
      apiClient.captureConnection(),
      '"original"',
      new AbortController().signal
    );
    const build = vi.fn(),
      changed = vi.fn();
    window.addEventListener('server-version-update', build);
    window.addEventListener('server-identity-mismatch', changed);
    try {
      adapter.mockImplementationOnce(async (config) =>
        response(config, B, { secret: 'foreign-data' }, 200, {
          etag: '"foreign"',
          'x-cpa-version': 'foreign',
        })
      );
      await expect(version.write('PATCH', '/debug', {})).rejects.toMatchObject(mismatch);
      expect(version.matchesSnapshot('"original"')).toBe(true);
      expect(build).not.toHaveBeenCalled();
      apiClient.setConfig(target);
      await expect(version.write('PATCH', '/debug', {})).rejects.toMatchObject(mismatch);
      await expect(apiClient.get('/config')).rejects.toMatchObject(mismatch);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(adapter).toHaveBeenCalledTimes(2);
      expect(apiClient.serverIdentity()).toMatchObject({ serverId: A, mismatch: true });
    } finally {
      window.removeEventListener('server-version-update', build);
      window.removeEventListener('server-identity-mismatch', changed);
    }
  });

  it.each([undefined, B])('honors a mismatch error with optional exposed header %s', async (id) => {
    await apiClient.get('/config');
    adapter.mockImplementationOnce(async (config) => rejected(config, 409, id, SERVER_ID_MISMATCH));
    await expect(apiClient.patch('/debug', {})).rejects.toMatchObject(mismatch);
    await expect(apiClient.post('/operation')).rejects.toMatchObject(mismatch);
    expect(adapter).toHaveBeenCalledTimes(2);
  });

  it('does not quarantine legacy responses, ordinary conflicts or optional missing headers', async () => {
    for (const id of [undefined, 'malformed', '00000000-0000-0000-0000-000000000000']) {
      adapter.mockImplementationOnce(async (config) => response(config, id));
      await apiClient.get('/config');
      expect(apiClient.captureConnection().serverId).toBeUndefined();
    }
    adapter.mockImplementationOnce(async (config) => rejected(config, 404, undefined));
    await expect(apiClient.get('/server/server-id')).rejects.toMatchObject({ status: 404 });
    adapter.mockImplementationOnce(async (config) =>
      response(config, undefined, { 'server-id': A, persistent: false })
    );
    await apiClient.get('/server/server-id');
    expect(apiClient.serverIdentity()).toEqual({ serverId: A, persistent: false, mismatch: false });
    adapter.mockImplementationOnce(async (config) => rejected(config, 409, A, 'config_changed'));
    await expect(apiClient.patch('/debug', {})).rejects.toMatchObject({
      status: 409,
      data: { error: 'config_changed' },
    });
    adapter.mockImplementationOnce(async (config) => response(config));
    await apiClient.get('/something');
    expect(apiClient.captureConnection().serverId).toBe(A);
    expect(apiClient.serverIdentity().mismatch).toBe(false);
  });

  it('blocks inconsistent server-id response snapshots', async () => {
    adapter.mockImplementationOnce(async (config) =>
      response(config, B, { 'server-id': A, persistent: true })
    );
    await expect(apiClient.get('/server/server-id')).rejects.toMatchObject(mismatch);
    expect(apiClient.serverIdentity().serverId).toBeNull();
  });

  it('pins the first concurrent response and rejects the other instance', async () => {
    const { pending, release } = gate();
    adapter.mockImplementationOnce(async (config) => {
      await pending;
      return response(config, B);
    });
    const late = apiClient.get('/first');
    await apiClient.get('/second');
    release();
    await expect(late).rejects.toMatchObject(mismatch);
    expect(apiClient.serverIdentity().serverId).toBe(A);
  });

  it.each([200, 401, 409])(
    'discards a late %s after switching away and back, even with the same key',
    async (status) => {
      const old = apiClient.captureConnection();
      const { pending, release } = gate();
      const started = gate();
      adapter.mockImplementationOnce(async (config) => {
        started.release();
        await pending;
        if (status !== 200) rejected(config, status, B, SERVER_ID_MISMATCH);
        return response(config, B, { old: true }, 200, { 'x-cpa-version': 'late' });
      });
      const request = apiClient.get('/delayed');
      await started.pending;
      apiClient.setConfig(other);
      apiClient.setConfig(target);
      await apiClient.get('/current');
      expect(sameTaskConnection(old, apiClient.captureConnection())).toBe(false);
      const onUnauthorized = vi.fn(),
        version = vi.fn();
      window.addEventListener('unauthorized', onUnauthorized);
      window.addEventListener('server-version-update', version);
      try {
        release();
        await expect(request).rejects.toMatchObject({ code: 'ERR_CANCELED' });
        await expect(apiClient.putAtConnection(old, '/config.yaml', 'old')).rejects.toMatchObject({
          code: 'ERR_CANCELED',
        });
        expect(onUnauthorized).not.toHaveBeenCalled();
        expect(version).not.toHaveBeenCalled();
        expect(apiClient.serverIdentity()).toMatchObject({ serverId: A, mismatch: false });
        expect(adapter).toHaveBeenCalledTimes(2);
      } finally {
        window.removeEventListener('unauthorized', onUnauthorized);
        window.removeEventListener('server-version-update', version);
      }
    }
  );

  it('does not send credentials through a queued request, changed key, logout or foreign URL', async () => {
    const old = apiClient.captureConnection();
    const queued = apiClient.post('/operation', {});
    apiClient.setConfig({ ...target, managementKey: other.managementKey });
    await expect(queued).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    await expect(apiClient.getAtConnection(old, '/config')).rejects.toMatchObject({
      code: 'ERR_CANCELED',
    });
    for (const url of [
      'https://other.invalid/file',
      '//other.invalid',
      '/../v1/models',
      '/%2e%2E/file',
    ]) {
      await expect(apiClient.get(url)).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    }
    apiClient.disconnect();
    await expect(apiClient.deleteAtConnection(old, '/logs')).rejects.toMatchObject({
      code: 'ERR_CANCELED',
    });
    expect(adapter).not.toHaveBeenCalled();
  });

  it('rejects mismatched live streams before delivering events and cancels the stream', async () => {
    await apiClient.get('/config');
    const onOpen = vi.fn(),
      onEvent = vi.fn();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response('event: log\ndata: {}\n\n', { headers: { [SERVER_ID_HEADER]: B } })
      );
    await expect(
      streamLiveLogs({}, { onOpen, onEvent, onGap: vi.fn() }, new AbortController().signal)
    ).rejects.toMatchObject(mismatch);
    const request = fetchMock.mock.calls[0][1];
    expect(new Headers(request?.headers).get(EXPECTED_SERVER_ID_HEADER)).toBe(A);
    expect(request?.signal?.aborted).toBe(true);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
  });
});

it.each(['text', 'arraybuffer', 'blob'] as const)(
  'detects a stripped-header conflict on %s responses',
  async (type) => {
    await apiClient.get('/config');
    const body = JSON.stringify({ error: SERVER_ID_MISMATCH });
    const data =
      type === 'text'
        ? body
        : type === 'blob'
          ? new Blob([body], { type: 'application/json' })
          : new TextEncoder().encode(body).buffer;
    adapter.mockImplementationOnce(async (config) => {
      throw new AxiosError(
        'fixture',
        undefined,
        config,
        {},
        response(config, undefined, data, 409)
      );
    });
    await expect(apiClient.getRaw('/config.yaml', { responseType: type })).rejects.toMatchObject(
      mismatch
    );
    expect(apiClient.serverIdentity().mismatch).toBe(true);
  }
);

it('closes a pending stream on session switch and drops buffered events', async () => {
  await apiClient.get('/config');
  const opened = gate();
  const cancel = vi.fn(),
    onEvent = vi.fn();
  const stream = new ReadableStream<Uint8Array>({ cancel });
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(stream, { headers: { [SERVER_ID_HEADER]: A } })
  );
  const pending = streamLiveLogs(
    {},
    { onOpen: opened.release, onEvent, onGap: vi.fn() },
    new AbortController().signal
  );
  await opened.pending;
  apiClient.setConfig(other);
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancel).toHaveBeenCalledOnce();
  expect(onEvent).not.toHaveBeenCalled();
  expect(stream.locked).toBe(false);
});

it('does not leak the rest of a live log batch after switching sessions in onEvent', async () => {
  await apiClient.get('/config');
  const onEvent = vi.fn(() => apiClient.setConfig(other));
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response('event: log\ndata: {}\n\nevent: log\ndata: {}\n\n', {
      headers: { [SERVER_ID_HEADER]: A },
    })
  );
  await expect(
    streamLiveLogs({}, { onEvent, onGap: vi.fn() }, new AbortController().signal)
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(onEvent).toHaveBeenCalledOnce();
});

it('does not quarantine a new login when an old download conflict finishes decoding', async () => {
  await apiClient.get('/config');
  const reading = gate(),
    finish = gate();
  const blob = new Blob(['{}']);
  Object.defineProperty(blob, 'text', {
    value: async () => {
      reading.release();
      await finish.pending;
      return JSON.stringify({ error: SERVER_ID_MISMATCH });
    },
  });
  adapter.mockImplementationOnce(async (config) => {
    throw new AxiosError('fixture', undefined, config, {}, response(config, undefined, blob, 409));
  });
  const download = apiClient.getRaw('/auth-files/download', { responseType: 'blob' });
  await reading.pending;
  apiClient.setConfig(other, { expectedServerId: B });
  finish.release();
  await expect(download).rejects.toMatchObject({ name: 'AbortError' });
  expect(apiClient.serverIdentity()).toMatchObject({ serverId: B, mismatch: false });
});

it('does not open large error downloads or classify an ordinary 409 as an instance change', async () => {
  await apiClient.get('/config');
  const large = new Blob(['x'.repeat(4097)]);
  const text = vi.fn();
  Object.defineProperty(large, 'text', { value: text });
  for (const blob of [large, new Blob(['{"error":"config_changed"}'])]) {
    adapter.mockImplementationOnce(async (config) => {
      throw new AxiosError(
        'fixture',
        undefined,
        config,
        {},
        response(config, undefined, blob, 409)
      );
    });
    await expect(
      apiClient.getRaw('/auth-files/download', { responseType: 'blob' })
    ).rejects.toMatchObject({ status: 409, data: blob });
    expect(apiClient.serverIdentity().mismatch).toBe(false);
  }
  expect(text).not.toHaveBeenCalled();
});
