import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parseDocument } from 'yaml';
import { AiProvidersCodexEditPage } from '@/pages/AiProvidersCodexEditPage';
import { AiProvidersXaiPage } from '@/pages/AiProvidersXaiPage';
import { providerCredentialsApi } from '@/features/providerCredentials/api';
import { providersApi } from '@/services/api/providers';
import { configApi } from '@/services/api/config';
import { apiClient } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useAuthStore, useConfigStore, useUsageStatsStore } from '@/stores';
import { readGrokConfig, writeGrokConfig, grokConfigErrors } from '@/utils/grokConfig';

const mocks = vi.hoisted(() => ({
  t: (key: string) => key,
  guard: vi.fn(() => ({ allowNextNavigation: vi.fn() })),
}));
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: mocks.t }),
}));
vi.mock('@/hooks/useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: mocks.guard }));
const initialConfig = useConfigStore.getState();
const initialAuth = useAuthStore.getState();
const initialUsage = useUsageStatsStore.getState();
afterEach(() => {
  vi.restoreAllMocks();
  useConfigStore.setState(initialConfig, true);
  useAuthStore.setState(initialAuth, true);
  useUsageStatsStore.setState(initialUsage, true);
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected' });
  useConfigStore.getState().clearCache();
});

test('Grok key editor loads the refreshed list instead of a stale full-config cache', async () => {
  const oldConfig = normalizeConfigResponse({
    'xai-api-key': [{ 'api-key': 'old-key', 'base-url': 'https://api.x.ai/v1' }],
  });
  const freshConfig = normalizeConfigResponse({
    'xai-api-key': [
      {
        'api-key': 'fresh-key',
        'base-url': 'https://api.x.ai/v1',
        models: [{ name: 'fresh-model' }],
      },
    ],
  });
  useConfigStore.setState({
    config: oldConfig,
    cache: new Map([
      ['__full__', { data: oldConfig, timestamp: Date.now() }],
      ['xai-api-key', { data: oldConfig.xaiApiKeys, timestamp: Date.now() }],
    ]),
  });
  vi.spyOn(providersApi, 'getXaiConfigs').mockResolvedValue(freshConfig.xaiApiKeys!);
  vi.spyOn(configApi, 'getConfig').mockResolvedValue(freshConfig);
  vi.spyOn(useUsageStatsStore.getState(), 'loadUsageAuths').mockResolvedValue(undefined);
  render(
    <MemoryRouter initialEntries={['/ai-providers/xai']}>
      <Routes>
        <Route path="/ai-providers/xai" element={<AiProvidersXaiPage />} />
        <Route
          path="/ai-providers/xai/:index"
          element={<AiProvidersCodexEditPage provider="xai" />}
        />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByText('fresh-model');
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await screen.findByDisplayValue('fresh-key');
  expect(screen.queryByDisplayValue('old-key')).toBeNull();
});

test('Grok key page loads usage on entry and refreshes it on demand', async () => {
  vi.spyOn(providersApi, 'getXaiConfigs').mockResolvedValue([]);
  const loadUsage = vi
    .spyOn(useUsageStatsStore.getState(), 'loadUsageAuths')
    .mockResolvedValue(undefined);
  render(
    <MemoryRouter>
      <AiProvidersXaiPage />
    </MemoryRouter>
  );
  await waitFor(() => expect(loadUsage).toHaveBeenCalled());
  await waitFor(() =>
    expect(
      (screen.getByRole('button', { name: 'common.refresh' }) as HTMLButtonElement).disabled
    ).toBe(false)
  );
  fireEvent.click(screen.getByRole('button', { name: 'common.refresh' }));
  await waitFor(() =>
    expect(loadUsage).toHaveBeenCalledWith(expect.objectContaining({ force: true }))
  );
});

test('image policy and dynamic headers remain opt-in and round-trip without changing other YAML', () => {
  const doc = parseDocument('xai:\n  future: kept\n  headers: {X-Test: "$X-Client"}\n');
  const baseline = readGrokConfig(doc.toJS().xai);
  expect(baseline.imageToolPolicy).toBe('remove');
  expect(baseline.dynamicHeaders).toBe(false);
  const next = { ...baseline, imageToolPolicy: 'allow', dynamicHeaders: true };
  expect(grokConfigErrors(next)).toEqual({});
  writeGrokConfig(doc, next, baseline);
  expect(doc.toJS().xai).toMatchObject({
    future: 'kept',
    headers: { 'X-Test': '$X-Client' },
    'dynamic-headers': true,
    'image-generation-tool-policy': 'allow',
  });
  expect(readGrokConfig(doc.toJS().xai)).toEqual(next);
  expect(
    grokConfigErrors({ ...next, imageToolPolicy: 'unknown' })['grok.imageToolPolicy']
  ).toBeTruthy();
});

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/edit/0']}>
      <Routes>
        <Route path="/edit/:index" element={<AiProvidersCodexEditPage provider="xai" />} />
        <Route path="/ai-providers/xai" element={<div>saved</div>} />
      </Routes>
    </MemoryRouter>
  );

test('native Grok key editor uses its own endpoint and retains models and zero-valued options', async () => {
  const raw = {
    'xai-api-key': [
      {
        'api-key': 'native-fixture',
        'base-url': 'https://api.x.ai/v1',
        weight: 0,
        'request-retry': 0,
        headers: { 'X-Test': 'kept' },
        models: [{ name: 'grok-4.6', alias: 'fast', future: 'kept' }],
      },
    ],
  };
  vi.spyOn(providersApi, 'getXaiConfigs').mockResolvedValue(
    normalizeConfigResponse(raw).xaiApiKeys!
  );
  const put = vi.spyOn(apiClient, 'putAtConnection').mockResolvedValue({});
  mount();
  await screen.findByDisplayValue('native-fixture');
  expect(
    screen.queryByRole('checkbox', { name: 'ai_providers.xai_alpha_search_label' })
  ).toBeNull();
  fireEvent.change(screen.getByDisplayValue('native-fixture'), {
    target: { value: 'native-fixture-edited' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(put).toHaveBeenCalledTimes(1);
  expect(put.mock.calls[0][1]).toBe('/xai-api-key');
  expect(put.mock.calls[0][2]).toMatchObject([
    {
      'api-key': 'native-fixture-edited',
      weight: 0,
      'request-retry': 0,
      headers: { 'X-Test': 'kept' },
      models: [{ name: 'grok-4.6', alias: 'fast', future: 'kept' }],
    },
  ]);
});

test('legacy xAI refuses to replace a row that changed after the editor opened', async () => {
  const old = [{ apiKey: 'original', baseUrl: 'https://api.x.ai/v1' }];
  const updated = [{ ...old[0], apiKey: 'replacement' }];
  vi.spyOn(providersApi, 'getXaiConfigs').mockResolvedValueOnce(old).mockResolvedValue(updated);
  const put = vi.spyOn(providersApi, 'saveXaiConfigs').mockResolvedValue({});
  mount();
  fireEvent.change(await screen.findByDisplayValue('original'), { target: { value: 'changed' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('provider_draft.conflict');
  expect(put).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('changed')).toBeTruthy();
});

test('xAI preserves the selected credential across reordering and patches only changed fields', async () => {
  const target = {
    credentialId: 'xai-1',
    revision: 'rev',
    apiKey: 'chosen-fixture',
    baseUrl: 'https://api.x.ai/v1',
    models: [{ name: 'grok-4.6', alias: 'fixture-model' }],
  };
  const other = { ...target, credentialId: 'xai-2', apiKey: 'other-fixture' };
  const snapshot = {
    raw: { 'api-credential-management-supported': true },
    xaiApiKeys: [other, target],
  };
  useConfigStore.setState({ config: snapshot });
  vi.spyOn(providersApi, 'getXaiConfigs')
    .mockResolvedValueOnce([target])
    .mockResolvedValue([other, target]);
  vi.spyOn(useUsageStatsStore.getState(), 'loadUsageAuths').mockResolvedValue(undefined);
  vi.spyOn(providerCredentialsApi, 'get').mockResolvedValue({
    id: 'xai-1',
    revision: 'rev',
    kind: 'xai',
    values: {},
  });
  const patch = vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  const put = vi.spyOn(providersApi, 'saveXaiConfigs').mockResolvedValue({});
  render(
    <MemoryRouter initialEntries={['/ai-providers/xai']}>
      <Routes>
        <Route path="/ai-providers/xai" element={<AiProvidersXaiPage />} />
        <Route
          path="/ai-providers/xai/:index"
          element={<AiProvidersCodexEditPage provider="xai" />}
        />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'common.edit' }));
  fireEvent.change(await screen.findByDisplayValue('chosen-fixture'), {
    target: { value: 'changed' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  expect(patch).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'xai-1', revision: 'rev', kind: 'xai' }),
    { 'api-key': 'changed' },
    expect.any(Object),
    expect.any(AbortSignal)
  );
  expect(put).not.toHaveBeenCalled();
});

test('late save completion cannot replace another connection configuration', async () => {
  vi.spyOn(providersApi, 'getXaiConfigs').mockResolvedValue([
    { apiKey: 'fixture', baseUrl: 'https://api.x.ai/v1' },
  ]);
  const update = vi.spyOn(useConfigStore.getState(), 'updateConfigValue');
  let finish!: (value: unknown) => void;
  const put = vi.spyOn(apiClient, 'putAtConnection').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = mount();
  await screen.findByDisplayValue('fixture');
  fireEvent.change(screen.getByDisplayValue('fixture'), { target: { value: 'changed' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => finish({}));
  expect(update).not.toHaveBeenCalled();
});

test('Build headers, compression and service tier round-trip only edited fields', () => {
  const doc = parseDocument(
    'xai:\n  future: kept\n  header-defaults:\n    future-header: retained\n  request-defaults:\n    temperature: 0\n'
  );
  const baseline = readGrokConfig(doc.toJS().xai);
  expect(baseline.officialBuild).toBe(false);
  expect(baseline.requestCompression).toBe('none');
  writeGrokConfig(doc, baseline, baseline);
  expect(doc.toJS().xai['header-defaults']).toEqual({ 'future-header': 'retained' });
  const next = {
    ...baseline,
    officialBuild: true,
    clientMode: 'interactive',
    requestCompression: 'auto',
    defaults: { ...baseline.defaults, service_tier: 'priority' },
  };
  expect(grokConfigErrors(next)).toEqual({});
  writeGrokConfig(doc, next, baseline);
  expect(doc.toJS().xai).toMatchObject({
    future: 'kept',
    'header-defaults': {
      'future-header': 'retained',
      'official-build': true,
      'client-mode': 'interactive',
    },
    'request-compression': 'auto',
    'request-defaults': { temperature: 0, service_tier: 'priority' },
  });
  expect(readGrokConfig(doc.toJS().xai)).toEqual(next);
  expect(
    grokConfigErrors({ ...next, defaults: { ...next.defaults, service_tier: 'flex' } })[
      'grok.service_tier'
    ]
  ).toBeTruthy();
});
