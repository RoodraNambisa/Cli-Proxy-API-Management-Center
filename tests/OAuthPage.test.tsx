import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { OAuthPage } from '@/pages/OAuthPage';

const mocks = vi.hoisted(() => ({
  proxySupported: false,
  generation: 1,
  connection: { apiBase: 'fixture' },
  raw: {} as Record<string, unknown>,
  saveGoogleUltra: vi.fn(),
  getModelDefinitions: vi.fn(),
  startAuth: vi.fn(),
  getAuthStatus: vi.fn(),
  cancelAuth: vi.fn(),
  submitCallback: vi.fn(),
  listAuthFiles: vi.fn(),
  copyToClipboard: vi.fn(),
  showNotification: vi.fn(),
  open: vi.fn(),
}));

vi.mock('@/stores/useAuthStore', () => ({
  useAuthStore: (select: (state: object) => unknown) =>
    select({
      connectionStatus: 'connected',
      apiBase: 'https://fixture.invalid',
      connectionGeneration: mocks.generation,
    }),
}));

vi.mock('@/services/api/oauth', () => ({
  oauthApi: {
    saveGoogleUltra: mocks.saveGoogleUltra,
    startAuth: mocks.startAuth,
    getAuthStatus: mocks.getAuthStatus,
    cancelAuth: mocks.cancelAuth,
    submitCallback: mocks.submitCallback,
  },
}));

vi.mock('@/services/api/authFiles', () => ({
  authFilesApi: {
    list: mocks.listAuthFiles,
    getModelDefinitions: mocks.getModelDefinitions,
  },
}));

vi.mock('@/services/api/vertex', () => ({
  vertexApi: {
    importCredential: vi.fn(),
  },
}));

vi.mock('@/utils/clipboard', () => ({
  copyToClipboard: mocks.copyToClipboard,
}));

vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => mocks.connection },
}));
vi.mock('@/stores', () => ({
  useAuthStore: (selector: (state: { connectionGeneration: number }) => unknown) =>
    selector({ connectionGeneration: mocks.generation }),
  useConfigStore: (select: (state: unknown) => unknown) =>
    select({
      config: { raw: { ...mocks.raw, 'oauth-login-proxy-supported': mocks.proxySupported } },
      fetchConfig: vi.fn(),
    }),
  useNotificationStore: () => ({ showNotification: mocks.showNotification }),
  useThemeStore: (selector: (state: { resolvedTheme: 'light' }) => unknown) =>
    selector({ resolvedTheme: 'light' }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; time?: string }) =>
      options?.defaultValue ?? (options?.time ? `${key} ${options.time}` : key),
  }),
}));

const renderPage = () =>
  render(
    <MemoryRouter>
      <OAuthPage />
    </MemoryRouter>
  );

const startXaiLogin = async () => {
  await act(async () => {
    fireEvent.click(screen.getByText('auth_login.xai_oauth_button'));
    await Promise.resolve();
  });
};

describe('OAuth provider sessions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.proxySupported = false;
    mocks.generation = 1;
    mocks.getModelDefinitions.mockReset().mockResolvedValue([]);
    mocks.startAuth.mockReset();
    mocks.getAuthStatus.mockReset();
    mocks.cancelAuth.mockReset().mockResolvedValue({ status: 'ok', cancelled: true });
    mocks.submitCallback.mockReset();
    mocks.listAuthFiles.mockReset().mockResolvedValue({ files: [] });
    mocks.copyToClipboard.mockReset().mockResolvedValue(true);
    mocks.showNotification.mockReset();
    mocks.open.mockReset();
    vi.stubGlobal('open', mocks.open);
    mocks.startAuth.mockResolvedValue({
      status: 'ok',
      url: 'https://accounts.x.ai/device',
      state: 'xai-state',
      flow: 'device',
      user_code: 'ABCD-EFGH',
      expires_in: 900,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('shows and copies user_code, opens the URL, and handles wait then success', async () => {
    mocks.getAuthStatus
      .mockResolvedValueOnce({ status: 'wait' })
      .mockResolvedValueOnce({ status: 'ok' });
    renderPage();
    await startXaiLogin();

    expect(screen.getByText('ABCD-EFGH')).not.toBeNull();
    expect(screen.getByText('auth_login.xai_expires_in 15:00')).not.toBeNull();
    expect(mocks.open).toHaveBeenCalledWith(
      'https://accounts.x.ai/device',
      '_blank',
      'noopener,noreferrer'
    );

    await act(async () => {
      fireEvent.click(screen.getByText('auth_login.xai_copy_user_code'));
      await Promise.resolve();
    });
    expect(mocks.copyToClipboard).toHaveBeenCalledWith('ABCD-EFGH');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(mocks.getAuthStatus).toHaveBeenCalledTimes(2);
    expect(mocks.listAuthFiles).toHaveBeenCalledTimes(1);
    expect(screen.getByText('auth_login.xai_oauth_status_success')).not.toBeNull();
  });

  test('keeps the login proxy hidden for legacy servers', () => {
    renderPage();
    expect(screen.queryByText('oauth_proxy.title')).toBeNull();
  });

  test('sends only the selected provider proxy and clears the input after submission', async () => {
    mocks.proxySupported = true;
    renderPage();
    const fields = screen.getAllByLabelText('oauth_proxy.url') as HTMLInputElement[];
    const toggles = screen.getAllByLabelText('oauth_proxy.save');
    const index = fields.findIndex((field) => field.closest('#oauth-provider-xai'));
    expect(index).toBeGreaterThanOrEqual(0);
    expect(fields[index].type).toBe('password');
    fireEvent.change(fields[index], {
      target: { value: 'http://fixture:secret@proxy.invalid:8080' },
    });
    fireEvent.click(toggles[index]);
    await startXaiLogin();
    expect(mocks.startAuth).toHaveBeenCalledWith(
      'xai',
      'device',
      { proxy_url: 'http://fixture:secret@proxy.invalid:8080', save_proxy: true },
      mocks.connection
    );
    expect(fields.every((field) => field.value === '')).toBe(true);
    expect(document.body.textContent).not.toContain('secret');
  });

  test.each(['codex', 'anthropic', 'antigravity'])(
    'cancels a proxied %s exchange and ignores late polling results',
    async (provider) => {
      mocks.proxySupported = true;
      const state = provider + '-pending';
      mocks.startAuth.mockResolvedValue({ state, url: 'https://login.invalid/oauth' });
      let finishPoll!: (value: { status: string }) => void;
      mocks.getAuthStatus.mockReturnValue(
        new Promise((resolve) => {
          finishPoll = resolve;
        })
      );
      const view = renderPage();
      const proxy = screen
        .getAllByLabelText('oauth_proxy.url')
        .find((field) => field.closest('#oauth-provider-' + provider));
      expect(proxy).toBeDefined();
      fireEvent.change(proxy!, { target: { value: 'http://proxy.invalid:8080' } });
      await act(async () => {
        fireEvent.click(screen.getByText('auth_login.' + provider + '_oauth_button'));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(mocks.getAuthStatus).toHaveBeenCalledWith(state, mocks.connection);
      await act(async () => {
        fireEvent.click(screen.getByText('common.cancel'));
      });
      expect(mocks.cancelAuth).toHaveBeenCalledWith(state, mocks.connection);
      await act(async () => {
        finishPoll({ status: 'ok' });
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1);
      expect(mocks.showNotification).toHaveBeenLastCalledWith('oauth_proxy.cancelled', 'success');
      expect(screen.queryByText('https://login.invalid/oauth')).toBeNull();
      view.unmount();
      expect(mocks.cancelAuth).toHaveBeenCalledTimes(1);
    }
  );

  test('drops a draft proxy when switching connections', () => {
    mocks.proxySupported = true;
    const view = renderPage();
    fireEvent.change(screen.getAllByLabelText('oauth_proxy.url')[0], {
      target: { value: 'direct' },
    });
    mocks.generation++;
    view.rerender(
      <MemoryRouter>
        <OAuthPage />
      </MemoryRouter>
    );
    expect((screen.getAllByLabelText('oauth_proxy.url')[0] as HTMLInputElement).value).toBe('');
  });

  test('stops polling and displays the backend error', async () => {
    mocks.getAuthStatus.mockResolvedValue({ status: 'error', error: 'access denied' });
    renderPage();
    await startXaiLogin();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText(/access denied/)).not.toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1);
  });

  test('cancels the backend session from the UI', async () => {
    mocks.getAuthStatus.mockResolvedValue({ status: 'wait' });
    renderPage();
    await startXaiLogin();

    await act(async () => {
      fireEvent.click(screen.getByText('auth_login.xai_oauth_cancel'));
      await Promise.resolve();
    });
    expect(mocks.cancelAuth).toHaveBeenCalledWith('xai-state', mocks.connection);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(mocks.getAuthStatus).not.toHaveBeenCalled();
  });

  test('expires the device flow, cancels the session, and stops polling', async () => {
    mocks.startAuth.mockResolvedValue({
      status: 'ok',
      url: 'https://accounts.x.ai/device',
      state: 'short-lived-state',
      flow: 'device',
      user_code: 'SHORT-CODE',
      expires_in: 2,
    });
    mocks.getAuthStatus.mockResolvedValue({ status: 'wait' });
    renderPage();
    await startXaiLogin();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(mocks.showNotification).toHaveBeenCalledWith('auth_login.xai_oauth_timeout', 'error');
    expect(mocks.cancelAuth).toHaveBeenCalledWith('short-lived-state', mocks.connection);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(mocks.getAuthStatus).not.toHaveBeenCalled();
  });

  test('cancels the session and clears timers when the page unmounts', async () => {
    mocks.getAuthStatus.mockResolvedValue({ status: 'wait' });
    const view = renderPage();
    await startXaiLogin();

    view.unmount();
    expect(mocks.cancelAuth).toHaveBeenCalledWith('xai-state', mocks.connection);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(mocks.getAuthStatus).not.toHaveBeenCalled();
  });

  test('hides unavailable channels without opening login sessions', async () => {
    mocks.getModelDefinitions.mockRejectedValue({ status: 404 });
    await act(async () => {
      renderPage();
    });
    expect(mocks.getModelDefinitions).toHaveBeenCalledTimes(3);
    expect(mocks.startAuth).not.toHaveBeenCalled();
    for (const provider of ['copilot', 'meta', 'devin']) {
      expect(screen.queryByText('auth_login.' + provider + '_oauth_title')).toBeNull();
    }
  });

  test.each(['copilot', 'meta'])(
    'starts and cancels a %s device login independently',
    async (provider) => {
      mocks.getModelDefinitions.mockImplementation(async (name) =>
        name === provider ? [{ id: 'example' }] : []
      );
      mocks.startAuth.mockResolvedValue({
        status: 'ok',
        state: 'state-' + provider,
        flow: 'device',
        user_code: 'USER-123',
        url: 'https://example.invalid/device',
        expires_in: 120,
      });
      await act(async () => {
        renderPage();
      });
      await act(async () => {
        fireEvent.click(screen.getByText('auth_login.' + provider + '_oauth_button'));
      });
      expect(screen.queryByText('auth_login.devin_oauth_title')).toBeNull();
      expect(screen.getByText('USER-123')).toBeTruthy();
      expect(screen.getByText('auth_login.xai_expires_in 02:00')).toBeTruthy();
      expect(screen.queryByText('auth_login.oauth_callback_button')).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByText('auth_login.xai_copy_user_code'));
      });
      expect(mocks.copyToClipboard).toHaveBeenCalledWith('USER-123');
      await act(async () => {
        fireEvent.click(screen.getByText('common.cancel'));
      });
      expect(mocks.cancelAuth).toHaveBeenCalledWith('state-' + provider, mocks.connection);
      expect(screen.queryByText('USER-123')).toBeNull();
    }
  );

  test('discards a device response received after switching backends', async () => {
    mocks.getModelDefinitions.mockResolvedValue([{ id: 'example' }]);
    let finish!: (res: object) => void;
    mocks.startAuth.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const view = renderPage();
    await act(async () => {});
    fireEvent.click(screen.getByText('auth_login.copilot_oauth_button'));
    mocks.generation += 1;
    await act(async () => {
      view.rerender(
        <MemoryRouter>
          <OAuthPage />
        </MemoryRouter>
      );
    });
    await act(async () => {
      finish({
        state: 'old-state',
        url: 'https://mock.invalid',
        user_code: 'OLD-CODE',
        expires_in: 90,
      });
    });
    expect(mocks.cancelAuth).toHaveBeenCalledWith('old-state', expect.any(Object));
    expect(screen.queryByText('OLD-CODE')).toBeNull();
    expect(mocks.open).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(mocks.getAuthStatus).not.toHaveBeenCalled();
  });

  test('accepts a Devin callback without device controls', async () => {
    mocks.getModelDefinitions.mockImplementation(async (name) =>
      name === 'devin' ? [{ id: 'devin/test' }] : []
    );
    mocks.startAuth.mockResolvedValue({
      status: 'ok',
      state: 'devin-state',
      url: 'https://example.invalid/authorize',
    });
    mocks.submitCallback.mockResolvedValue({ status: 'ok' });
    await act(async () => {
      renderPage();
    });
    await act(async () => {
      fireEvent.click(screen.getByText('auth_login.devin_oauth_button'));
    });
    expect(screen.queryByText('auth_login.xai_user_code_label')).toBeNull();
    const redirect = 'http://127.0.0.1:8317/callback?code=fake&state=devin-state';
    fireEvent.change(screen.getByPlaceholderText('http://127.0.0.1:8317/callback?code=…&state=…'), {
      target: { value: redirect },
    });
    await act(async () => {
      fireEvent.click(screen.getByText('auth_login.oauth_callback_button'));
    });
    expect(mocks.submitCallback).toHaveBeenCalledWith('devin', redirect, mocks.connection);
  });
});

test('Google Ultra waits for client configuration and cancels pending logins', async () => {
  mocks.raw = {};
  const old = renderPage();
  expect(screen.queryByText('auth_login.google_ultra_oauth_button')).toBeNull();
  old.unmount();
  mocks.raw = { 'google-ultra-supported': true };
  const disabled = renderPage();
  expect(
    (
      screen
        .getByText('auth_login.google_ultra_oauth_button')
        .closest('button') as HTMLButtonElement
    ).disabled
  ).toBe(true);
  fireEvent.change(screen.getByLabelText('google_ultra.id'), { target: { value: 'fixture' } });
  fireEvent.change(screen.getByLabelText('google_ultra.secret'), {
    target: { value: 'example-secret' },
  });
  fireEvent.change(screen.getByLabelText('google_ultra.version'), { target: { value: 'test/1' } });
  await act(async () => {
    fireEvent.click(screen.getByText('common.save'));
  });
  expect(mocks.saveGoogleUltra).toHaveBeenCalledWith({
    'client-id': 'fixture',
    'client-secret': 'example-secret',
    'client-version': 'test/1',
  });
  disabled.unmount();
  mocks.raw = { 'google-ultra-supported': true, 'google-ultra-configured': true };
  mocks.startAuth.mockResolvedValue({
    url: 'https://example.invalid/oauth',
    state: 'state-ultra',
    expires_in: 600,
  });
  mocks.cancelAuth.mockResolvedValue({ status: 'ok' });
  const view = renderPage();
  await act(async () => {
    fireEvent.click(screen.getByText('auth_login.google_ultra_oauth_button'));
  });
  expect(mocks.startAuth).toHaveBeenCalledWith(
    'google-ultra',
    undefined,
    undefined,
    mocks.connection
  );
  expect(screen.getByLabelText('auth_login.oauth_callback_label')).toBeTruthy();
  view.unmount();
  expect(mocks.cancelAuth).toHaveBeenCalledWith('state-ultra', mocks.connection);
  mocks.raw = {};
});
