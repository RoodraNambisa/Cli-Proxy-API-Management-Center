import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiKeysApi, authFilesApi, configApi, providersApi } from '@/services/api';
import { useAuthStore, useConfigStore, useModelsStore } from '@/stores';
import { apiClient } from '@/services/api/client';
import { modelsApi } from '@/services/api/models';
import { DashboardPage } from './DashboardPage';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { normalizeStartupStatus } from '@/services/api/historyStorage';
import { useStartupStatusStore } from '@/stores/useStartupStatusStore';

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useModelsStore.getState().clearCache();
  // A connection change replaces the Zustand state while a spy is installed.
  // Restoring that old object cannot remove the copied spy on the next snapshot.
  useModelsStore.setState({ fetchModels: useModelsStore.getInitialState().fetchModels });
  useConfigStore.setState({ fetchConfig: useConfigStore.getInitialState().fetchConfig });
  useStartupStatusStore.getState().reset();
  useAuthStore.setState({
    connectionStatus: 'connected',
    apiBase: 'http://fixture.test',
    serverVersion: 'v1',
  });
  useConfigStore.setState({
    config: { loggingToFile: true, proxyUrl: 'http://user:private@fixture.test:3000/?hidden' },
    error: null,
  });
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({});
  vi.spyOn(apiKeysApi, 'list').mockResolvedValue(['sample']);
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({
    files: [
      { name: 'active.json', statusMessage: 'ready' },
      { name: 'disabled.json', disabled: true, unavailable: true },
      { name: 'failed.json', status: 'error' },
    ],
  });
  vi.spyOn(providersApi, 'getGeminiKeys').mockResolvedValue([]);
  vi.spyOn(providersApi, 'getCodexConfigs').mockResolvedValue([{ apiKey: 'example' }]);
  vi.spyOn(providersApi, 'getClaudeConfigs').mockResolvedValue([]);
  vi.spyOn(providersApi, 'getOpenAIProviders').mockResolvedValue([]);
  vi.spyOn(useModelsStore.getState(), 'fetchModels').mockResolvedValue([{ name: 'sample-model' }]);
});

function mount() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>
  );
}

test('counts only active issues, reuses the key list and links to the matching settings', async () => {
  const { container } = mount();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(i18n.t('dashboard.title'));
  const warning = await screen.findByRole('link', {
    name: i18n.t('console_overview.auth_issues', { count: 1 }),
  });
  expect(warning.getAttribute('href')).toBe('/auth-files?source=file');
  const files = screen.getByText(i18n.t('nav.auth_files')).closest('a');
  expect(files?.querySelector('strong')?.textContent).toBe('3');
  expect(files?.getAttribute('href')).toBe('/auth-files?source=file');
  expect(authFilesApi.list).toHaveBeenCalledOnce();
  expect(screen.getByRole('link', { name: /API Keys/i }).getAttribute('href')).toBe(
    '/config?section=config-api-keys'
  );
  expect(screen.getByRole('link', { name: /Logs Viewer/i }).getAttribute('href')).toBe('/logs');
  expect(container.textContent).toContain('http://fixture.test:3000');
  expect(container.textContent).not.toMatch(/private|hidden/);
  expect(apiKeysApi.list).toHaveBeenCalledTimes(1);
  expect(useModelsStore.getState().fetchModels).toHaveBeenCalledWith(
    'http://fixture.test',
    'sample',
    false,
    expect.any(AbortSignal)
  );

  await act(() => triggerHeaderRefresh());
  expect(apiKeysApi.list).toHaveBeenCalledTimes(2);
  expect(useConfigStore.getState().fetchConfig).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.refresh') }));
  await waitFor(() => expect(apiKeysApi.list).toHaveBeenCalledTimes(3));
  expect(useConfigStore.getState().fetchConfig).toHaveBeenCalledWith(undefined, true);
  expect(useModelsStore.getState().fetchModels).toHaveBeenLastCalledWith(
    'http://fixture.test',
    'sample',
    true,
    expect.any(AbortSignal)
  );
});

test('links the AI Studio gateway status to the ws-auth field', async () => {
  useConfigStore.setState({ config: { wsAuth: true } });
  mount();
  fireEvent.click(await screen.findByText(i18n.t('console_overview.more_settings')));
  const link = screen.getByRole('link', { name: /AI Studio WebSocket gateway authentication/i });
  expect(link.getAttribute('href')).toBe('/config?section=config-ws-auth');
  expect(link.querySelector('strong')?.textContent).toBe(i18n.t('common.enabled'));
  act(() => useConfigStore.setState({ config: { wsAuth: false } }));
  expect(link.querySelector('strong')?.textContent).toBe(i18n.t('common.disabled'));
});

test('hides the log shortcut for a restricted role even when logs are enabled', async () => {
  useConfigStore.setState({ config: { runtimeRole: 'sentinel-solver', loggingToFile: true } });
  mount();
  await screen.findByRole('link', { name: i18n.t('console_overview.auth_issues', { count: 1 }) });
  expect(screen.queryByRole('link', { name: /Logs Viewer/i })).toBeNull();
});

test('keeps log navigation available without log sources during partial failures', async () => {
  vi.mocked(providersApi.getGeminiKeys).mockRejectedValue(new Error('unavailable'));
  vi.mocked(useModelsStore.getState().fetchModels).mockRejectedValue(new Error('unavailable'));
  useConfigStore.setState({ config: { loggingToFile: false } });
  mount();
  await screen.findByText(/Could not load .*Provider entries/);
  expect(screen.getByRole('link', { name: /provider entries/i }).textContent).toContain('—');
  expect(screen.getByRole('link', { name: /available models/i }).textContent).toContain('—');
  expect(screen.queryByText(i18n.t('console_overview.no_models'))).toBeNull();
  expect(screen.getByRole('link', { name: /Logs Viewer/i }).getAttribute('href')).toBe('/logs');
});

test('discards old responses on a server change and scopes a legacy empty list to the first key', async () => {
  let resolve!: (keys: string[]) => void;
  vi.mocked(apiKeysApi.list).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  vi.mocked(useModelsStore.getState().fetchModels).mockResolvedValue([]);
  mount();
  await waitFor(() => expect(apiKeysApi.list).toHaveBeenCalledOnce());
  act(() => useAuthStore.setState({ apiBase: 'http://next-fixture.test' }));
  await waitFor(() =>
    expect(
      screen.getByRole('link', { name: /available models/i }).querySelector('strong')?.textContent
    ).toBe('0')
  );
  expect(screen.queryByText(i18n.t('console_overview.models_first_key_empty'))).toBeNull();
  await act(async () => resolve(['old', 'old2']));
  const metric = screen.getByRole('link', { name: /available models/i });
  expect(metric.getAttribute('href')).toBe('/system?section=models');
  expect(metric.textContent).toContain(i18n.t('console_overview.models_first_key'));
  expect(metric.querySelector('strong')?.textContent).toBe('0');
  expect(screen.queryByText(i18n.t('console_overview.no_models'))).toBeNull();
  expect(useModelsStore.getState().fetchModels).toHaveBeenCalledOnce();
  expect(screen.getByRole('link', { name: /API keys/i }).textContent).toContain('1');
});

test('reuses the current snapshot, including zero counts, and only falls back for omitted fields', async () => {
  useConfigStore.setState({
    config: {
      apiKeys: ['fixture-key'],
      geminiApiKeys: [],
      codexApiKeys: [{ apiKey: 'example' }],
      raw: { 'claude-api-key': null },
      vertexApiKeys: [{ apiKey: 'v' }],
    },
  });
  mount();
  await waitFor(() =>
    expect(screen.getByRole('link', { name: /provider entries/i }).textContent).toContain('2')
  );
  expect(apiKeysApi.list).not.toHaveBeenCalled();
  expect(providersApi.getGeminiKeys).not.toHaveBeenCalled();
  expect(providersApi.getCodexConfigs).not.toHaveBeenCalled();
  expect(providersApi.getClaudeConfigs).not.toHaveBeenCalled();
  expect(providersApi.getOpenAIProviders).toHaveBeenCalledOnce();
  expect(useModelsStore.getState().fetchModels).toHaveBeenCalledWith(
    'http://fixture.test',
    'fixture-key',
    false,
    expect.any(AbortSignal)
  );
});

test('refresh reads the new config and does not revive a removed key', async () => {
  const snapshot = {
    apiKeys: ['previous'],
    geminiApiKeys: [],
    codexApiKeys: [],
    claudeApiKeys: [],
    openaiCompatibility: [],
  };
  useConfigStore.setState({ config: snapshot });
  vi.mocked(useConfigStore.getState().fetchConfig).mockResolvedValue({ ...snapshot, apiKeys: [] });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: i18n.t('common.refresh') }));
  await waitFor(() =>
    expect(useModelsStore.getState().fetchModels).toHaveBeenLastCalledWith(
      'http://fixture.test',
      undefined,
      true,
      expect.any(AbortSignal)
    )
  );
  expect(apiKeysApi.list).not.toHaveBeenCalled();
  expect(providersApi.getGeminiKeys).not.toHaveBeenCalled();
});

test('a late model response cannot repopulate the shared cache after a server change', async () => {
  const store = useModelsStore.getState();
  vi.mocked(store.fetchModels).mockRestore();
  store.clearCache();
  let finish!: (models: { name: string }[]) => void;
  const reads = vi
    .spyOn(modelsApi, 'fetchModels')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValue([{ name: 'current' }]);
  const view = mount();
  await waitFor(() => expect(reads).toHaveBeenCalledOnce());
  act(() => useAuthStore.setState({ apiBase: 'http://new.test', connectionGeneration: 2 }));
  await waitFor(() => expect(useModelsStore.getState().models[0]?.name).toBe('current'));
  expect(reads.mock.calls[0][3]?.aborted).toBe(true);
  await act(async () => finish([{ name: 'old' }]));
  expect(useModelsStore.getState().cache?.apiBase).toBe('http://new.test');
  expect(useModelsStore.getState().models).toEqual([{ name: 'current' }]);
  view.unmount();
  store.clearCache();
});

test('clearing model cache aborts pending reads and ignores their late failures', async () => {
  const store = useModelsStore.getState();
  vi.mocked(store.fetchModels).mockRestore();
  let reject!: (reason: Error) => void;
  const api = vi.spyOn(modelsApi, 'fetchModels').mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      })
  );
  const request = useModelsStore.getState().fetchModels('http://fixture.test', 'fake', true);
  store.clearCache();
  expect(api.mock.calls[0][3]?.aborted).toBe(true);
  reject(new Error('obsolete'));
  await expect(request).rejects.toThrow();
  expect(useModelsStore.getState()).toMatchObject({
    loading: false,
    error: null,
    cache: null,
    models: [],
  });
});

test('joins the layout config request and uses only the credential list and model endpoint for a full snapshot', async () => {
  const store = useConfigStore.getState();
  vi.mocked(store.fetchConfig).mockRestore();
  const config = {
    apiKeys: ['current'],
    geminiApiKeys: [],
    codexApiKeys: [],
    claudeApiKeys: [],
    openaiCompatibility: [],
  };
  let resolve!: (snapshot: typeof config) => void;
  const read = vi.spyOn(configApi, 'getConfig').mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  const inFlight = useConfigStore.getState().fetchConfig(undefined, true);
  mount();
  await waitFor(() => expect(authFilesApi.list).toHaveBeenCalledOnce());
  expect(useModelsStore.getState().fetchModels).not.toHaveBeenCalled();
  await act(async () => {
    resolve(config);
    await inFlight;
  });
  expect(read).toHaveBeenCalledOnce();
  expect(apiKeysApi.list).not.toHaveBeenCalled();
  for (const fn of [
    providersApi.getClaudeConfigs,
    providersApi.getCodexConfigs,
    providersApi.getGeminiKeys,
    providersApi.getOpenAIProviders,
  ]) {
    expect(fn).not.toHaveBeenCalled();
  }
  expect(useModelsStore.getState().fetchModels).toHaveBeenCalledWith(
    'http://fixture.test',
    'current',
    false,
    expect.any(AbortSignal)
  );
});

test('tries public models without a stale key when the old server cannot list keys', async () => {
  vi.mocked(apiKeysApi.list).mockRejectedValue(new Error('missing endpoint'));
  mount();
  await screen.findByText(/Could not load .*API Keys/i);
  expect(useModelsStore.getState().fetchModels).toHaveBeenCalledWith(
    'http://fixture.test',
    undefined,
    false,
    expect.any(AbortSignal)
  );
  const metric = screen.getByRole('link', { name: /available models/i });
  expect(metric.textContent).toContain('1');
  expect(metric.textContent).toContain(i18n.t('console_overview.models_anonymous'));
  expect(screen.getByRole('link', { name: /API Keys/i }).textContent).toContain('—');
});

const supported = {
  raw: { 'available-models-supported': true },
  apiKeys: ['limited-fixture', 'other-fixture'],
};

test('counts the management directory, reporting global zero only after an explicit empty list', async () => {
  useConfigStore.setState({ config: supported });
  const read = vi
    .spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ object: 'list', data: [{ id: 'first' }, { id: 'second' }] })
    .mockResolvedValueOnce({ object: 'list', data: [] });
  mount();
  const metric = screen.getByRole('link', { name: /available models/i });
  await waitFor(() => expect(metric.querySelector('strong')?.textContent).toBe('2'));
  expect(metric.textContent).not.toContain(i18n.t('console_overview.models_first_key'));
  expect(read).toHaveBeenCalledWith('/available-models', { signal: expect.any(AbortSignal) });
  await act(() => triggerHeaderRefresh());
  expect(metric.querySelector('strong')?.textContent).toBe('0');
  expect(screen.getByText(i18n.t('console_overview.no_models'))).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
  expect(apiKeysApi.list).not.toHaveBeenCalled();
  expect(useModelsStore.getState().fetchModels).not.toHaveBeenCalled();
});

test('fails closed on an invalid directory and on a failed config refresh', async () => {
  useConfigStore.setState({ config: supported });
  const read = vi.spyOn(apiClient, 'get').mockResolvedValue('<html>fallback</html>');
  vi.mocked(useConfigStore.getState().fetchConfig).mockRejectedValue(new Error('offline'));
  mount();
  await screen.findByText(/Could not load .*Available Models/i);
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.refresh') }));
  await waitFor(() => expect(apiKeysApi.list).toHaveBeenCalledOnce());
  expect(screen.getByRole('link', { name: /available models/i }).textContent).toContain('—');
  expect(screen.queryByText(i18n.t('console_overview.no_models'))).toBeNull();
  expect(read).toHaveBeenCalledOnce();
  expect(useModelsStore.getState().fetchModels).not.toHaveBeenCalled();
});

test('waits for startup and reads the completed directory as soon as the server is ready', async () => {
  useConfigStore.setState({ config: supported });
  useStartupStatusStore.setState({
    connectionKey: managementConnectionKey(useAuthStore.getState()),
    snapshot: normalizeStartupStatus({
      status: 'initializing',
      phase: 'auth_loading',
      ready: false,
    }),
  });
  const read = vi
    .spyOn(apiClient, 'get')
    .mockResolvedValue({ object: 'list', data: [{ id: 'model' }] });
  mount();
  await act(async () => {});
  expect(read).not.toHaveBeenCalled();
  expect(authFilesApi.list).not.toHaveBeenCalled();
  act(() =>
    useStartupStatusStore.setState({
      snapshot: normalizeStartupStatus({ status: 'ready', phase: 'ready', ready: true }),
    })
  );
  await waitFor(() =>
    expect(
      screen.getByRole('link', { name: /Available Models/i }).querySelector('strong')?.textContent
    ).toBe('1')
  );
  expect(read).toHaveBeenCalledOnce();
  expect(authFilesApi.list).toHaveBeenCalledOnce();
});

test('keeps the management restriction visible and skips legacy fallbacks after a denied refresh', async () => {
  useConfigStore.setState({
    config: {
      ...supported,
      geminiApiKeys: [],
      codexApiKeys: [],
      claudeApiKeys: [],
      openaiCompatibility: [],
    },
  });
  const read = vi
    .spyOn(apiClient, 'get')
    .mockResolvedValue({ object: 'list', data: [{ id: 'model' }] });
  mount();
  await waitFor(() =>
    expect(
      screen.getByRole('link', { name: /Available Models/i }).querySelector('strong')?.textContent
    ).toBe('1')
  );
  vi.mocked(useConfigStore.getState().fetchConfig).mockRejectedValueOnce(
    Object.assign(new Error('Try again after 13:47:51.'), {
      code: 'management_ip_banned',
      status: 403,
    })
  );
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.refresh') }));
  expect(await screen.findByText('Try again after 13:47:51.')).toBeTruthy();
  expect(read).toHaveBeenCalledOnce();
  expect(apiKeysApi.list).not.toHaveBeenCalled();
  for (const fallback of [
    providersApi.getCodexConfigs,
    providersApi.getGeminiKeys,
    providersApi.getClaudeConfigs,
    providersApi.getOpenAIProviders,
  ]) {
    expect(fallback).not.toHaveBeenCalled();
  }
  expect(screen.queryByText(i18n.t('console_overview.no_models'))).toBeNull();
});
