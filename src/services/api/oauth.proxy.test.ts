import { beforeEach, it, expect, vi } from 'vitest';
const api = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'original' }),
  getAtConnection: vi.fn(),
  postAtConnection: vi.fn(),
  patchAtConnection: vi.fn(),
  deleteAtConnection: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: api }));
import { oauthApi } from './oauth';

beforeEach(() => {
  vi.clearAllMocks();
});
it('keeps the legacy start request when no proxy was set', async () => {
  await oauthApi.startAuth('anthropic');
  expect(api.getAtConnection).toHaveBeenCalledWith({ apiBase: 'original' }, '/anthropic-auth-url', {
    params: { is_webui: true },
  });
  expect(api.postAtConnection).not.toHaveBeenCalled();
});
it('does not send proxy credentials to a legacy server', async () => {
  api.getAtConnection.mockResolvedValue({});
  await expect(
    oauthApi.startAuth('codex', undefined, {
      proxy_url: 'http://fixture:test@proxy.invalid',
      save_proxy: true,
    })
  ).rejects.toThrow();
  expect(api.postAtConnection).not.toHaveBeenCalled();
});
it.each(['codex', 'anthropic', 'antigravity', 'kimi', 'xai'] as const)(
  'keeps %s proxy credentials out of URLs and preserves login mode',
  async (provider) => {
    api.getAtConnection.mockResolvedValue({ 'oauth-login-proxy-supported': true });
    const proxy = {
      proxy_url: 'http://fixture:test@proxy.invalid',
      save_proxy: provider !== 'kimi',
    };
    await oauthApi.startAuth(provider, 'pkce', proxy);
    const params =
      provider === 'xai' ? { flow: 'pkce' } : provider === 'kimi' ? {} : { is_webui: true };
    expect(api.postAtConnection).toHaveBeenCalledWith(
      { apiBase: 'original' },
      '/' + provider + '-auth-url',
      proxy,
      { params }
    );
  }
);

it('opts into result tracking only for logins on a supporting server', async () => {
  const signal = new AbortController().signal;
  await oauthApi.getAuthStatus('sample', undefined, signal);
  await oauthApi.getAuthStatus('sample', undefined, signal, true);
  expect(api.getAtConnection.mock.calls).toEqual([
    [{ apiBase: 'original' }, '/get-auth-status', { params: { state: 'sample' }, signal }],
    [
      { apiBase: 'original' },
      '/get-auth-status',
      { params: { state: 'sample', require_known: true }, signal },
    ],
  ]);
});

it.each([undefined, '"settings-version"'])(
  'pins a Google Ultra write to the original login and version %s',
  async (etag) => {
    const connection = { apiBase: 'https://panel.invalid', managementKey: '', timeout: 1000 };
    const { signal } = new AbortController();
    const settings = { 'client-id': 'fixture', 'client-version': 'example' };
    await oauthApi.saveGoogleUltra(settings, { connection, signal, etag });
    expect(api.patchAtConnection).toHaveBeenCalledExactlyOnceWith(
      connection,
      '/google-ultra',
      settings,
      {
        signal,
        headers: etag ? { 'If-Match': etag } : undefined,
      }
    );
  }
);
