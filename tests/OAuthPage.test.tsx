import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { OAuthPage } from '@/pages/OAuthPage';

const mocks = vi.hoisted(() => ({
  proxySupported: false,
  generation: 1,
  connection: { apiBase: 'fixture' },
  raw: {} as Record<string, unknown>,
  saveGoogleUltra: vi.fn(),
  importCredential: vi.fn(),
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
    importCredential: mocks.importCredential,
  },
}));

vi.mock('@/utils/clipboard', () => ({
  copyToClipboard: mocks.copyToClipboard,
}));

vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => mocks.connection,
    sessionSignal: new AbortController().signal,
  },
}));
vi.mock('@/stores', () => ({
  useAuthStore: (selector: (state: { connectionGeneration: number }) => unknown) =>
    selector({ connectionGeneration: mocks.generation }),
  useConfigStore: (select: (state: unknown) => unknown) =>
    select({
      config: { raw: { ...mocks.raw, 'oauth-login-proxy-supported': mocks.proxySupported } },
      fetchConfig: vi.fn(),
      clearCache: vi.fn(),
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

const loginButton = (provider: string) =>
  screen.getByRole('button', { name: 'auth_login.' + provider + '_oauth_button' });

const optionsButton = (provider: string) =>
  screen.getByRole('button', { name: 'auth_login.' + provider + '_oauth_title' });

const startXaiLogin = async () => {
  await act(async () => {
    fireEvent.click(loginButton('xai'));
    await Promise.resolve();
  });
};

describe('OAuth provider sessions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.proxySupported = false;
    mocks.generation = 1;
    mocks.getModelDefinitions.mockReset().mockResolvedValue([]);
    mocks.raw = {};
    mocks.importCredential.mockReset();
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

  test('keeps provider options independent and active sign-in controls visible when folded', async () => {
    mocks.proxySupported = true;
    renderPage();
    const xai = within(screen.getByRole('region', { name: 'auth_login.xai_oauth_title' }));
    const disclosure = optionsButton('xai');
    const options = document.getElementById(disclosure.getAttribute('aria-controls')!)!;
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(options.hidden).toBe(true);
    expect(options.contains(loginButton('xai'))).toBe(false);
    expect(xai.getByRole('status').textContent).toBe('oauth_workspace.device');
    fireEvent.click(disclosure);
    expect(options.hidden).toBe(false);
    expect(optionsButton('codex').getAttribute('aria-expanded')).toBe('false');
    expect(xai.getByRole('button', { name: 'config_management.grok.login_flow' })).toBeTruthy();
    fireEvent.change(xai.getByLabelText('oauth_proxy.url'), { target: { value: 'direct' } });
    fireEvent.click(disclosure);
    expect(options.hidden).toBe(true);
    expect(xai.getByText('oauth_proxy.title')).toBeTruthy();
    expect(mocks.startAuth).not.toHaveBeenCalled();
    await startXaiLogin();
    expect(mocks.startAuth).toHaveBeenCalledWith(
      'xai',
      'device',
      { proxy_url: 'direct', save_proxy: false },
      mocks.connection
    );
    expect(xai.getByRole('status').textContent).toBe('auth_login.xai_oauth_status_waiting');
    expect(xai.getByRole('button', { name: 'auth_login.xai_oauth_cancel' })).toBeTruthy();
    expect(xai.getByText('ABCD-EFGH').closest('[hidden]')).toBeNull();
  });

  test('focuses a Grok deep link without starting a session and keeps PKCE accessible after folding', async () => {
    mocks.startAuth.mockResolvedValue({
      state: 'fixture-state',
      url: 'https://example.invalid/login',
      flow: 'pkce',
      expires_in: 120,
    });
    render(
      <MemoryRouter initialEntries={['/oauth?provider=grok']}>
        <OAuthPage />
      </MemoryRouter>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    const row = screen.getByRole('region', { name: 'auth_login.xai_oauth_title' });
    expect(document.activeElement).toBe(row);
    expect(mocks.startAuth).not.toHaveBeenCalled();
    fireEvent.click(optionsButton('xai'));
    fireEvent.click(within(row).getByRole('button', { name: 'config_management.grok.login_flow' }));
    fireEvent.click(screen.getByRole('option', { name: 'config_management.grok.pkce' }));
    fireEvent.click(optionsButton('xai'));
    expect(within(row).getByRole('status').textContent).toBe('config_management.grok.pkce');
    expect(mocks.startAuth).not.toHaveBeenCalled();
    await startXaiLogin();
    expect(mocks.startAuth).toHaveBeenCalledWith('xai', 'pkce', undefined, mocks.connection);
    expect(
      within(row).getByRole('textbox', { name: 'auth_login.oauth_callback_label' })
    ).toBeTruthy();
    expect(
      within(row).getByRole('button', { name: 'auth_login.oauth_callback_button' })
    ).toBeTruthy();
    expect(within(row).queryByText('auth_login.xai_user_code_label')).toBeNull();
    expect(within(row).getByText(/config_management.grok.pkce_hint/).textContent).toContain(
      '02:00'
    );
  });

  test('keeps Vertex file selection and import available with the region option folded', async () => {
    mocks.importCredential.mockResolvedValue({
      project_id: 'demo-project',
      email: 'example@demo.invalid',
      location: 'us-east1',
      auth_file: 'saved.json',
    });
    renderPage();
    const row = within(screen.getByRole('region', { name: 'vertex_import.title' }));
    const disclosure = row.getByRole('button', { name: 'vertex_import.title' });
    expect(row.queryByRole('textbox')).toBeNull();
    expect(row.getByRole('button', { name: 'vertex_import.choose_file' })).toBeTruthy();
    const json = new File(['{}'], 'example.json', { type: 'application/json' });
    fireEvent.change(row.getByLabelText('vertex_import.file_label'), { target: { files: [json] } });
    expect(row.getByText(json.name).closest('[hidden]')).toBeNull();
    fireEvent.click(disclosure);
    fireEvent.change(row.getByRole('textbox', { name: 'vertex_import.location_label' }), {
      target: { value: 'us-east1' },
    });
    fireEvent.click(disclosure);
    expect(mocks.importCredential).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(row.getByRole('button', { name: 'vertex_import.import_button' }))
    );
    expect(mocks.importCredential).toHaveBeenCalledWith(json, 'us-east1', expect.any(AbortSignal));
    expect(row.queryByText(json.name)).toBeNull();
    for (const value of ['demo-project', 'example@demo.invalid', 'us-east1', 'saved.json']) {
      expect(row.getByText(value).closest('[hidden]')).toBeNull();
    }
    expect(mocks.startAuth).not.toHaveBeenCalled();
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
    expect(mocks.listAuthFiles).not.toHaveBeenCalled();
    expect(screen.getByText('auth_login.xai_oauth_status_success')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'oauth_workspace.another_account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'oauth_workspace.view_files' })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.queryByText('auth_login.xai_oauth_status_success')).toBeNull();
    expect(loginButton('xai')).toBeTruthy();
    expect(mocks.startAuth).toHaveBeenCalledOnce();
  });

  test('keeps the login proxy hidden for legacy servers', () => {
    renderPage();
    fireEvent.click(optionsButton('codex'));
    expect(screen.queryByText('oauth_proxy.title')).toBeNull();
    expect(screen.queryByLabelText('oauth_proxy.url')).toBeNull();
    expect(screen.queryByLabelText('oauth_proxy.save')).toBeNull();
  });

  test('sends only the selected provider proxy and clears the input after submission', async () => {
    mocks.proxySupported = true;
    renderPage();
    fireEvent.click(optionsButton('xai'));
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
      fireEvent.click(optionsButton(provider));
      const proxy = screen
        .getAllByLabelText('oauth_proxy.url')
        .find((field) => field.closest('#oauth-provider-' + provider));
      expect(proxy).toBeDefined();
      fireEvent.change(proxy!, { target: { value: 'http://proxy.invalid:8080' } });
      await act(async () => {
        fireEvent.click(loginButton(provider));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(mocks.getAuthStatus).toHaveBeenCalledWith(
        state,
        mocks.connection,
        expect.any(AbortSignal),
        false
      );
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
    fireEvent.click(optionsButton('codex'));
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
    expect(screen.getByRole('alert').textContent).toContain('access denied');
    expect(optionsButton('xai').getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1);
  });

  test.each(['codex', 'anthropic', 'antigravity', 'kimi'])(
    'owns a direct %s login and cancels on leaving the page',
    async (provider) => {
      mocks.startAuth.mockResolvedValue({ state: 'direct', url: 'https://login.invalid/direct' });
      const view = renderPage();
      await act(async () => {
        fireEvent.click(loginButton(provider));
      });
      expect(screen.queryByRole('button', { name: 'common.cancel' })).not.toBeNull();
      view.unmount();
      expect(mocks.cancelAuth).toHaveBeenCalledWith('direct', mocks.connection);
    }
  );

  test('keeps checking the actual result when cancellation loses to a save', async () => {
    mocks.cancelAuth.mockResolvedValue({ cancelled: false });
    mocks.getAuthStatus
      .mockResolvedValueOnce({ status: 'wait' })
      .mockResolvedValueOnce({ status: 'ok' });
    renderPage();
    await startXaiLogin();
    await act(async () => {
      fireEvent.click(screen.getByText('auth_login.xai_oauth_cancel'));
    });
    expect(mocks.showNotification).not.toHaveBeenCalledWith('oauth_proxy.cancelled', 'success');
    expect(screen.queryByText('auth_login.xai_oauth_status_success')).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6500);
    });
    expect(screen.queryByText('auth_login.xai_oauth_status_success')).not.toBeNull();
    expect(mocks.cancelAuth).toHaveBeenCalledTimes(1);
  });

  test('distinguishes an unavailable result from a successful or rejected login', async () => {
    mocks.raw = { 'oauth-result-tracking-supported': true };
    mocks.getAuthStatus.mockResolvedValue({ status: 'error', code: 'oauth_result_unavailable' });
    renderPage();
    await startXaiLogin();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6500);
    });
    expect(mocks.getAuthStatus.mock.calls[0][3]).toBe(true);
    expect(screen.getByText('oauth_workspace.result_unknown')).toBeTruthy();
    expect(screen.getByText('oauth_workspace.view_files')).toBeTruthy();
    expect(screen.queryByText('auth_login.xai_oauth_status_success')).toBeNull();
    expect(screen.queryByText('auth_login.xai_oauth_status_error')).toBeNull();
    expect(mocks.showNotification).toHaveBeenCalledWith(
      'oauth_workspace.check_credentials',
      'warning'
    );
    expect(mocks.getAuthStatus).toHaveBeenCalledTimes(1);
    expect(mocks.cancelAuth).not.toHaveBeenCalled();
  });

  test('clears an accepted callback and prevents a second submission', async () => {
    mocks.startAuth.mockResolvedValue({ state: 'pending', url: 'https://login.invalid/' });
    mocks.submitCallback.mockResolvedValue({ status: 'ok' });
    renderPage();
    await act(async () => {
      fireEvent.click(loginButton('codex'));
    });
    const field = screen.getByLabelText('auth_login.oauth_callback_label');
    fireEvent.change(field, {
      target: { value: 'https://login.invalid/callback?state=pending&code=fixture' },
    });
    const button = screen.getByRole('button', { name: 'auth_login.oauth_callback_button' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(field).toHaveProperty('value', '');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(mocks.submitCallback).toHaveBeenCalledTimes(1);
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
        fireEvent.click(loginButton(provider));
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
    fireEvent.click(loginButton('copilot'));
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
      fireEvent.click(loginButton('devin'));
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
  expect(screen.queryByRole('button', { name: 'auth_login.google_ultra_oauth_button' })).toBeNull();
  old.unmount();
  mocks.raw = { 'google-ultra-supported': true };
  const disabled = renderPage();
  expect((loginButton('google_ultra') as HTMLButtonElement).disabled).toBe(true);
  expect(optionsButton('google_ultra').getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'oauth_workspace.configure_client' }));
  expect(optionsButton('google_ultra').getAttribute('aria-expanded')).toBe('true');
  fireEvent.change(screen.getByLabelText('google_ultra.id'), { target: { value: 'fixture' } });
  fireEvent.change(screen.getByLabelText('google_ultra.secret'), {
    target: { value: 'example-secret' },
  });
  fireEvent.change(screen.getByLabelText('google_ultra.version'), { target: { value: 'test/1' } });
  await act(async () => {
    fireEvent.click(screen.getByText('common.save'));
  });
  expect(mocks.saveGoogleUltra).toHaveBeenCalledWith(
    {
      'client-id': 'fixture',
      'client-secret': 'example-secret',
      'client-version': 'test/1',
    },
    { connection: mocks.connection, signal: expect.any(AbortSignal), etag: undefined }
  );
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
    fireEvent.click(loginButton('google_ultra'));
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

test('all four locales cover the compact OAuth row labels', async () => {
  const locales = await Promise.all([
    import('@/i18n/locales/zh-CN.json'),
    import('@/i18n/locales/zh-TW.json'),
    import('@/i18n/locales/en.json'),
    import('@/i18n/locales/ru.json'),
  ]);
  for (const { default: locale } of locales) {
    const fields = locale.oauth_workspace;
    expect(Object.keys(fields).sort()).toEqual([
      'another_account',
      'browser',
      'check_credentials',
      'configure_client',
      'device',
      'import',
      'result_unknown',
      'view_files',
    ]);
    expect(Object.values(fields).every((value) => value.trim().length > 0)).toBe(true);
  }
});
