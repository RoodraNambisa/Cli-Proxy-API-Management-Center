import {
  AxiosError,
  type AxiosAdapter,
  type CreateAxiosDefaults,
  type InternalAxiosRequestConfig,
} from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import {
  CONFIG_FIELDS_CAPABILITY,
  configFieldsApi as fields,
  supportsConfigFields,
  type ConfigFieldSnapshot,
} from './configFields';
import { isConfigConflict } from './configVersion';
import { EXPECTED_SERVER_ID_HEADER, SERVER_ID_HEADER, SERVER_ID_MISMATCH } from './serverIdentity';

// Only replace the wire adapter. Keep the real platform interceptors, headers,
// JSON serialization, connection generation and error conversion in the tests.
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

const first = 'bd6e8002-cc38-4239-96c7-f4619dea0fca';
const second = '25117f72-6e37-47fb-97f7-785c8b037c42';
const active = {
  apiBase: 'https://fixture.invalid',
  managementAccessPath: '/console',
  managementKey: 'fictional-key',
};
const other = { apiBase: 'https://other.invalid', managementKey: 'another-fictional-key' };
const strategy = ['routing', 'strategy'];
const url = '/config/routing/strategy';
// Synthetic validators supplied by these protocol tests are external to a
// field read, so they must travel with their originating connection.
const pinned = () => ({ connection: apiClient.captureConnection() });
const capability = { [CONFIG_FIELDS_CAPABILITY]: true };
const ok = { status: 'ok', applied: true };
const missing = {
  code: 'not_found',
  error: 'not_found',
  message: 'Configuration field not found.',
  retryable: false,
};
const readData = (value: unknown) => ({ path: 'routing/strategy', value });
const requests = () => adapter.mock.calls.map(([config]) => config);
const writes = () => requests().filter((config) => config.method !== 'get');

function reply(
  config: InternalAxiosRequestConfig,
  data: unknown,
  tag?: string,
  status = 200,
  id = first
) {
  const response = {
    config,
    status,
    statusText: 'fixture',
    data: JSON.stringify(data),
    headers: { [SERVER_ID_HEADER]: id, ...(tag === undefined ? {} : { eTaG: tag }) },
  };
  if (config.validateStatus && !config.validateStatus(status)) {
    throw new AxiosError('request rejected', AxiosError.ERR_BAD_REQUEST, config, {}, response);
  }
  return response;
}

function gate() {
  let open!: () => void;
  const pending = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, pending };
}

beforeEach(() => {
  apiClient.setConfig(active, {});
  adapter.mockReset().mockImplementation(async (config) => {
    if (config.url === '/config' && config.method === 'get')
      return reply(config, capability, '"published"');
    if (config.method === 'get') return reply(config, readData('round-robin'), '"disk"');
    return reply(config, ok, '"next"');
  });
});
afterEach(() => apiClient.disconnect());

describe('conditional configuration fields', () => {
  it('binds GET and PUT to the management connection and uses only the disk tag', async () => {
    const connection = apiClient.captureConnection();
    const signal = new AbortController().signal;
    const before = await fields.get<string>(strategy, { connection, signal });
    expect(before).toEqual({ value: 'round-robin', exists: true, etag: '"disk"' });
    expect(await fields.put(strategy, 'fill-first', before.etag, { connection, signal })).toEqual({
      etag: '"next"',
    });
    expect(requests().map((r) => [r.method, r.url])).toEqual([
      ['get', '/config'],
      ['get', url],
      ['put', url],
    ]);
    for (const config of requests()) {
      expect(config.baseURL).toBe('https://fixture.invalid/console/v0/management');
      expect(config.headers.get('Authorization')).toBe('Bearer fictional-key');
      expect(config.signal?.aborted).toBe(false);
    }
    const write = writes()[0];
    expect(write.headers.get(EXPECTED_SERVER_ID_HEADER)).toBe(first);
    expect(write.headers.get('If-Match')).toBe('"disk"');
    expect(write.headers.get('Content-Type')).toBe('application/json');
    expect(write.data).toBe('"fill-first"');
  });

  it.each([
    'false',
    'null',
    '123',
    '"quoted"',
    '{"value":1}',
    '[1]',
    ' a\n"测试" ',
    '',
    false,
    true,
    0,
    0.25,
    null,
  ])('transmits the bare JSON value %j without coercion', async (value) => {
    await fields.put(strategy, value, '"current"', pinned());
    expect(writes()[0].data).toBe(JSON.stringify(value));
    expect(JSON.parse(writes()[0].data)).toEqual(value);
  });

  it('distinguishes a missing stored field, creates it with that 404 tag, and undoes creation with a conditional delete', async () => {
    await fields.supported();
    adapter.mockImplementationOnce(async (config) => reply(config, missing, '"absent"', 404));
    const before = await fields.get<string>(strategy);
    expect(before).toEqual({ exists: false, value: undefined, etag: '"absent"' });
    const saved = await fields.put(strategy, 'round-robin', before.etag);
    adapter.mockImplementationOnce(async (config) =>
      reply(config, { ...ok, restart_required: true }, '"restored"')
    );
    expect(await fields.restore(strategy, before, saved.etag)).toEqual({
      etag: '"restored"',
      restartRequired: true,
    });
    expect(writes().map((r) => [r.url, r.method, r.data, r.headers.get('If-Match')])).toEqual([
      [url, 'put', '"round-robin"', '"absent"'],
      [url, 'delete', undefined, '"next"'],
    ]);
  });

  it('keeps null distinct from absent and restores an unmodified value after editing a nested mapping', async () => {
    await fields.supported();
    adapter.mockImplementationOnce(async (config) => reply(config, readData(null), '"null"'));
    const originalNull = await fields.get<null>(strategy);
    expect(originalNull).toEqual({ value: null, exists: true, etag: '"null"' });
    await fields.restore(strategy, originalNull, '"deleted"');
    expect(writes()[0].data).toBe('null');
    const path = ['usage-pricing', 'models', '模型.v2+mini'];
    adapter.mockImplementationOnce(async (config) =>
      reply(config, { path: path.join('/'), value: { price: 1, list: [false] } }, '"old"')
    );
    const before = await fields.get<{ price: number; list: boolean[] }>(path);
    before.value!.price = 2;
    before.value!.list[0] = true;
    const replacement = fields.put(path, before.value, before.etag);
    before.value!.price = 999;
    path[2] = 'different';
    const result = await replacement;
    await expect(fields.restore(path, before, result.etag)).rejects.toMatchObject({
      code: 'invalid_path',
    });
    path[2] = '模型.v2+mini';
    await fields.restore(path, before, result.etag);
    const pair = writes().slice(1);
    expect(pair.map((r) => JSON.parse(r.data))).toEqual([
      { price: 2, list: [true] },
      { price: 1, list: [false] },
    ]);
    for (const config of pair)
      expect(config.url).toBe('/config/usage-pricing/models/%E6%A8%A1%E5%9E%8B.v2%2Bmini');
  });

  it('supports mapping merge, root patch and array replacement with separate validators', async () => {
    await fields.supported();
    adapter.mockImplementationOnce(async (config) =>
      reply(config, { status: 'ok', applied: false, restart_required: true }, '"v,2"')
    );
    const result = await fields.patch(['routing'], { strategy: 'fill-first' }, '"v1"', pinned());
    expect(result.restartRequired).toBe(true);
    const next = await fields.patchRoot({ 'request-retry': 0, debug: false }, result.etag);
    await fields.put(['routing', 'priority-overrides'], [{ priority: 0 }], next.etag);
    expect(
      writes().map((r) => [r.url, r.method, JSON.parse(r.data), r.headers.get('If-Match')])
    ).toEqual([
      ['/config/routing', 'patch', { strategy: 'fill-first' }, '"v1"'],
      ['/config', 'patch', { 'request-retry': 0, debug: false }, '"v,2"'],
      ['/config/routing/priority-overrides', 'put', [{ priority: 0 }], '"next"'],
    ]);
  });
});

describe('validation and server compatibility', () => {
  it('checks a strict capability flag on raw and normalized configuration', async () => {
    expect(supportsConfigFields(capability)).toBe(true);
    expect(supportsConfigFields({ raw: capability })).toBe(true);
    for (const value of [
      undefined,
      {},
      null,
      [],
      Object.create(capability),
      { [CONFIG_FIELDS_CAPABILITY]: 'true' },
      { ...capability, [CONFIG_FIELDS_CAPABILITY]: false, raw: capability },
    ]) {
      expect(supportsConfigFields(value)).toBe(false);
    }
    adapter.mockImplementationOnce(async (config) => reply(config, {}, '"v1"'));
    await expect(fields.put(strategy, 'fill-first', '"v1"')).rejects.toMatchObject({
      code: 'config_fields_unsupported',
      status: 405,
    });
    adapter.mockImplementationOnce(async (config) =>
      reply(config, 'no such endpoint', undefined, 404)
    );
    expect(await fields.supported()).toBe(false);
    expect(await fields.supported()).toBe(true);
    expect(requests().every((r) => r.method === 'get' && r.url === '/config')).toBe(true);
  });

  it('rejects dangerous paths as well as keys above the UTF-8 or depth limits without contacting the server', async () => {
    const bad: string[][] = [
      [],
      ['.'],
      ['..'],
      [''],
      ['<<'],
      ['routing', ''],
      ['/debug'],
      ['a/b'],
      ['a\\b'],
      ['%2F'],
      ['a%252fb'],
      ['%2e%2e'],
      ['a?b'],
      ['a#b'],
      ['a\tb'],
      ['a\nb'],
      ['a\0b'],
      ['a\u0085b'],
      ['a\u00a0b'],
      ['a b'],
      ['a[0]'],
      ['constructor'],
      ['prototype'],
      ['__proto__'],
      ['\ud800'],
      ['名'.repeat(171)],
      Array(65).fill('x'),
      Array(8).fill('a'.repeat(512)),
      [null as unknown as string],
    ];
    for (const path of bad) {
      await expect(fields.get(path)).rejects.toMatchObject({ code: 'invalid_path' });
      await expect(fields.put(path, 1, '"v"')).rejects.toMatchObject({ code: 'invalid_path' });
      await expect(fields.patch(path, 1, '"v"')).rejects.toMatchObject({ code: 'invalid_path' });
      await expect(fields.delete(path, '"v"')).rejects.toMatchObject({ code: 'invalid_path' });
    }
    expect(adapter).not.toHaveBeenCalled();
  });

  it('refuses protected credentials through direct or parent updates before sending payloads', async () => {
    const forbidden = { code: 'forbidden_field', status: 403 };
    for (const path of [
      ['api-keys'],
      ['server-id'],
      ['remote-management', 'secret-key'],
      ['xai', 'headers'],
      ['oauth-settings', 'GEMINI-CLI', 'extra'],
      ['oauth-model-alias', 'gemini-cli'],
      ['sentinel-solver', 'access-path'],
      ['chatgpt-web', 'sentinel', 'remote', 'nodes'],
    ]) {
      await expect(fields.get(path)).rejects.toMatchObject(forbidden);
      await expect(fields.put(path, 'fictional', '"v"')).rejects.toMatchObject(forbidden);
    }
    await expect(fields.delete(['remote-management'], '"v"')).rejects.toMatchObject(forbidden);
    await expect(
      fields.patch(['remote-management'], { 'secret-key': 'fictional' }, '"v"')
    ).rejects.toMatchObject(forbidden);
    await expect(
      fields.put(['remote-management'], { 'live-logs': {} }, '"v"')
    ).rejects.toMatchObject(forbidden);
    await expect(fields.patchRoot({ 'codex-api-key': [] }, '"v"')).rejects.toMatchObject(forbidden);
    await expect(
      fields.patchRoot({ 'remote-management': { 'access-path': '/new' } }, '"v"')
    ).rejects.toMatchObject(forbidden);
    await expect(
      fields.patch(['codex'], { 'live-media-relay': { 'ice-servers': [] } }, '"v"')
    ).rejects.toMatchObject(forbidden);
    await expect(
      fields.patchRoot({ 'oauth-excluded-models': { 'Gemini-Cli': [] } }, '"v"')
    ).rejects.toMatchObject(forbidden);
    await expect(fields.patchRoot({ 'proxy-pools': [] }, '"v"')).rejects.toMatchObject(forbidden);
    expect(adapter).not.toHaveBeenCalled();
    await fields.patch(['remote-management'], { 'live-logs': { enabled: true } }, '"v"', pinned());
    await fields.patchRoot(
      { 'remote-management': { diagnostics: { 'detail-level': 'safe' } } },
      '"v"',
      pinned()
    );
    expect(writes()).toHaveLength(2);
  });

  it('preserves literal dots, segment limits and legacy-alias-like dynamic keys', async () => {
    const path = ['usage-pricing', 'models', 'generative-language-api-key.v2', 'input-per-million'];
    await fields.put(path, 7, '"tag"', pinned());
    expect(decodeURIComponent(writes()[0].url!)).toBe('/config/' + path.join('/'));
    await fields.put(['x'.repeat(512)], 0, '"old"', pinned());
    await fields.patch(Array(64).fill('x'), 0, '"old"', pinned());
    expect(writes()).toHaveLength(3);
  });

  it('refuses unsafe or lossy JSON and invalid root patches before issuing a request', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    for (const value of [
      undefined,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      BigInt(12),
      () => 1,
      Symbol('test'),
      new Date(),
      new Map(),
      { drop: undefined },
      [undefined],
      new Array(1),
      circular,
      JSON.parse('{"__proto__":{"bad":true}}'),
      { nested: { constructor: 1 } },
      { toJSON: () => false },
    ]) {
      await expect(fields.put(strategy, value, '"v1"')).rejects.toMatchObject({
        code: 'invalid_json',
      });
    }
    for (const value of [null, [], 'not a mapping', false]) {
      await expect(
        fields.patchRoot(value as unknown as Record<string, unknown>, '"v1"')
      ).rejects.toMatchObject({ code: 'config_must_be_object' });
    }
    expect(adapter).not.toHaveBeenCalled();
  });

  it('requires a single quoted, non-weak tag for every mutation', async () => {
    for (const tag of [
      '',
      '""',
      'tag',
      '*',
      'W/"weak"',
      '"a", "b"',
      '"a\nvalue"',
      '"x\u007f"',
      '"space here"',
      ' "tag"',
      undefined as unknown as string,
    ]) {
      await expect(fields.put(strategy, false, tag)).rejects.toMatchObject({
        code: 'invalid_config_etag',
      });
      await expect(fields.patch(strategy, [], tag)).rejects.toMatchObject({
        code: 'invalid_config_etag',
      });
      await expect(fields.patchRoot({ debug: true }, tag)).rejects.toMatchObject({
        code: 'invalid_config_etag',
      });
      await expect(fields.delete(strategy, tag)).rejects.toMatchObject({
        code: 'invalid_config_etag',
      });
    }
    expect(adapter).not.toHaveBeenCalled();
  });

  it('keeps unknown paths, missing files and legacy route 404s as errors', async () => {
    await fields.supported();
    for (const [body, etag] of [
      [missing, undefined],
      [missing, 'W/"weak"'],
      ['route missing', '"tag"'],
      [{ code: 'task_not_found' }, '"tag"'],
    ] as const) {
      adapter.mockImplementationOnce(async (config) => reply(config, body, etag, 404));
      await expect(fields.get(strategy)).rejects.toMatchObject({ status: 404 });
    }
    adapter.mockImplementationOnce(async (config) => reply(config, missing, '"v"', 404));
    await expect(fields.delete(strategy, '"v"', pinned())).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
    expect(writes()).toHaveLength(1);
  });

  it('fails closed on malformed successful responses, including unversioned acknowledgments', async () => {
    await fields.supported();
    for (const data of [
      { path: 'another', value: 'secret' },
      { path: strategy.join('/') },
      null,
      {},
      'html',
    ]) {
      adapter.mockImplementationOnce(async (config) => reply(config, data, '"etag"'));
      await expect(fields.get(strategy)).rejects.toMatchObject({ code: 'invalid_config_response' });
    }
    for (const tag of [undefined, 'W/"weak"', '*', '"v1", "v2"']) {
      adapter.mockImplementationOnce(async (config) => reply(config, readData(1), tag));
      await expect(fields.get(strategy)).rejects.toMatchObject({ code: 'invalid_config_etag' });
      adapter.mockImplementationOnce(async (config) => reply(config, ok, tag));
      await expect(fields.put(strategy, 1, '"base"', pinned())).rejects.toMatchObject({
        code: 'invalid_config_etag',
      });
    }
    for (const data of [
      {},
      { status: 'error', applied: true },
      { ...ok, restart_required: 'true' },
    ]) {
      adapter.mockImplementationOnce(async (config) => reply(config, data, '"v"'));
      await expect(fields.put(strategy, 1, '"base"', pinned())).rejects.toMatchObject({
        code: 'invalid_config_response',
      });
    }
    expect(writes().every((r) => r.headers.get('If-Match') === '"base"')).toBe(true);
  });
});

describe('concurrency, cancellation and identity', () => {
  it('never rebases an older draft onto a later read or a version from a conflict', async () => {
    const original: ConfigFieldSnapshot<string> = await fields.get<string>(strategy);
    adapter.mockImplementationOnce(async (config) => reply(config, readData('newer'), '"fresh"'));
    const newer = await fields.get<string>(strategy);
    for (const [status, code] of [
      [409, 'config_changed'],
      [412, 'precondition_failed'],
    ] as const) {
      adapter.mockImplementationOnce(async (config) =>
        reply(
          config,
          { code, error: code, message: 'Read it again.', retryable: false },
          newer.etag,
          status
        )
      );
      const error = await fields.put(strategy, 'draft', original.etag).catch((e: unknown) => e);
      expect(error).toMatchObject({
        name: 'ApiError',
        message: 'Read it again.',
        status,
        code,
        data: { error: code, code },
        retryable: false,
      });
      expect(isConfigConflict(error)).toBe(true);
    }
    expect(writes().map((r) => r.headers.get('If-Match'))).toEqual(['"disk"', '"disk"']);
  });

  it('leaves a simultaneous conditional writer with a conflict and uses the winning tag only for an explicit undo', async () => {
    let tag = '"one"';
    let value = 'original';
    adapter.mockImplementation(async (config) => {
      if (config.url === '/config') return reply(config, capability, tag);
      if (config.method === 'get') return reply(config, readData(value), tag);
      if (config.headers.get('If-Match') !== tag)
        return reply(
          config,
          { error: 'precondition_failed', code: 'precondition_failed', message: 'conflict' },
          tag,
          412
        );
      tag = tag === '"one"' ? '"two"' : '"three"';
      value = JSON.parse(config.data);
      return reply(config, ok, tag);
    });
    const [left, right] = await Promise.all([
      fields.get<string>(strategy),
      fields.get<string>(strategy),
    ]);
    expect(requests().filter((r) => r.url === '/config')).toHaveLength(1);
    const pair = await Promise.allSettled([
      fields.put(strategy, 'first', left.etag),
      fields.put(strategy, 'second', right.etag),
    ]);
    const winner = pair.find((r) => r.status === 'fulfilled');
    expect(pair.filter((r) => r.status === 'rejected')).toHaveLength(1);
    if (!winner || winner.status !== 'fulfilled') throw new Error('missing winner');
    expect(writes()).toHaveLength(2);
    expect(value).toBe('first');
    await fields.restore(strategy, left, winner.value.etag);
    expect(value).toBe('original');
    expect(writes().map((r) => r.headers.get('If-Match'))).toEqual(['"one"', '"one"', '"two"']);
  });

  it.each(['read', 'write'])(
    'rejects a late stale read after a newer %s completes',
    async (mode) => {
      await fields.supported();
      const start = gate(),
        end = gate();
      adapter.mockImplementationOnce(async (config) => {
        start.open();
        await end.pending;
        return reply(config, readData('stale'), '"old"');
      });
      const pending = fields.get<string>(strategy);
      await start.pending;
      if (mode === 'read') await fields.get(strategy);
      else await fields.patch(['debug'], false, '"disk"', pinned());
      end.open();
      await expect(pending).rejects.toMatchObject({ code: 'config_changed', status: 409 });
    }
  );

  it('cancels independently during capability detection and never submits the canceled payload', async () => {
    const start = gate(),
      end = gate();
    const ctrl = new AbortController();
    adapter.mockImplementationOnce(async (config) => {
      start.open();
      await end.pending;
      return reply(config, capability, '"base"');
    });
    const pending = fields.put(strategy, 'canceled', '"base"', { signal: ctrl.signal });
    await start.pending;
    ctrl.abort();
    const otherRead = await fields.get(strategy);
    expect(otherRead.exists).toBe(true);
    end.open();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(fields.delete(strategy, '"base"', { signal: ctrl.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(writes()).toHaveLength(0);
  });

  it.each(['logout', 'dismiss'])(
    'aborts the in-flight transport on %s even with an explicit caller signal',
    async (mode) => {
      const controller = new AbortController();
      const options = { signal: controller.signal, connection: apiClient.captureConnection() };
      const before = await fields.get<string>(strategy, options);
      const started = gate();
      adapter.mockImplementationOnce(async (config) => {
        started.open();
        await new Promise<void>((resolve) =>
          config.signal?.addEventListener?.('abort', () => resolve(), { once: true })
        );
        return reply(config, ok, '"unconfirmed"');
      });
      const pending = fields.put(strategy, 'changed', before.etag, options);
      await started.pending;
      if (mode === 'logout') apiClient.disconnect();
      else controller.abort();
      expect(writes()[0].signal?.aborted).toBe(true);
      expect(controller.signal.aborted).toBe(mode === 'dismiss');
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(writes()).toHaveLength(1);
    }
  );

  it.each(['probe', 'get', 'put'])(
    'discards a late %s on A → B → A, including an old error',
    async (mode) => {
      const connection = apiClient.captureConnection();
      if (mode !== 'probe') await fields.supported({ connection });
      const start = gate(),
        end = gate();
      adapter.mockImplementationOnce(async (config) => {
        start.open();
        await end.pending;
        if (mode === 'get') return reply(config, missing, '"late"', 404);
        if (mode === 'put') return reply(config, { code: 'precondition_failed' }, '"late"', 412);
        return reply(config, capability, '"late"');
      });
      const task =
        mode === 'get'
          ? fields.get(strategy, { connection })
          : fields.put(strategy, 'queued', '"v"', { connection });
      await start.pending;
      apiClient.setConfig(other);
      apiClient.setConfig(active);
      end.open();
      await expect(task).rejects.toMatchObject({ name: 'AbortError', code: 'ERR_CANCELED' });
      await expect(fields.put(strategy, 'old', '"v"', { connection })).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(writes()).toHaveLength(mode === 'put' ? 1 : 0);
      expect((await fields.get(strategy)).exists).toBe(true);
      expect(requests().filter((r) => r.url === '/config')).toHaveLength(2);
    }
  );

  it('blocks an undo or old snapshot across connections even if the file bytes are identical', async () => {
    const connection = apiClient.captureConnection();
    const before = await fields.get(strategy);
    apiClient.setConfig(other);
    await expect(fields.restore(strategy, before, '"disk"')).rejects.toMatchObject({
      name: 'AbortError',
    });
    await expect(fields.get(strategy, { connection })).rejects.toMatchObject({
      name: 'AbortError',
    });
    adapter.mockImplementationOnce(async (config) =>
      reply(config, { [CONFIG_FIELDS_CAPABILITY]: false }, '"disk"', 200, second)
    );
    await expect(fields.put(strategy, 'legacy', '"disk"')).rejects.toMatchObject({
      code: 'config_fields_unsupported',
      status: 405,
    });
    expect(writes()).toHaveLength(0);
  });

  it('propagates server mismatch rather than treating it as a field conflict', async () => {
    const before = await fields.get(strategy);
    adapter.mockImplementationOnce(async (config) =>
      reply(config, ok, '"wrong-server"', 200, second)
    );
    const error = await fields.put(strategy, 'new', before.etag).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 409, code: SERVER_ID_MISMATCH });
    expect(isConfigConflict(error)).toBe(false);
    await expect(fields.delete(strategy, before.etag)).rejects.toMatchObject({
      code: SERVER_ID_MISMATCH,
    });
    expect(writes()).toHaveLength(1);
  });

  it.each(['runtime_update_failed', 'rollback_failed'])(
    'reports %s without retrying, advancing the version or automatically undoing',
    async (code) => {
      const original = await fields.get(strategy);
      adapter.mockImplementationOnce(async (config) =>
        reply(
          config,
          { code, error: code, message: 'Update failed.', retryable: false },
          '"possible-next"',
          500
        )
      );
      await expect(fields.put(strategy, 'new', original.etag)).rejects.toMatchObject({
        status: 500,
        code,
        retryable: false,
        message: 'Update failed.',
      });
      expect(original.etag).toBe('"disk"');
      expect(writes()).toHaveLength(1);
    }
  );

  it('does not share a probe across logins with the same address and a different key', async () => {
    const connection = apiClient.captureConnection();
    const original = await fields.get(strategy, { connection });
    apiClient.setConfig({ ...active, managementKey: 'changed-fixture-key' });
    await expect(
      fields.put(strategy, 'draft', original.etag, { connection })
    ).rejects.toMatchObject({ name: 'AbortError' });
    await fields.get(strategy);
    expect(requests().filter((r) => r.url === '/config')).toHaveLength(2);
    expect(requests()[3].headers.get('Authorization')).toBe('Bearer changed-fixture-key');
    expect(writes()).toHaveLength(0);
  });

  it('propagates an ambiguous write failure once, without exposing or replaying the request', async () => {
    const original = await fields.get(strategy);
    adapter.mockImplementationOnce(async (config) => {
      throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
    });
    const result = await fields
      .put(strategy, 'private-draft', original.etag)
      .catch((err: unknown) => err);
    expect(result).toMatchObject({ name: 'ApiError', code: 'ERR_NETWORK' });
    expect(JSON.stringify(result)).not.toMatch(/private-draft|fictional-key/);
    expect(writes()).toHaveLength(1);
  });

  it('preserves management auth failure handling and forwards retryability without retries', async () => {
    await fields.supported();
    const logout = vi.fn();
    window.addEventListener('unauthorized', logout);
    try {
      adapter.mockImplementationOnce(async (config) =>
        reply(config, { error: 'Unauthorized' }, undefined, 401)
      );
      await expect(fields.get(strategy)).rejects.toMatchObject({ status: 401, name: 'ApiError' });
      expect(logout).toHaveBeenCalledOnce();
      adapter.mockImplementationOnce(async (config) =>
        reply(
          config,
          {
            error: 'config_unavailable',
            code: 'config_unavailable',
            message: 'Busy',
            retryable: true,
            debug: 'private',
          },
          undefined,
          503
        )
      );
      const failed = await fields
        .put(strategy, 'sensitive draft', '"base"', pinned())
        .catch((err: unknown) => err);
      expect(failed).toMatchObject({
        status: 503,
        code: 'config_unavailable',
        retryable: true,
        message: 'Busy',
      });
      expect(JSON.stringify(failed)).not.toMatch(/fictional-key|sensitive draft|private/);
      expect(writes()).toHaveLength(1);
    } finally {
      window.removeEventListener('unauthorized', logout);
    }
  });
});

describe('field draft ownership', () => {
  it('binds a snapshot to its field and login even after B reads the same disk version', async () => {
    const before = await fields.get<string>(strategy);
    await expect(fields.patch(['debug'], true, before)).rejects.toMatchObject({
      code: 'invalid_path',
    });
    await expect(fields.delete(strategy, { ...before })).rejects.toMatchObject({
      code: 'invalid_path',
    });
    apiClient.setConfig(other, {});
    await expect(fields.put(strategy, 'random', before.etag)).rejects.toMatchObject({
      status: 409,
      code: 'config_changed',
    });
    const fresh = await fields.get<string>(strategy);
    expect(fresh.etag).toBe(before.etag);
    await expect(fields.put(strategy, 'random', before)).rejects.toMatchObject({
      name: 'AbortError',
    });
    await expect(fields.delete(strategy, before)).rejects.toMatchObject({ name: 'AbortError' });
    expect(writes()).toHaveLength(0);
    await fields.put(strategy, 'random', fresh);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].headers.get('If-Match')).toBe(fresh.etag);
  });

  it('allows the exact missing-field snapshot to authorize creation and a later undo', async () => {
    await fields.supported();
    adapter.mockImplementationOnce(async (config) => reply(config, missing, '"missing"', 404));
    const before = await fields.get(['debug']);
    const saved = await fields.put(['debug'], false, before);
    await fields.restore(['debug'], before, saved.etag);
    expect(writes().map((req) => [req.method, req.headers.get('If-Match')])).toEqual([
      ['put', '"missing"'],
      ['delete', '"next"'],
    ]);
  });

  it.each(['caller', 'logout'])(
    'joins cancellation without AbortSignal.any on %s',
    async (owner) => {
      const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
      Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined });
      try {
        const controller = new AbortController();
        const signal = controller.signal;
        const before = await fields.get(strategy, { signal });
        const started = gate();
        adapter.mockImplementationOnce(async (config) => {
          started.open();
          await new Promise<void>((resolve) => {
            config.signal?.addEventListener?.('abort', () => resolve(), { once: true });
          });
          return reply(config, ok, '"late"');
        });
        const pending = fields.put(strategy, 'random', before, { signal });
        await started.pending;
        if (owner === 'caller') controller.abort();
        else apiClient.disconnect();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        expect(signal.aborted).toBe(owner === 'caller');
        expect(writes()).toHaveLength(1);
      } finally {
        if (descriptor) Object.defineProperty(AbortSignal, 'any', descriptor);
        else Reflect.deleteProperty(AbortSignal, 'any');
      }
    }
  );
});
