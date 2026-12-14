import {
  AxiosError,
  type AxiosAdapter,
  type CreateAxiosDefaults,
  type InternalAxiosRequestConfig,
} from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import {
  EXPECTED_SERVER_ID_HEADER,
  SERVER_ID_HEADER,
  SERVER_ID_MISMATCH,
} from '@/services/api/serverIdentity';
import { obfuscatedStorage } from '@/services/storage/secureStorage';
import { STORAGE_KEY_AUTH } from '@/utils/constants';
import { useAuthStore } from './useAuthStore';
import { useConfigStore } from './useConfigStore';
import { useNotificationStore } from './useNotificationStore';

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

const A = 'cfdba273-668f-4b9d-b88b-28ad0bcf4d74';
const B = 'c705fcf1-0935-4fe1-b52c-0e24a1b007c1';
const credentials = {
  apiBase: 'https://panel.invalid',
  managementAccessPath: '/admin',
  managementKey: 'fixture-only',
  rememberPassword: true,
};
const credentialsB = {
  ...credentials,
  apiBase: 'https://other.invalid',
  managementKey: 'fixture-other',
};
function result(
  config: InternalAxiosRequestConfig,
  id: string | null = A,
  version = 'v1',
  data: unknown = { 'management-ui': {} }
) {
  return {
    config,
    data,
    status: 200,
    statusText: 'OK',
    headers: { ...(id ? { [SERVER_ID_HEADER]: id } : {}), 'X-CPA-VERSION': version },
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

beforeEach(() => {
  useAuthStore.getState().logout();
  localStorage.clear();
  useNotificationStore.getState().clearAll();
  adapter.mockReset().mockImplementation(async (config) => result(config));
});
afterEach(() => {
  useAuthStore.getState().logout();
  localStorage.clear();
  vi.useRealTimers();
});

describe('authenticated instance lifecycle', () => {
  it('freezes transport without remounting an editor or clearing its draft', async () => {
    await useAuthStore.getState().login(credentials);
    const before = useAuthStore.getState();
    const original = useConfigStore.getState().config;
    expect(before.serverId).toBe(A);
    expect(before.serverVersion).toBe('v1');
    localStorage.setItem('fixture-editor-draft', 'unsaved');
    sessionStorage.setItem('fixture-editor-session', 'unsaved');
    adapter.mockImplementationOnce(async (config) => result(config, B, 'v2'));
    await expect(apiClient.get('/config')).rejects.toMatchObject({ code: SERVER_ID_MISMATCH });
    const state = useAuthStore.getState();
    expect(state).toMatchObject({
      isAuthenticated: true,
      connectionStatus: 'connected',
      connectionGeneration: before.connectionGeneration,
      serverVersion: 'v1',
      serverId: A,
      serverIdMismatch: true,
      managementKey: credentials.managementKey,
    });
    expect(state.connectionError).toBeTruthy();
    expect(useConfigStore.getState().config).toBe(original);
    expect(localStorage.getItem('fixture-editor-draft')).toBe('unsaved');
    expect(sessionStorage.getItem('fixture-editor-session')).toBe('unsaved');
    sessionStorage.removeItem('fixture-editor-session');
    expect(localStorage.getItem('isLoggedIn')).toBeNull();
    expect(useNotificationStore.getState().notifications).toHaveLength(1);
    expect(await state.restoreSession()).toBe(false);
    expect(await state.checkAuth()).toBe(false);
    await expect(apiClient.put('/config.yaml', 'draft')).rejects.toMatchObject({
      code: SERVER_ID_MISMATCH,
    });
    expect(adapter).toHaveBeenCalledTimes(2);
    adapter.mockImplementationOnce(async (config) => result(config, B, 'v2'));
    await state.login(credentials);
    expect(apiClient.serverIdentity()).toMatchObject({ serverId: B, mismatch: false });
    expect(useAuthStore.getState()).toMatchObject({
      serverId: B,
      serverIdMismatch: false,
      serverVersion: 'v2',
      connectionGeneration: before.connectionGeneration + 1,
    });
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
    expect(adapter.mock.calls[2][0].headers.has(EXPECTED_SERVER_ID_HEADER)).toBe(false);
  });

  it('pins the remembered ID before auto-login and never silently accepts a server restart with a new ID', async () => {
    await useAuthStore.getState().login(credentials);
    const stored = obfuscatedStorage.getItem<{ state: { serverId: string } }>(STORAGE_KEY_AUTH);
    expect(stored?.state.serverId).toBe(A);
    apiClient.disconnect();
    useAuthStore.setState({ isAuthenticated: false, connectionStatus: 'disconnected' });
    adapter.mockImplementationOnce(async (config) => result(config, B));
    expect(await useAuthStore.getState().restoreSession()).toBe(false);
    expect(adapter.mock.calls[1][0].headers.get(EXPECTED_SERVER_ID_HEADER)).toBe(A);
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      serverId: A,
      serverIdMismatch: true,
    });
    expect(await useAuthStore.getState().checkAuth()).toBe(false);
    expect(adapter).toHaveBeenCalledTimes(2);
  });

  it('keeps a stable ID on restoration, including reads nested inside config discovery', async () => {
    useAuthStore.setState({ ...credentials, serverId: A });
    localStorage.setItem('isLoggedIn', 'true');
    adapter
      .mockImplementationOnce(async (config) => result(config, A, 'v3', {}))
      .mockImplementationOnce(async (config) => result(config, A, 'v3', 'management-ui: {}'));
    const one = useAuthStore.getState().restoreSession();
    const two = useAuthStore.getState().restoreSession();
    expect(await Promise.all([one, two])).toEqual([true, true]);
    expect(
      adapter.mock.calls.map(([c]) => [c.url, c.headers.get(EXPECTED_SERVER_ID_HEADER)])
    ).toEqual([
      ['/config', A],
      ['/config.yaml', A],
    ]);
    expect(useAuthStore.getState()).toMatchObject({
      serverId: A,
      serverVersion: 'v3',
      serverIdMismatch: false,
    });
  });

  it('prevents a swallowed nested mismatch from committing a successful login', async () => {
    adapter
      .mockImplementationOnce(async (config) => result(config, A, 'v1', {}))
      .mockImplementationOnce(async (config) => result(config, B, 'v2', 'management-ui: {}'));
    await expect(useAuthStore.getState().login(credentials)).rejects.toMatchObject({
      code: SERVER_ID_MISMATCH,
    });
    expect(adapter.mock.calls[1][0].headers.get(EXPECTED_SERVER_ID_HEADER)).toBe(A);
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      serverIdMismatch: true,
    });
    expect(localStorage.getItem('isLoggedIn')).toBeNull();
  });

  it.each([200, 401])(
    'isolates a competing login and late %s from the winning connection',
    async (status) => {
      const started = deferred(),
        finish = deferred();
      adapter
        .mockImplementationOnce(async (config) => {
          started.resolve();
          await finish.promise;
          if (status === 401)
            throw new AxiosError(
              'fixture',
              undefined,
              config,
              {},
              { ...result(config, null), status }
            );
          return result(config, A, 'stale', { 'management-ui': {}, debug: true });
        })
        .mockImplementationOnce(async (config) =>
          result(config, B, 'current', { 'management-ui': {}, debug: false })
        );
      const first = useAuthStore.getState().login(credentials);
      await started.promise;
      await useAuthStore.getState().login(credentialsB);
      finish.resolve();
      await expect(first).rejects.toMatchObject({ code: 'ERR_CANCELED' });
      expect(adapter.mock.calls.map(([c]) => [c.baseURL, c.headers.get('Authorization')])).toEqual([
        ['https://panel.invalid/admin/v0/management', 'Bearer fixture-only'],
        ['https://other.invalid/admin/v0/management', 'Bearer fixture-other'],
      ]);
      expect(useConfigStore.getState().config?.debug).toBe(false);
      expect(useAuthStore.getState()).toMatchObject({
        isAuthenticated: true,
        serverId: B,
        serverVersion: 'current',
        managementKey: credentialsB.managementKey,
      });
    }
  );

  it('prevents a late login from undoing logout and clears the transport key', async () => {
    const started = deferred(),
      finish = deferred();
    adapter.mockImplementationOnce(async (config) => {
      started.resolve();
      await finish.promise;
      return result(config);
    });
    const pending = useAuthStore.getState().login(credentials);
    await started.promise;
    const old = apiClient.captureConnection();
    useAuthStore.getState().logout();
    finish.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      serverId: null,
      managementKey: '',
    });
    expect(apiClient.captureConnection()).toMatchObject({ apiBase: '', managementKey: '' });
    await expect(apiClient.deleteAtConnection(old, '/logs')).rejects.toMatchObject({
      code: 'ERR_CANCELED',
    });
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it('does not attach a legacy secret to a different remembered origin', async () => {
    useAuthStore.setState({
      apiBase: credentialsB.apiBase,
      managementAccessPath: '/new',
      managementKey: '',
    });
    localStorage.setItem('isLoggedIn', 'true');
    obfuscatedStorage.setItem('apiBase', credentials.apiBase);
    obfuscatedStorage.setItem('managementKey', credentials.managementKey);
    expect(await useAuthStore.getState().restoreSession()).toBe(false);
    expect(useAuthStore.getState().managementKey).toBe('');
    expect(adapter).not.toHaveBeenCalled();
  });

  it('allows unversioned older services and resets a previous binding on explicit login', async () => {
    await useAuthStore.getState().login(credentials);
    const old = apiClient.captureConnection();
    adapter.mockImplementation(async (config) => result(config, null, 'legacy'));
    await useAuthStore.getState().login({ ...credentials, rememberPassword: false });
    await apiClient.patch('/debug', {});
    expect(adapter.mock.calls[2][0].headers.has(EXPECTED_SERVER_ID_HEADER)).toBe(false);
    expect(useAuthStore.getState()).toMatchObject({
      serverId: null,
      serverIdMismatch: false,
      serverVersion: 'legacy',
    });
    const saved = obfuscatedStorage.getItem<{ state: Record<string, unknown> }>(STORAGE_KEY_AUTH);
    expect(saved?.state).not.toHaveProperty('managementKey');
    expect(saved?.state).not.toHaveProperty('serverId');
    await expect(apiClient.postAtConnection(old, '/operation')).rejects.toMatchObject({
      code: 'ERR_CANCELED',
    });
  });

  it('still signs out on a current unauthorized response', async () => {
    await useAuthStore.getState().login(credentials);
    adapter.mockImplementationOnce(async (config) => {
      throw new AxiosError(
        'fixture',
        undefined,
        config,
        {},
        { ...result(config, null), status: 401 }
      );
    });
    await expect(apiClient.get('/current')).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      serverId: null,
      connectionStatus: 'disconnected',
    });
    expect(apiClient.captureConnection().managementKey).toBe('');
  });
});

it('cancels startup retry when a manual login takes ownership', async () => {
  vi.useFakeTimers();
  useAuthStore.setState({ ...credentials, serverId: A });
  localStorage.setItem('isLoggedIn', 'true');
  const attempted = deferred();
  adapter
    .mockImplementationOnce(async (config) => {
      attempted.resolve();
      throw new AxiosError(
        'starting',
        undefined,
        config,
        {},
        { ...result(config, A), status: 503 }
      );
    })
    .mockImplementationOnce(async (config) => result(config, B, 'manual'));
  const restore = useAuthStore.getState().restoreSession();
  await attempted.promise;
  await vi.advanceTimersByTimeAsync(5);
  await useAuthStore.getState().login(credentialsB);
  await vi.advanceTimersByTimeAsync(25000);
  expect(await restore).toBe(false);
  expect(useAuthStore.getState()).toMatchObject({
    serverId: B,
    serverVersion: 'manual',
    managementKey: credentialsB.managementKey,
  });
  expect(adapter).toHaveBeenCalledTimes(2);
});

it('does not remount editors when an explicit session check discovers a mismatch', async () => {
  await useAuthStore.getState().login(credentials);
  const generation = useAuthStore.getState().connectionGeneration;
  adapter.mockImplementationOnce(async (config) => result(config, B));
  expect(await useAuthStore.getState().checkAuth()).toBe(false);
  expect(useAuthStore.getState()).toMatchObject({
    serverIdMismatch: true,
    serverId: A,
    connectionGeneration: generation,
    isAuthenticated: true,
  });
});

it('does not send a saved key to the detected origin when its stored target is missing', async () => {
  useAuthStore.setState({
    apiBase: '',
    managementKey: credentials.managementKey,
    rememberPassword: true,
  });
  localStorage.setItem('isLoggedIn', 'true');
  expect(await useAuthStore.getState().restoreSession()).toBe(false);
  expect(adapter).not.toHaveBeenCalled();
  expect(useAuthStore.getState().managementKey).toBe('');
});

it('keeps a temporary restriction visible after automatic sign-in fails without replaying it', async () => {
  useAuthStore.setState({ ...credentials, serverId: A });
  localStorage.setItem('isLoggedIn', 'true');
  adapter.mockImplementationOnce(async (config) => {
    const data = { code: 'management_ip_banned', error: 'blocked', retry_after: 153 };
    throw new AxiosError('fixture', undefined, config, {}, { ...result(config, A, 'dev', data), status: 403 });
  });
  expect(await useAuthStore.getState().restoreSession()).toBe(false);
  expect(adapter).toHaveBeenCalledOnce();
  expect(useAuthStore.getState().restoreRestriction).toMatch(/\d{2}:\d{2}:\d{2}/);
  useAuthStore.getState().logout();
  expect(useAuthStore.getState().restoreRestriction).toBeUndefined();
});
