import { act, cleanup, renderHook } from '@testing-library/react';
import {
  AxiosError,
  type AxiosAdapter,
  type CreateAxiosDefaults,
  type InternalAxiosRequestConfig,
} from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configApi } from '@/services/api/config';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useColumnPreferences } from './useColumnPreferences';

// Keep the same limited barrel as the unauthenticated usage card tests.
vi.mock('@/stores', () => ({ useUsageStatsStore: vi.fn() }));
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

const target = {
  apiBase: 'https://fixture.invalid',
  managementAccessPath: '/private-path',
  managementKey: 'fictional-key',
};
const path = 'management-ui/usage-detail-columns';
const url = `/config/${path}`;
const capabilities = { 'usage-detail-columns-supported': true, 'config-fields-supported': true };
const raw = (columns?: unknown, flags: Record<string, unknown> = capabilities) => ({
  ...flags,
  'management-ui': {
    'credential-traffic': false,
    future: 'keep',
    ...(columns === undefined ? {} : { 'usage-detail-columns': columns }),
  },
});
const read = vi.fn<AxiosAdapter>();
const write = vi.fn<AxiosAdapter>();
let disk: unknown;

function response(
  config: InternalAxiosRequestConfig,
  data: unknown,
  status = 200,
  etag = '"disk"'
) {
  const result = { config, data, status, statusText: 'fixture', headers: { etag } };
  if (config.validateStatus && !config.validateStatus(status)) {
    throw new AxiosError('fixture', AxiosError.ERR_BAD_REQUEST, config, {}, result);
  }
  return result;
}

async function connect(config = raw(), connection = target) {
  adapter.mockImplementation(async (req) => {
    if (req.method === 'get' && req.url === '/config') return response(req, config, 200, '"live"');
    if (req.method === 'get' && req.url === url) return read(req);
    if (req.method === 'put' && req.url === url) return write(req);
    throw new Error('Unexpected request');
  });
  await act(async () => useAuthStore.getState().login(connection));
  adapter.mockClear();
}

function gate() {
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  return { release, pending };
}

type Save = ReturnType<typeof useColumnPreferences>['save'];
const commit = (save: Save, columns: readonly string[]) => act(async () => save(columns));

beforeEach(() => {
  disk = undefined;
  adapter.mockReset();
  read
    .mockReset()
    .mockImplementation(async (req) =>
      disk === undefined
        ? response(req, { code: 'not_found' }, 404)
        : response(req, { path, value: disk })
    );
  write.mockReset().mockImplementation(async (req) => {
    disk = JSON.parse(req.data);
    return response(req, { status: 'ok', applied: true }, 200, '"next"');
  });
});

afterEach(() => {
  cleanup();
  useAuthStore.getState().logout();
  localStorage.clear();
});

describe('shared usage detail columns', () => {
  it('renders without a session and never probes or writes while disconnected', async () => {
    const { result } = renderHook(useColumnPreferences);
    expect(result.current).toMatchObject({ shared: false, saving: false, saved: undefined });
    expect(await commit(result.current.save, ['model'])).toBe('changed');
    expect(adapter).not.toHaveBeenCalled();
  });

  it('creates against a versioned 404, preserves order and siblings, and resets with []', async () => {
    await connect();
    const { result, rerender } = renderHook(useColumnPreferences, { reactStrictMode: true });
    const other = renderHook(useColumnPreferences);
    rerender();
    expect(result.current).toMatchObject({ shared: true, saving: false, saved: undefined });
    expect(adapter).not.toHaveBeenCalled();
    const columns = ['future_2', 'model', 'timestamp'];
    const saving = result.current.save;
    let outcome!: ReturnType<Save>;
    act(() => {
      outcome = saving(columns);
      columns.reverse();
    });
    const expected = ['future_2', 'model', 'timestamp'];
    expect(result.current).toMatchObject({ saving: true, saved: expected });
    expect(other.result.current.saved).toBeUndefined();
    expect(await act(async () => outcome)).toBe('saved');
    expect(adapter.mock.calls.map(([req]) => [req.method, req.url])).toEqual([
      ['get', '/config'],
      ['get', url],
      ['put', url],
    ]);
    const [put] = write.mock.calls[0];
    expect(put.headers.get('If-Match')).toBe('"disk"');
    expect(JSON.parse(put.data)).toEqual(expected);
    expect(result.current).toMatchObject({ saved: expected, saving: false });
    expect(other.result.current.saved).toEqual(expected);
    expect(useConfigStore.getState().config?.raw).toEqual(raw(expected));
    expect(useConfigStore.getState().isCacheValid()).toBe(false);
    expect(await commit(saving, ['source'])).toBe('conflict');
    expect(await commit(result.current.save, [])).toBe('saved');
    expect(disk).toEqual([]);
    expect(result.current.saved).toBeUndefined();
    expect(useConfigStore.getState().config?.raw).toEqual(raw());
  });

  it('rejects malformed IDs, duplicates and excess columns before any request', async () => {
    await connect(raw([]));
    const { result } = renderHook(useColumnPreferences);
    expect(result.current.saved).toBeUndefined();
    const max = ['x'.repeat(64), ...Array.from({ length: 63 }, (_, i) => `c_${i}`)];
    for (const invalid of [
      [''],
      ['A'],
      ['x-y'],
      ['_id'],
      ['1id'],
      ['x\n'],
      ['x'.repeat(65)],
      ['x', 'x'],
      [...max, 'z'],
    ]) {
      expect(await commit(result.current.save, invalid)).toBe('error');
    }
    expect(adapter).not.toHaveBeenCalled();
    expect(await commit(result.current.save, max)).toBe('saved');
    expect(disk).toEqual(max);
  });

  it('detects a reordered or removed field on disk without overwriting it', async () => {
    await connect(raw(['model', 'timestamp']));
    const { result } = renderHook(useColumnPreferences);
    disk = ['timestamp', 'model'];
    expect(await commit(result.current.save, ['future'])).toBe('conflict');
    expect(result.current.saved).toEqual(disk);
    disk = undefined;
    expect(await commit(result.current.save, ['future'])).toBe('conflict');
    expect(result.current.saved).toBeUndefined();
    expect(write).not.toHaveBeenCalled();
  });

  it.each([409, 412])('refreshes the field on %i without replaying the write', async (status) => {
    disk = ['model'];
    await connect(raw(disk));
    write.mockImplementationOnce(async (req) => {
      disk = ['newer'];
      return response(req, { code: 'config_changed' }, status);
    });
    const { result } = renderHook(useColumnPreferences);
    expect(await commit(result.current.save, ['timestamp'])).toBe('conflict');
    expect(result.current).toMatchObject({ saving: false, saved: ['newer'] });
    expect(write).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('treats an unqualified 409 as a conflict and rejects malformed recovery data', async () => {
    disk = ['model'];
    await connect(raw(disk));
    write.mockImplementationOnce(async (req) => {
      disk = ['duplicate', 'duplicate'];
      return response(req, {}, 409);
    });
    const { result } = renderHook(useColumnPreferences);
    expect(await commit(result.current.save, ['timestamp'])).toBe('reload_failed');
    expect(result.current.saved).toEqual(['model']);
    read.mockRejectedValueOnce(new Error('offline'));
    expect(await act(async () => result.current.reload())).toBe('reload_failed');
    disk = ['source', 'future_new'];
    expect(await act(async () => result.current.reload())).toBe('conflict');
    expect(result.current.saved).toEqual(disk);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('rolls back failed saves and declines malformed field data without local fallback', async () => {
    await connect(raw(['model']));
    const { result } = renderHook(useColumnPreferences);
    disk = ['duplicate', 'duplicate'];
    expect(await commit(result.current.save, ['source'])).toBe('error');
    expect(write).not.toHaveBeenCalled();
    disk = ['model'];
    write.mockRejectedValueOnce(new Error('offline'));
    const store = vi.spyOn(Storage.prototype, 'setItem');
    expect(await commit(result.current.save, [])).toBe('error');
    expect(result.current).toMatchObject({ shared: true, saving: false, saved: ['model'] });
    expect(store).not.toHaveBeenCalled();
  });

  it('does not create an unversioned missing field or downgrade during a config refresh', async () => {
    await connect();
    const { result } = renderHook(useColumnPreferences);
    read.mockImplementationOnce(async (req) => response(req, { code: 'not_found' }, 404, ''));
    const store = vi.spyOn(Storage.prototype, 'setItem');
    expect(await commit(result.current.save, ['model'])).toBe('error');
    expect(write).not.toHaveBeenCalled();
    act(() => useConfigStore.getState().clearCache());
    expect(await commit(result.current.save, ['timestamp'])).toBe('changed');
    expect(store).not.toHaveBeenCalled();
  });

  it('keeps unrelated hot updates and prevents an older full fetch from undoing a save', async () => {
    disk = ['model'];
    await connect(raw(disk));
    const { result } = renderHook(useColumnPreferences);
    const save = result.current.save;
    const old = gate();
    const stale = { raw: raw(disk) };
    vi.spyOn(configApi, 'getConfig').mockImplementationOnce(async () => {
      await old.pending;
      return stale;
    });
    const fetch = useConfigStore.getState().fetchConfig(undefined, true);
    act(() => useConfigStore.setState({ config: { raw: { ...raw(disk), other: 'keep' } } }));
    expect(await commit(save, ['future_1'])).toBe('saved');
    old.release();
    await act(async () => fetch);
    expect(useConfigStore.getState().config?.raw).toEqual({ ...raw(['future_1']), other: 'keep' });
    expect(result.current.saved).toEqual(['future_1']);
  });

  it('rejects repeated clicks and a stale read after a hot update', async () => {
    await connect(raw(['model']));
    const { result } = renderHook(useColumnPreferences);
    const request = gate();
    read.mockImplementationOnce(async (req) => {
      await request.pending;
      return response(req, { path, value: ['model'] });
    });
    const save = result.current.save;
    let first!: ReturnType<Save>;
    act(() => {
      first = save(['timestamp']);
    });
    expect(await commit(save, ['source'])).toBe('error');
    act(() => useConfigStore.setState({ config: { raw: raw(['other']) } }));
    request.release();
    expect(await act(async () => first)).toBe('conflict');
    expect(result.current).toMatchObject({ saved: ['other'], saving: false });
    expect(write).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['model', 'saved'],
    ['other', 'conflict'],
  ])('does not supersede a live update to %s while awaiting PUT', async (id, status) => {
    await connect();
    const { result } = renderHook(useColumnPreferences);
    write.mockImplementationOnce(async (req) => {
      useConfigStore.setState({ config: { raw: raw([id]) } });
      return response(req, { status: 'ok', applied: true }, 200, '"next"');
    });
    expect(await commit(result.current.save, ['model'])).toBe(status);
    expect(result.current.saved).toEqual([id]);
  });

  it.each(['get', 'put'])(
    'retires a late %s across a reconnect to the same address',
    async (method) => {
      await connect();
      const { result } = renderHook(useColumnPreferences);
      const started = gate();
      const delayed = gate();
      const request = method === 'get' ? read : write;
      request.mockImplementationOnce(async (req) => {
        started.release();
        await delayed.pending;
        return method === 'get'
          ? response(req, { code: 'not_found' }, 404)
          : response(req, { status: 'ok', applied: true });
      });
      const save = result.current.save;
      let old!: ReturnType<Save>;
      await act(async () => {
        old = save(['old']);
        await started.pending;
      });
      await connect(raw(['new']));
      expect(result.current).toMatchObject({ saved: ['new'], saving: false });
      expect(request.mock.calls[0][0].signal?.aborted).toBe(true);
      expect(await commit(save, ['stale'])).toBe('changed');
      delayed.release();
      expect(await act(async () => old)).toBe('changed');
      expect(result.current.saved).toEqual(['new']);
      expect(write).toHaveBeenCalledTimes(method === 'get' ? 0 : 1);
      expect(adapter).not.toHaveBeenCalled();
    }
  );

  it('cancels pending reads on unmount before a write can start', async () => {
    await connect();
    const { result, unmount } = renderHook(useColumnPreferences);
    const started = gate();
    const delayed = gate();
    read.mockImplementationOnce(async (req) => {
      started.release();
      await delayed.pending;
      return response(req, { code: 'not_found' }, 404);
    });
    let pending!: ReturnType<Save>;
    await act(async () => {
      pending = result.current.save(['model']);
      await started.pending;
    });
    unmount();
    delayed.release();
    expect(await pending).toBe('changed');
    expect(write).not.toHaveBeenCalled();
  });
});

describe('browser-only usage detail columns', () => {
  const legacy = raw(['server_only'], {});

  it.each([false, true])(
    'checks the baseline and login inside a queued storage lock (reconnect=%s)',
    async (reconnect) => {
      await connect(legacy);
      const { result } = renderHook(useColumnPreferences);
      const waiting = gate();
      const request = vi.fn(async (key: string, options: LockOptions, commit: () => string) => {
        await waiting.pending;
        if (!options.signal?.aborted) localStorage.setItem(key, '["source"]');
        return commit();
      });
      vi.spyOn(window, 'navigator', 'get').mockReturnValue(
        Object.create(navigator, { locks: { value: { request } } })
      );
      let pending!: ReturnType<Save>;
      act(() => {
        pending = result.current.save(['model']);
      });
      expect(result.current.saving).toBe(true);
      expect(request).toHaveBeenCalledTimes(1);
      const [key, options] = request.mock.calls[0];
      if (reconnect) await connect(legacy);
      expect(options.signal?.aborted).toBe(reconnect);
      waiting.release();
      expect(await act(async () => pending)).toBe(reconnect ? 'changed' : 'conflict');
      expect(localStorage.getItem(key)).toBe(reconnect ? null : '["source"]');
      expect(adapter).not.toHaveBeenCalled();
    }
  );

  it('avoids synchronous storage reads on ordinary table rerenders', async () => {
    await connect(legacy);
    const { result, rerender } = renderHook(useColumnPreferences);
    expect(await commit(result.current.save, ['model'])).toBe('saved');
    const saved = result.current.saved;
    const get = vi.spyOn(Storage.prototype, 'getItem');
    rerender();
    rerender();
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' })));
    expect(result.current.saved).toBe(saved);
    expect(get).not.toHaveBeenCalled();
  });

  it('detects an edit from another tab even before the storage event arrives', async () => {
    await connect(legacy);
    const { result } = renderHook(useColumnPreferences);
    const store = vi.spyOn(Storage.prototype, 'setItem');
    expect(await commit(result.current.save, ['model'])).toBe('saved');
    const [key] = store.mock.calls[0];
    localStorage.setItem(key, '["other","future_3"]');
    expect(await commit(result.current.save, [])).toBe('conflict');
    expect(result.current.saved).toEqual(['other', 'future_3']);
    expect(localStorage.getItem(key)).toBe('["other","future_3"]');
    expect(adapter).not.toHaveBeenCalled();
  });

  it.each([
    { 'config-fields-supported': true },
    { 'usage-detail-columns-supported': true },
    { ...capabilities, 'usage-detail-columns-supported': 'true' },
  ])('requires both literal flags for sharing (%j)', async (flags) => {
    await connect(raw(['server_only'], flags));
    const { result } = renderHook(useColumnPreferences);
    expect(result.current).toMatchObject({ shared: false, saved: undefined });
    expect(await commit(result.current.save, ['future_id'])).toBe('saved');
    expect(result.current.saved).toEqual(['future_id']);
    expect(adapter).not.toHaveBeenCalled();
  });

  it('isolates servers, shares ordered IDs across local views and keeps credentials out of storage', async () => {
    await connect(legacy);
    const { result } = renderHook(useColumnPreferences);
    const other = renderHook(useColumnPreferences);
    const store = vi.spyOn(Storage.prototype, 'setItem');
    const columns = ['new_2', 'model', 'timestamp'];
    const save = result.current.save;
    expect(await commit(save, columns)).toBe('saved');
    expect(store).toHaveBeenCalledTimes(1);
    const [key, value] = store.mock.calls[0];
    expect(JSON.parse(value)).toEqual(columns);
    for (const part of Object.values(target)) expect(key + value).not.toContain(part);
    expect(other.result.current.saved).toEqual(columns);
    expect(adapter).not.toHaveBeenCalled();
    await connect(legacy, { ...target, apiBase: 'https://second.invalid' });
    expect(result.current.saved).toBeUndefined();
    expect(await commit(save, [])).toBe('changed');
    await connect(legacy, { ...target, managementAccessPath: '/different' });
    expect(result.current.saved).toBeUndefined();
    await connect(legacy, { ...target, managementKey: 'rotated-fixture' });
    expect(result.current.saved).toEqual(columns);
    await connect();
    expect(result.current).toMatchObject({ shared: true, saved: undefined });
    await connect(legacy);
    expect(await commit(result.current.save, [])).toBe('saved');
    expect(localStorage.getItem(key)).toBeNull();
    expect(result.current.saved).toBeUndefined();
    expect(adapter).not.toHaveBeenCalled();
  });

  it('ignores corrupt storage and reports failures without claiming a successful write', async () => {
    await connect(legacy);
    const { result } = renderHook(useColumnPreferences);
    const store = vi.spyOn(Storage.prototype, 'setItem');
    expect(await commit(result.current.save, ['model'])).toBe('saved');
    const [key] = store.mock.calls[0];
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
      throw new Error('read blocked');
    });
    expect(await commit(result.current.save, [])).toBe('error');
    expect(result.current.saved).toEqual(['model']);
    store.mockImplementationOnce(() => {
      throw new Error('storage blocked');
    });
    expect(await commit(result.current.save, ['source'])).toBe('error');
    expect(result.current.saved).toEqual(['model']);
    for (const value of ['[', '["x","x"]', '["Bad"]', '{}']) {
      act(() => {
        localStorage.setItem(key, value);
        window.dispatchEvent(new StorageEvent('storage', { key }));
      });
      expect(result.current.saved).toBeUndefined();
    }
    expect(adapter).not.toHaveBeenCalled();
  });
});
