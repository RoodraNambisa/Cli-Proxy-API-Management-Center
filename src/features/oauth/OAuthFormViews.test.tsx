import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OAuthPage } from '@/pages/OAuthPage';

const fixture = vi.hoisted(() => ({
  raw: {} as Record<string, unknown>,
  supports: () => true,
  notify: vi.fn(),
  open: vi.fn(),
  session: new AbortController(),
  startAuth: vi.fn(),
  getAuthStatus: vi.fn(),
  submitCallback: vi.fn(),
  cancelAuth: vi.fn(),
  importCredential: vi.fn(),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    get sessionSignal() {
      return fixture.session.signal;
    },
    captureConnection: () => ({ apiBase: 'fixture' }),
  },
}));
vi.mock('@/services/api/oauth', () => ({
  oauthApi: {
    startAuth: fixture.startAuth,
    getAuthStatus: fixture.getAuthStatus,
    cancelAuth: fixture.cancelAuth,
    submitCallback: fixture.submitCallback,
  },
}));
vi.mock('@/services/api/vertex', () => ({
  vertexApi: { importCredential: fixture.importCredential },
}));
vi.mock('@/services/api/authFiles', () => ({
  authFilesApi: { list: vi.fn(async () => ({ files: [] })) },
}));
vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn(async () => true) }));
vi.mock('@/hooks/useChannelProviders', () => ({
  useChannelProviders: () => ({ supports: fixture.supports }),
}));
vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: object) => unknown) => select({ connectionGeneration: 1 }),
  useConfigStore: (select: (state: object) => unknown) => select({ config: { raw: fixture.raw } }),
  useThemeStore: (select: (state: object) => unknown) => select({ resolvedTheme: 'light' }),
  useNotificationStore: () => ({ showNotification: fixture.notify }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function mount(url = '/oauth') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <OAuthPage />
    </MemoryRouter>
  );
}
function row(name: string) {
  return within(screen.getByRole('region', { name }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fixture.session = new AbortController();
  fixture.raw = { 'oauth-login-proxy-supported': true };
  vi.stubGlobal('open', fixture.open);
  fixture.startAuth.mockResolvedValue({
    state: 'test-only',
    url: 'https://example.invalid/fixture',
  });
  fixture.getAuthStatus.mockResolvedValue({ status: 'wait' });
  fixture.cancelAuth.mockResolvedValue({ cancelled: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('cleans up delayed provider focus when navigation unmounts the page before it fires', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
  const first = mount('/oauth?provider=grok');
  first.unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(scroll).not.toHaveBeenCalled();
  mount('/oauth?provider=grok');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(80);
  });
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'auth_login.xai_oauth_title' })
  );
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(fixture.startAuth).not.toHaveBeenCalled();
  expect(fixture.open).not.toHaveBeenCalled();
});

it('preserves a folded provider draft and callback input across status ticks in another row', async () => {
  const view = mount();
  const provider = row('auth_login.codex_oauth_title');
  const other = row('auth_login.anthropic_oauth_title');
  const toggle = other.getByRole('button', { name: 'auth_login.anthropic_oauth_title' });
  fireEvent.click(toggle);
  const field = other.getByLabelText('oauth_proxy.url');
  fireEvent.change(field, { target: { value: 'direct' } });
  fireEvent.click(toggle);
  await act(async () => {
    fireEvent.click(provider.getByRole('button', { name: 'auth_login.codex_oauth_button' }));
  });
  const callback = provider.getByLabelText('auth_login.oauth_callback_label');
  callback.focus();
  fireEvent.change(callback, { target: { value: 'unfinished local input' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(fixture.getAuthStatus).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(callback);
  expect(callback).toHaveProperty('value', 'unfinished local input');
  fireEvent.click(toggle);
  expect(other.getByLabelText('oauth_proxy.url')).toBe(field);
  expect(field).toHaveProperty('value', 'direct');
  expect(fixture.startAuth).toHaveBeenCalledOnce();
  expect(fixture.submitCallback).not.toHaveBeenCalled();
  view.unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9000);
  });
  expect(fixture.getAuthStatus).toHaveBeenCalledOnce();
});

it('loads Google Ultra settings in its own row and retains edits across other form changes', () => {
  fixture.raw['google-ultra-supported'] = true;
  fixture.raw['google-ultra'] = { 'client-version': 'fixture-version' };
  mount();
  const google = row('auth_login.google_ultra_oauth_title');
  const toggle = google.getByRole('button', { name: 'auth_login.google_ultra_oauth_title' });
  fireEvent.click(google.getByRole('button', { name: 'oauth_workspace.configure_client' }));
  const version = google.getByLabelText('google_ultra.version');
  expect(screen.getAllByLabelText('google_ultra.version')).toHaveLength(1);
  expect(version).toHaveProperty('value', 'fixture-version');
  fireEvent.change(version, { target: { value: 'local-draft' } });
  fireEvent.click(toggle);
  const other = row('auth_login.codex_oauth_title');
  fireEvent.click(other.getByRole('button', { name: 'auth_login.codex_oauth_title' }));
  fireEvent.change(other.getByLabelText('oauth_proxy.url'), { target: { value: 'direct' } });
  fireEvent.click(toggle);
  expect(google.getByLabelText('google_ultra.version')).toBe(version);
  expect(version).toHaveProperty('value', 'local-draft');
  expect(fixture.startAuth).not.toHaveBeenCalled();
});

it('keeps the Vertex picker mounted and the location draft intact after an invalid choice', () => {
  mount();
  const vertex = row('vertex_import.title');
  const toggle = vertex.getByRole('button', { name: 'vertex_import.title' });
  const picker = vertex.getByLabelText('vertex_import.file_label');
  fireEvent.click(toggle);
  const location = vertex.getByLabelText('vertex_import.location_label');
  fireEvent.change(location, { target: { value: 'local-region' } });
  fireEvent.click(toggle);
  fireEvent.change(picker, { target: { files: [new File(['{}'], 'fixture.json')] } });
  fireEvent.change(picker, { target: { files: [new File(['text'], 'ignored.txt')] } });
  expect(fixture.notify).toHaveBeenCalledExactlyOnceWith('vertex_import.file_required', 'warning');
  expect(vertex.getByRole('status').textContent).toBe('fixture.json');
  expect(vertex.getByLabelText('vertex_import.file_label')).toBe(picker);
  expect(picker).toHaveProperty('value', '');
  fireEvent.click(toggle);
  expect(vertex.getByLabelText('vertex_import.location_label')).toBe(location);
  expect(location).toHaveProperty('value', 'local-region');
  expect(fixture.importCredential).not.toHaveBeenCalled();
});

function deferredResult<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}
async function startCodex() {
  const view = mount();
  const provider = row('auth_login.codex_oauth_title');
  await act(async () => {
    fireEvent.click(provider.getByRole('button', { name: 'auth_login.codex_oauth_button' }));
  });
  return { provider, view };
}

it('never overlaps status reads for one attempt', async () => {
  const pending = deferredResult<{ status: string }>();
  fixture.getAuthStatus.mockReturnValueOnce(pending.promise);
  const { view } = await startCodex();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9500);
  });
  expect(fixture.getAuthStatus).toHaveBeenCalledOnce();
  await act(async () => {
    pending.resolve({ status: 'wait' });
    await pending.promise;
    await vi.advanceTimersByTimeAsync(3100);
  });
  expect(fixture.getAuthStatus).toHaveBeenCalledTimes(2);
  view.unmount();
});

it('keeps completion authoritative when a callback arrives afterwards', async () => {
  const pending = deferredResult<void>();
  fixture.submitCallback.mockReturnValueOnce(pending.promise);
  fixture.getAuthStatus.mockResolvedValueOnce({ status: 'ok' });
  const { provider, view } = await startCodex();
  const input = provider.getByLabelText('auth_login.oauth_callback_label');
  fireEvent.change(input, { target: { value: 'https://example.invalid/callback' } });
  fireEvent.click(provider.getByRole('button', { name: 'auth_login.oauth_callback_button' }));
  expect(fixture.submitCallback).toHaveBeenCalledOnce();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  fixture.notify.mockClear();
  await act(async () => {
    pending.resolve();
    await pending.promise;
  });
  expect(fixture.notify).not.toHaveBeenCalled();
  view.unmount();
});

it('does not notify after leaving during an import', async () => {
  const pending = deferredResult<object>();
  fixture.importCredential.mockReturnValueOnce(pending.promise);
  const view = mount();
  const vertex = row('vertex_import.title');
  fireEvent.change(vertex.getByLabelText('vertex_import.file_label'), {
    target: { files: [new File(['{}'], 'fixture.json')] },
  });
  fireEvent.click(vertex.getByRole('button', { name: 'vertex_import.import_button' }));
  expect(fixture.importCredential).toHaveBeenCalledOnce();
  const signal = fixture.importCredential.mock.calls[0][2] as AbortSignal;
  expect(signal.aborted).toBe(false);
  view.unmount();
  expect(signal.aborted).toBe(true);
  fixture.notify.mockClear();
  await act(async () => {
    pending.resolve({ status: 'ok' });
    await pending.promise;
  });
  expect(fixture.notify).not.toHaveBeenCalled();
});

it('ends old polls and ignores late success when the management session closes', async () => {
  const pending = deferredResult<{ status: string }>();
  fixture.getAuthStatus.mockReturnValueOnce(pending.promise);
  const { view } = await startCodex();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  fixture.notify.mockClear();
  await act(async () => {
    fixture.session.abort();
    pending.resolve({ status: 'ok' });
    await pending.promise;
    await vi.advanceTimersByTimeAsync(6100);
  });
  expect(fixture.getAuthStatus).toHaveBeenCalledOnce();
  expect(fixture.notify).not.toHaveBeenCalled();
  view.unmount();
});
it('never posts a cancellation notice after the keyed page left', async () => {
  const pending = deferredResult<{ cancelled: boolean }>();
  fixture.cancelAuth.mockReturnValueOnce(pending.promise);
  const view = mount();
  const provider = row('auth_login.codex_oauth_title');
  fireEvent.click(provider.getByRole('button', { name: 'auth_login.codex_oauth_title' }));
  fireEvent.change(provider.getByLabelText('oauth_proxy.url'), { target: { value: 'direct' } });
  await act(async () => {
    fireEvent.click(provider.getByRole('button', { name: 'auth_login.codex_oauth_button' }));
  });
  fireEvent.click(provider.getByRole('button', { name: 'common.cancel' }));
  expect(fixture.cancelAuth).toHaveBeenCalledOnce();
  view.unmount();
  fixture.notify.mockClear();
  await act(async () => {
    pending.resolve({ cancelled: true });
    await pending.promise;
  });
  expect(fixture.notify).not.toHaveBeenCalled();
});
