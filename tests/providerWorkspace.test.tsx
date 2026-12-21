import * as snapshots from '@/services/api/providerSnapshot';
import { providerResponse } from './providerListFixture';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { AiProvidersPage } from '@/pages/AiProvidersPage';
import { providersApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { normalizeOpenAIProvider } from '@/services/api/transformers';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useAuthStore, useConfigStore, useNotificationStore, useUsageStatsStore } from '@/stores';
import type { ProviderKeyConfig, OpenAIProviderConfig } from '@/types';
import {
  initialFilters,
  isDisabled,
  tierSummary,
  visibleIndices,
} from '@/features/providers/workspace';
import zh from '@/i18n/locales/zh-CN.json';
import tw from '@/i18n/locales/zh-TW.json';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';

const initialNotifications = useNotificationStore.getState();
const i18n = createInstance();
const first = { apiBase: 'https://first.invalid/v0/management', managementKey: '', timeout: 3000 };
const second = { ...first, apiBase: 'https://second.invalid/v0/management' };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const confirm = () => useNotificationStore.getState().confirmation.options!.onConfirm;
const codex: ProviderKeyConfig[] = [
  {
    apiKey: 'fake-alpha-key',
    channelName: 'Alpha',
    priority: 8,
    prefix: 'lab',
    models: [{ name: 'first' }],
    excludedModels: [' * '],
  },
  {
    apiKey: 'fake-beta-key',
    authIndex: 'test-beta',
    credentialId: 'fake-id',
    channelName: 'Beta',
    prefix: 'dev',
    priority: 0,
    baseUrl: 'https://user:fake-password@beta.example.test/v1?token=hidden',
    headers: { 'X-Test': 'fake-header-value' },
    excludedModels: ['legacy-*'],
    models: [
      { name: 'first' },
      { name: 'second' },
      { name: 'third' },
      { name: 'actual-fourth', alias: 'turbo', displayName: 'Fast Model' },
    ],
    serviceTiers: {
      'service-tier-policy': 'force-standard',
      'service-tier-models': { 'actual-fourth': 'force-fast', third: 'inherit' },
    },
  },
];
const openai: OpenAIProviderConfig[] = [
  {
    name: 'Red',
    priority: 12,
    baseUrl: 'https://red.example.test',
    apiKeyEntries: [],
    models: [{ name: 'first' }],
  },
  {
    name: 'Blue',
    priority: 1,
    baseUrl: 'https://blue.example.test',
    serviceTiers: { 'service-tier-policy': 'allow-client' },
    apiKeyEntries: [
      {
        apiKey: 'fake-one',
        channelName: 'Blue Team',
        authIndex: 'test-blue',
        serviceTiers: {
          'service-tier-policy': 'default-fast',
          'service-tier-models': { 'actual-fourth': 'force-fast' },
        },
      },
      { apiKey: 'fake-two', disabled: true },
    ],
    models: [{ name: 'actual-fourth' }, { name: 'other' }],
  },
];

const stats = {
  bySource: {},
  byAuthIndex: { 'test-beta': { success: 7, failure: 2 }, 'test-blue': { success: 5, failure: 1 } },
};
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: zh } } });
});

beforeEach(() => {
  useAuthStore.setState({
    connectionStatus: 'connected',
    apiBase: 'https://first.invalid',
    connectionGeneration: 1,
  });
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
  vi.spyOn(apiClient, 'getAtConnection').mockRejectedValue(new Error('Unexpected read'));
  vi.spyOn(apiClient, 'deleteAtConnection').mockRejectedValue(new Error('Unexpected deletion'));
  vi.spyOn(apiClient, 'patchAtConnection').mockRejectedValue(new Error('Unexpected patch'));
  vi.spyOn(apiClient, 'putAtConnection').mockRejectedValue(new Error('Unexpected replacement'));
  useConfigStore.setState({ config: null, cache: new Map(), loading: false });
  useUsageStatsStore.setState({ keyStats: stats });
  useNotificationStore.getState().hideConfirmation();
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({});
  vi.spyOn(useUsageStatsStore.getState(), 'loadUsageAuths').mockResolvedValue([]);
  useNotificationStore.setState({ showNotification: vi.fn() });
  vi.spyOn(providersApi, 'getGeminiKeys').mockResolvedValue([]);
  vi.spyOn(providersApi, 'getInteractionsKeys').mockResolvedValue([]);
  vi.spyOn(providersApi, 'getVertexConfigs').mockResolvedValue([]);
  vi.spyOn(providersApi, 'getClaudeConfigs').mockResolvedValue([]);
  vi.spyOn(providersApi, 'getCodexConfigs').mockResolvedValue(codex);
  vi.spyOn(providersApi, 'getOpenAIProviders').mockResolvedValue(openai);
});

afterEach(() => {
  useNotificationStore.setState(initialNotifications);
});

function Destination() {
  const { pathname, search, state } = useLocation();
  return (
    <output data-credential-id={state?.credentialId}>
      {pathname + search + ' ' + state?.fromAiProviders}
    </output>
  );
}

function renderPage(search = '') {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/ai-providers' + search]}>
        <Link to="/ai-providers?provider=codex&section=alpha-search">Codex shortcut</Link>
        <Routes>
          <Route path="/ai-providers" element={<AiProvidersPage />} />
          <Route path="*" element={<Destination />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>
  );
}

async function mount(search = '') {
  const view = renderPage(search);
  await screen.findByText('Beta');
  return view;
}

const searchFor = (value: string) =>
  fireEvent.change(screen.getByRole('searchbox', { name: zh.provider_workspace.search }), {
    target: { value },
  });

test('channel filters combine name, prefix, real model, alias and display name without searching secrets', () => {
  const matching = (search: string) =>
    visibleIndices(codex, 'Codex', { ...initialFilters, search }, stats);
  for (const query of ['CoDeX dev ACTUAL', 'beta.EXAMPLE.test turbo', 'Fast Model'])
    expect(matching(query)).toEqual([1]);
  for (const query of [
    'fake-beta-key',
    'fake-header-value',
    'fake-password',
    'token=hidden',
    'legacy-*',
  ])
    expect(matching(query)).toEqual([]);
  expect(visibleIndices(codex, 'codex', { ...initialFilters, status: 'disabled' }, stats)).toEqual([
    0,
  ]);
  expect(visibleIndices(codex, 'codex', { ...initialFilters, status: 'failures' }, stats)).toEqual([
    1,
  ]);
  expect(
    visibleIndices(
      openai,
      'openai',
      { ...initialFilters, sort: 'recent-success', descending: true },
      stats
    )
  ).toEqual([1, 0]);
  expect(
    visibleIndices(openai, 'openai', { ...initialFilters, sort: 'name', descending: true }, stats)
  ).toEqual([0, 1]);
  expect(isDisabled(openai[1])).toBe(false);
  expect(isDisabled({ ...openai[1], apiKeyEntries: [{ apiKey: 'fake', disabled: true }] })).toBe(
    true
  );
  expect(isDisabled({ ...openai[1], disabled: true })).toBe(true);
  expect(
    tierSummary({ 'service-tier-policy': 'inherit', 'service-tier-models': { a: 'inherit' } })
  ).toEqual({ policy: undefined, exceptions: [] });
});

test('shows priority zero and tier overrides, surfaces a matched model, and routes to the original index', async () => {
  await mount('?provider=codex&section=image-generation');
  const beta = within(screen.getByRole('group', { name: 'Beta' }));
  expect(beta.getByText('0')).toBeTruthy();
  expect(beta.getByText(/强制标准模式/)).toBeTruthy();
  expect(beta.getByText('模型例外（1）')).toBeTruthy();
  expect(beta.queryByText('actual-fourth')).toBeNull();
  expect(screen.queryByText('Blue')).toBeNull();
  expect(document.body.textContent).not.toMatch(
    /fake-beta-key|fake-password|token=hidden|fake-header-value/
  );
  searchFor('dev turbo');
  expect(beta.getByText('actual-fourth')).toBeTruthy();
  expect(screen.queryByText('Alpha')).toBeNull();
  expect(screen.getByRole('button', { name: 'Codex 1' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(beta.getByText(zh.common.edit));
  expect(screen.getByRole('status').textContent).toBe(
    '/ai-providers/codex/1?section=image-generation true'
  );
  expect(screen.getByRole('status').getAttribute('data-credential-id')).toBe('fake-id');
});

test('filters use actual result counts, support keyboard dismissal, and keep the entire OpenAI connection', async () => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: zh.provider_workspace.models }));
  const models = within(screen.getByRole('group', { name: zh.provider_workspace.models }));
  fireEvent.click(models.getByRole('checkbox', { name: 'actual-fourth' }));
  fireEvent.keyDown(models.getByRole('checkbox', { name: 'actual-fourth' }), { key: 'Escape' });
  expect(document.activeElement?.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByRole('button', { name: '全部 2' })).toBeTruthy();
  searchFor('Blue Team');
  expect(screen.getByRole('button', { name: '全部 1' })).toBeTruthy();
  const row = within(screen.getByRole('group', { name: 'Blue' }));
  expect(row.getByText(/允许客户端选择/)).toBeTruthy();
  expect(row.getByText(/单独设置档位的密钥 1 · 默认 Fast · 模型例外（1）/)).toBeTruthy();
  fireEvent.click(row.getByText(zh.provider_workspace.details));
  expect(await row.findByText(/服务档位 · 默认 Fast/)).toBeTruthy();
  expect(row.getByText(/#2/)).toBeTruthy();
  expect(row.getByText(zh.ai_providers.config_disabled_badge)).toBeTruthy();
  expect(row.getAllByText('成功 5')).toHaveLength(2);
  fireEvent.click(row.getByText(zh.common.edit));
  expect(screen.getByRole('status').textContent).toBe('/ai-providers/openai/1 true');
});

test('status and search intersect and clearing an empty result restores the active family', async () => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Codex 2' }));
  fireEvent.click(screen.getByRole('button', { name: zh.common.status }));
  fireEvent.click(screen.getByRole('option', { name: zh.ai_providers.config_disabled_badge }));
  expect(screen.getByText('Alpha')).toBeTruthy();
  expect(screen.queryByText('Beta')).toBeNull();
  searchFor('turbo');
  fireEvent.click(screen.getByRole('button', { name: zh.provider_workspace.clear_filters }));
  expect(screen.getByText('Beta')).toBeTruthy();
  expect(screen.queryByText('Blue')).toBeNull();
  expect(screen.getByRole('button', { name: 'Codex 2' }).getAttribute('aria-pressed')).toBe('true');
});

function mockWorkspaceSnapshot() {
  vi.spyOn(snapshots, 'readProviderSnapshot').mockImplementation(
    async ({ section }, { connection }) => {
      const rows = section === 'codex-api-key' ? codex : openai;
      return { path: '/' + section, rows, raw: rows, connection };
    }
  );
}

test('toggle sends the original full list with sibling, policy and exclusions preserved, and reverts on failure', async () => {
  mockWorkspaceSnapshot();
  const save = vi
    .spyOn(providersApi, 'saveCodexConfigs')
    .mockRejectedValue(new Error('mock rejection'));
  await mount();
  searchFor('Beta');
  fireEvent.click(screen.getByRole('checkbox', { name: '启用 Beta' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith(
    [codex[0], { ...codex[1], disabled: true, excludedModels: ['legacy-*', '*'] }],
    {
      connection: first,
      signal: expect.any(AbortSignal),
      guard: expect.objectContaining({ index: 1 }),
    }
  );
  await waitFor(() =>
    expect((screen.getByRole('checkbox', { name: '启用 Beta' }) as HTMLInputElement).checked).toBe(
      true
    )
  );
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual(codex);
});

test('deletion is confirmed and addresses the original channel after filtering', async () => {
  mockWorkspaceSnapshot();
  const remove = vi.mocked(apiClient.deleteAtConnection).mockResolvedValue({});
  await mount();
  searchFor('Blue');
  fireEvent.click(screen.getByRole('button', { name: '删除 Blue' }));
  expect(remove).not.toHaveBeenCalled();
  await act(async () => {
    await useNotificationStore.getState().confirmation.options?.onConfirm();
  });
  expect(remove).toHaveBeenCalledWith(first, '/openai-compatibility?index=1', {
    signal: expect.any(AbortSignal),
  });
  expect(useConfigStore.getState().config?.openaiCompatibility).toEqual([openai[0]]);
});

test('header values only appear after explicit disclosure and are hidden on collapse', async () => {
  await mount();
  const row = within(screen.getByRole('group', { name: 'Beta' }));
  fireEvent.click(row.getByText(/另有 1 个模型/));
  const reveal = await row.findByRole('button', { name: zh.provider_workspace.show_values });
  expect(document.body.textContent).not.toContain('fake-header-value');
  expect(row.getByText('legacy-*')).toBeTruthy();
  fireEvent.click(reveal);
  expect(document.body.textContent).toContain('fake-header-value');
  fireEvent.click(row.getByText(zh.provider_workspace.details));
  await waitFor(() => expect(document.body.textContent).not.toContain('fake-header-value'));
});

test.each([
  [zh.chatgpt_web.provider_entry_action, 'chatgpt-web'],
  [zh.ai_providers.xai_manage, 'xai'],
  [zh.ai_providers.openai_add_button, 'openai/new'],
])('keeps the %s entry point', async (label, path) => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: label }));
  expect(screen.getByRole('status').textContent).toBe('/ai-providers/' + path + ' true');
});

test('the four workspace locales use the same keys and interpolation tokens', () => {
  const tokens = (fields: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(fields).map(([k, value]) => [k, value.match(/{{[^}]+}}/g) ?? []])
    );
  for (const lang of [zh, tw, ru])
    expect(tokens(lang.provider_workspace)).toEqual(tokens(en.provider_workspace));
});

test('a new query on the same page restores the requested Codex section and clears prior filters', async () => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'OpenAI 2' }));
  searchFor('Blue');
  fireEvent.click(screen.getByRole('link', { name: 'Codex shortcut' }));
  expect(screen.getByRole('button', { name: 'Codex 2' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('Blue')).toBeNull();
  expect(screen.getByText('Alpha')).toBeTruthy();
  fireEvent.click(within(screen.getByRole('group', { name: 'Beta' })).getByText(zh.common.edit));
  expect(screen.getByRole('status').textContent).toBe(
    '/ai-providers/codex/1?section=alpha-search true'
  );
});

test('configured groups come first, stay put during search, and keep Interactions endpoints and routes', async () => {
  vi.mocked(providersApi.getInteractionsKeys).mockResolvedValue([
    { apiKey: 'fake-interactions', channelName: 'Talk' },
  ]);
  await mount();
  const nav = within(screen.getByRole('group', { name: zh.ai_providers.title }));
  const order = () =>
    nav.getAllByRole('button').map((item) => item.textContent?.replace(/\d+$/, '').trim());
  const original = order();
  expect(original.indexOf('Interactions')).toBeLessThan(original.indexOf('Gemini'));
  searchFor('Talk');
  expect(order()).toEqual(original);
  fireEvent.click(screen.getByText(zh.provider_workspace.endpoints));
  expect(screen.getByText('POST /v1/interactions')).toBeTruthy();
  expect(screen.getByText('POST /v1beta/interactions')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: zh.ai_providers.interactions_add_button }));
  expect(screen.getByRole('status').textContent).toBe('/ai-providers/interactions/new true');
});

test('exact model picker narrows large catalogs and clears selections without changing the source order', async () => {
  vi.mocked(providersApi.getVertexConfigs).mockResolvedValue([
    {
      apiKey: 'fake-vertex',
      channelName: 'Vertex example',
      models: Array.from({ length: 9 }, (_, i) => ({ name: 'vertex-' + i })),
    },
  ]);
  await mount();
  const list = screen.getByRole('region', { name: zh.ai_providers.codex_title });
  expect(
    within(list)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
  ).toEqual(['Beta', 'Alpha']);
  fireEvent.click(screen.getByRole('button', { name: zh.ai_providers.sort_ascending }));
  expect(
    within(list)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
  ).toEqual(['Alpha', 'Beta']);
  fireEvent.click(screen.getByRole('button', { name: zh.provider_workspace.models }));
  const picker = within(screen.getByRole('group', { name: zh.provider_workspace.models }));
  fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'VERTEX-8' } });
  fireEvent.click(picker.getByRole('button', { name: zh.ai_providers.model_select_all }));
  expect(screen.queryByText('Beta')).toBeNull();
  expect(picker.getAllByRole('checkbox', { checked: true })).toHaveLength(1);
  fireEvent.click(picker.getByRole('button', { name: zh.ai_providers.model_search_clear }));
  expect(screen.getByText('Beta')).toBeTruthy();
  expect(codex.map((item) => item.channelName)).toEqual(['Alpha', 'Beta']);
});

test('finds child-only models, aliases and display names without indexing arbitrary key metadata', async () => {
  const provider = normalizeOpenAIProvider({
    name: 'Blue',
    'base-url': 'https://blue.invalid',
    'credential-id': 'parent-blue',
    models: [{ name: 'parent-model' }],
    'api-key-entries': [
      {
        'api-key': 'private-child-token',
        'credential-id': 'key-blue',
        models: [
          {
            name: 'child-only',
            alias: 'child-route',
            'display-name': 'Child Label',
            note: 'private-note',
          },
        ],
      },
      { 'api-key': 'other-child', models: null },
    ],
  })!;
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([openai[0], provider]);
  await mount();
  for (const search of ['parent-model', 'child-only', 'CHILD-route', 'Blue child label']) {
    searchFor(search);
    expect(screen.getByRole('button', { name: '全部 1' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Blue' })).toBeTruthy();
  }
  for (const search of ['private-note', 'private-child-token']) {
    searchFor(search);
    expect(screen.queryByText('Blue')).toBeNull();
  }
  searchFor('');
  fireEvent.click(screen.getByRole('button', { name: zh.provider_workspace.models }));
  const picker = within(screen.getByRole('group', { name: zh.provider_workspace.models }));
  expect(picker.getByRole('checkbox', { name: 'child-only' })).toBeTruthy();
  fireEvent.click(picker.getByRole('checkbox', { name: 'child-route' }));
  expect(screen.getByRole('button', { name: '全部 1' })).toBeTruthy();
  const row = within(screen.getByRole('group', { name: 'Blue' }));
  fireEvent.click(row.getByText(zh.provider_workspace.details));
  expect(await row.findByText(zh.provider_workspace.key_models)).toBeTruthy();
  for (const value of ['parent-model', 'child-only', 'child-route', '(Child Label)']) {
    expect(row.getByText(value)).toBeTruthy();
  }
  expect(document.body.textContent).not.toMatch(/private-note|private-child-token/);
  fireEvent.click(row.getByText(zh.common.edit));
  expect(screen.getByRole('status').textContent).toBe('/ai-providers/openai/1 true');
  expect(screen.getByRole('status').getAttribute('data-credential-id')).toBe('parent-blue');
});

test('deletes one versioned credential even when legacy identifiers collide and rows reorder', async () => {
  const target = { ...codex[1], revision: 'v1' };
  const sibling = {
    ...target,
    prefix: 'lab',
    channelName: 'Sibling',
    credentialId: 'sibling',
    revision: 'v2',
  };
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([sibling, target]);
  const legacy = vi.spyOn(providersApi, 'deleteCodexConfig').mockResolvedValue({});
  const remove = vi.spyOn(providerCredentialsApi, 'remove').mockResolvedValue({});
  await mount();
  searchFor('Beta');
  fireEvent.click(screen.getByRole('button', { name: '删除 Beta' }));
  const submit = confirm();
  act(() => useConfigStore.getState().updateConfigValue('codex-api-key', [{ ...target }, sibling]));
  await act(async () => {
    await submit();
    await submit();
  });
  expect(remove).toHaveBeenCalledOnce();
  expect(remove).toHaveBeenCalledWith(
    { id: 'fake-id', revision: 'v1' },
    first,
    expect.any(AbortSignal)
  );
  expect(legacy).not.toHaveBeenCalled();
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual([sibling]);
});

test('rejects a changed revision while a deletion prompt is open', async () => {
  const provider = { ...openai[1], credentialId: 'blue', revision: 'old' };
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([provider]);
  const remove = vi.spyOn(providerCredentialsApi, 'remove').mockResolvedValue({});
  const legacy = vi.spyOn(providersApi, 'deleteOpenAIProvider').mockResolvedValue({});
  await mount();
  fireEvent.click(screen.getByRole('button', { name: '删除 Blue' }));
  const submit = confirm();
  act(() =>
    useConfigStore
      .getState()
      .updateConfigValue('openai-compatibility', [{ ...provider, revision: 'new' }])
  );
  await act(async () => submit());
  expect(remove).not.toHaveBeenCalled();
  expect(legacy).not.toHaveBeenCalled();
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    zh.provider_workspace.changed,
    'warning'
  );
});

test('resolves a missing revision before confirmation and never retries a conflict by key', async () => {
  const get = vi
    .spyOn(providerCredentialsApi, 'get')
    .mockResolvedValue({ id: 'fake-id', revision: 'v1', kind: 'codex', values: {} });
  const remove = vi.spyOn(providerCredentialsApi, 'remove').mockRejectedValue({ status: 409 });
  const legacy = vi.spyOn(providersApi, 'deleteCodexConfig').mockResolvedValue({});
  await mount();
  fireEvent.click(screen.getByRole('button', { name: '删除 Beta' }));
  await waitFor(() => expect(useNotificationStore.getState().confirmation.options).toBeTruthy());
  expect(get).toHaveBeenCalledWith('fake-id', first, expect.any(AbortSignal));
  expect(remove).not.toHaveBeenCalled();
  await act(async () => confirm()());
  expect(remove).toHaveBeenCalledWith(
    { id: 'fake-id', revision: 'v1' },
    first,
    get.mock.calls[0][2]
  );
  expect(legacy).not.toHaveBeenCalled();
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual(codex);
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    zh.provider_workspace.changed,
    'warning'
  );
});

test('does not issue a legacy delete matching multiple rows', async () => {
  const target = { ...codex[1], credentialId: undefined };
  const sibling = { ...target, channelName: 'Sibling', prefix: 'sibling', authIndex: 'sibling' };
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([target, sibling]);
  const legacy = vi.spyOn(providersApi, 'deleteCodexConfig').mockResolvedValue({});
  await mount();
  fireEvent.click(screen.getByRole('button', { name: '删除 Beta' }));
  await act(async () => confirm()());
  expect(legacy).not.toHaveBeenCalled();
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    zh.provider_workspace.ambiguous_delete,
    'warning'
  );
  expect(useConfigStore.getState().config?.codexApiKeys).toHaveLength(2);
});

test('old confirmations cannot issue deletes after unmount or same-server reconnection', async () => {
  const remove = vi.spyOn(providersApi, 'deleteOpenAIProvider').mockResolvedValue({});
  const view = await mount();
  const prompt = () => {
    fireEvent.click(screen.getByRole('button', { name: '删除 Blue' }));
    return confirm();
  };
  const old = prompt();
  act(() => useAuthStore.setState({ connectionGeneration: 2 }));
  await screen.findByText('Beta');
  await act(async () => old());
  const leaving = prompt();
  view.unmount();
  await act(async () => leaving());
  expect(remove).not.toHaveBeenCalled();
  expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
});

test('aborts all six reads and prevents stale cache writes on a switch and on unmount', async () => {
  const firstList = deferred<ProviderKeyConfig[]>();
  const lastList = deferred<ProviderKeyConfig[]>();
  const get = vi
    .mocked(providersApi.getCodexConfigs)
    .mockReturnValueOnce(firstList.promise)
    .mockResolvedValueOnce([{ apiKey: 'next', channelName: 'Current' }])
    .mockReturnValueOnce(lastList.promise);
  const publish = vi.spyOn(useConfigStore.getState(), 'updateConfigValue');
  const view = renderPage();
  const signal = get.mock.calls[0][0];
  for (const read of [
    providersApi.getGeminiKeys,
    providersApi.getInteractionsKeys,
    providersApi.getClaudeConfigs,
    providersApi.getVertexConfigs,
    providersApi.getOpenAIProviders,
  ]) {
    expect(read).toHaveBeenCalledWith(signal, first);
  }
  vi.mocked(apiClient.captureConnection).mockReturnValue(second);
  act(() => useAuthStore.setState({ apiBase: 'https://second.invalid', connectionGeneration: 2 }));
  expect(signal?.aborted).toBe(true);
  await screen.findByText('Current');
  expect(get.mock.calls[1][1]).toBe(second);
  expect(publish).toHaveBeenCalledTimes(6);
  await act(async () => firstList.resolve(codex));
  expect(publish).toHaveBeenCalledTimes(6);
  expect(screen.queryByText('Beta')).toBeNull();
  act(() => useAuthStore.setState({ connectionGeneration: 3 }));
  expect(screen.queryByText('Current')).toBeNull();
  view.unmount();
  expect(get.mock.calls[2][0]?.aborted).toBe(true);
  await act(async () => lastList.resolve(codex));
  expect(publish).toHaveBeenCalledTimes(6);
  expect(useConfigStore.getState().config?.codexApiKeys?.[0].channelName).toBe('Current');
});

test('a newer header refresh supersedes a slow first read without clearing the latest groups', async () => {
  const slow = deferred<ProviderKeyConfig[]>();
  const get = vi.mocked(providersApi.getCodexConfigs).mockReturnValueOnce(slow.promise);
  renderPage();
  await act(async () => triggerHeaderRefresh());
  expect(get.mock.calls[0][0]?.aborted).toBe(true);
  expect(screen.getByText('Beta')).toBeTruthy();
  await act(async () => slow.resolve([]));
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual(codex);
});

test.each(['delete', 'toggle'])(
  'a late %s cannot change the new connection or send a notification',
  async (kind) => {
    const pending = deferred<unknown>();
    const save = vi.spyOn(providersApi, 'saveCodexConfigs').mockReturnValue(pending.promise);
    mockWorkspaceSnapshot();
    const remove = vi.mocked(apiClient.deleteAtConnection).mockReturnValue(pending.promise);
    await mount();
    let result: void | Promise<void>;
    if (kind === 'delete') {
      fireEvent.click(screen.getByRole('button', { name: '删除 Blue' }));
      act(() => {
        result = confirm()();
      });
    } else {
      fireEvent.click(screen.getByRole('checkbox', { name: '启用 Beta' }));
    }
    await waitFor(() => expect(kind === 'delete' ? remove : save).toHaveBeenCalledOnce());
    const request =
      kind === 'delete'
        ? { connection: remove.mock.calls[0][0], signal: remove.mock.calls[0][2]?.signal }
        : save.mock.calls[0][1];
    expect(request?.connection).toBe(first);
    vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([]);
    vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([
      { apiKey: 'other', channelName: 'New' },
    ]);
    vi.mocked(apiClient.captureConnection).mockReturnValue(second);
    act(() =>
      useAuthStore.setState({ apiBase: 'https://second.invalid', connectionGeneration: 2 })
    );
    await screen.findByText('New');
    expect(request?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve({});
      await result;
    });
    expect(useConfigStore.getState().config?.openaiCompatibility).toEqual([]);
    expect(useConfigStore.getState().config?.codexApiKeys?.[0].channelName).toBe('New');
    expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
  }
);

test('a managed credential without a revision cannot fall back to replacing the full list', async () => {
  useConfigStore.setState({ config: { raw: { 'api-credential-management-supported': true } } });
  const replace = vi.spyOn(providersApi, 'saveCodexConfigs').mockResolvedValue({});
  await mount();
  searchFor('Beta');
  fireEvent.click(screen.getByRole('checkbox', { name: '启用 Beta' }));
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      zh.provider_workspace.changed,
      'warning'
    )
  );
  expect(replace).not.toHaveBeenCalled();
  expect(apiClient.patchAtConnection).not.toHaveBeenCalled();
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual(codex);
});

test('a versioned toggle patches only the switch and exclusions then reads the new revision', async () => {
  const original = { ...codex[1], revision: 'r1' };
  const updated = {
    ...original,
    revision: 'r2',
    disabled: true,
    excludedModels: ['legacy-*', '*'],
  };
  const read = vi
    .mocked(providersApi.getCodexConfigs)
    .mockResolvedValueOnce([codex[0], original])
    .mockResolvedValueOnce([codex[0], updated]);
  const patch = vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  const replace = vi.spyOn(providersApi, 'saveCodexConfigs').mockResolvedValue({});
  await mount();
  fireEvent.click(screen.getByRole('checkbox', { name: '启用 Beta' }));
  await waitFor(() =>
    expect(useConfigStore.getState().config?.codexApiKeys?.[1].revision).toBe('r2')
  );
  expect(patch).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'fake-id', revision: 'r1', kind: 'codex' }),
    { disabled: true, 'excluded-models': ['legacy-*', '*'] },
    first,
    expect.any(AbortSignal)
  );
  expect(replace).not.toHaveBeenCalled();
  expect(read.mock.calls[1][1]).toBe(first);
});

test('a completed switch with a failed read drops the old revision and waits for a reload', async () => {
  const original = { ...codex[1], revision: 'r1' };
  const saved = { ...original, revision: 'r2', disabled: true, excludedModels: ['legacy-*', '*'] };
  vi.mocked(providersApi.getCodexConfigs)
    .mockResolvedValueOnce([original])
    .mockRejectedValueOnce(new Error('read failed'))
    .mockResolvedValueOnce([saved]);
  const patch = vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  await mount();
  fireEvent.click(screen.getByRole('checkbox', { name: '启用 Beta' }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    zh.provider_workspace.updated_refresh_failed
  );
  const toggle = screen.getByRole('checkbox', { name: '启用 Beta' }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  expect(toggle.disabled).toBe(true);
  expect(useConfigStore.getState().config?.codexApiKeys?.[0].revision).toBeUndefined();
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    zh.provider_workspace.updated_refresh_failed,
    'warning'
  );
  await act(async () => triggerHeaderRefresh());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(toggle.disabled).toBe(false);
  expect(patch).toHaveBeenCalledOnce();
  expect(useConfigStore.getState().config?.codexApiKeys?.[0].revision).toBe('r2');
});

test('an older server can supply a group from the same connection through /config', async () => {
  // An older layout request can still be settling as the next connection opens.
  useConfigStore.setState({ loading: true });
  vi.mocked(useConfigStore.getState().fetchConfig).mockResolvedValue({
    interactionsApiKeys: [{ apiKey: 'older', channelName: 'Previous Connection' }],
  });
  vi.mocked(providersApi.getInteractionsKeys).mockRejectedValueOnce({ status: 404 });
  const read = vi.mocked(apiClient.getAtConnection).mockResolvedValue({
    'interactions-api-key': [{ 'api-key': 'fixture', 'channel-name': 'Legacy Interactions' }],
    'codex-api-key': [{ 'api-key': 'older', 'channel-name': 'Older Codex' }],
  });
  await mount();
  expect(read).toHaveBeenCalledWith(first, '/config', {
    signal: vi.mocked(providersApi.getInteractionsKeys).mock.calls[0][0],
  });
  expect(screen.getByText('Legacy Interactions')).toBeTruthy();
  expect(screen.queryByText('Older Codex')).toBeNull();
  expect(screen.queryByText('Previous Connection')).toBeNull();
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual(codex);
});

test('bound legacy list, replacement and unique delete use the same scoped transport', async () => {
  vi.mocked(providersApi.getCodexConfigs).mockRestore();
  const read = vi.mocked(apiClient.getAtConnection).mockResolvedValue({
    'codex-api-key': [
      { 'api-key': 'fake-a', 'channel-name': 'Beta', 'base-url': 'https://example.invalid' },
    ],
  });
  vi.spyOn(apiClient, 'requestRawAtConnection')
    .mockResolvedValueOnce(
      providerResponse(
        [{ 'api-key': 'fake-a', 'channel-name': 'Beta', 'base-url': 'https://example.invalid' }],
        { etag: '"read-1"' }
      )
    )
    .mockResolvedValueOnce(
      providerResponse(
        [
          {
            'api-key': 'fake-a',
            'channel-name': 'Beta',
            'base-url': 'https://example.invalid',
            'excluded-models': ['*'],
          },
        ],
        { etag: '"read-2"' }
      )
    );
  const save = vi.mocked(apiClient.putAtConnection).mockResolvedValue({});
  const remove = vi.mocked(apiClient.deleteAtConnection).mockResolvedValue({});
  await mount();
  expect(read).toHaveBeenCalledWith(first, '/codex-api-key', { signal: expect.any(AbortSignal) });
  fireEvent.click(screen.getByRole('checkbox', { name: '启用 Beta' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      first,
      '/codex-api-key',
      [expect.objectContaining({ 'api-key': 'fake-a', 'excluded-models': ['*'] })],
      { signal: expect.any(AbortSignal), headers: { 'If-Match': '"read-1"' } }
    )
  );
  fireEvent.click(screen.getByRole('button', { name: '删除 Beta' }));
  await act(async () => confirm()());
  expect(remove).toHaveBeenCalledWith(first, '/codex-api-key?index=0', {
    signal: expect.any(AbortSignal),
    headers: { 'If-Match': '"read-2"' },
  });
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual([]);
});

test('deletes the versioned OpenAI parent by ID without sending any child key or matching by name', async () => {
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    { ...openai[1], credentialId: 'parent/blue', revision: 'parent-r1' },
    { ...openai[0], credentialId: 'parent/red', revision: 'parent-r2' },
  ]);
  const remove = vi.mocked(apiClient.deleteAtConnection).mockResolvedValue({});
  const legacy = vi.spyOn(providersApi, 'deleteOpenAIProvider').mockResolvedValue({});
  await mount();
  fireEvent.click(screen.getByRole('button', { name: '删除 Blue' }));
  await act(async () => confirm()());
  expect(remove).toHaveBeenCalledWith(first, '/provider-credentials/parent%2Fblue', {
    data: { revision: 'parent-r1' },
    signal: expect.any(AbortSignal),
  });
  expect(legacy).not.toHaveBeenCalled();
  expect(useConfigStore.getState().config?.openaiCompatibility?.map((row) => row.name)).toEqual([
    'Red',
  ]);
});
