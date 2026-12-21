import { providerResponse } from '../../../tests/providerListFixture';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AiProvidersCodexEditPage } from '@/pages/AiProvidersCodexEditPage';
import { AiProvidersOpenAIEditLayout } from '@/pages/AiProvidersOpenAIEditLayout';
import { AiProvidersOpenAIEditPage } from '@/pages/AiProvidersOpenAIEditPage';
import { AiProvidersOpenAIModelsPage } from '@/pages/AiProvidersOpenAIModelsPage';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { type CredentialDetail } from '@/types/providerCredential';
import { modelsApi, providersApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { authFilesApi } from '@/services/api/authFiles';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useOpenAIEditDraftStore } from '@/features/providers/drafts/useOpenAIEditDraftStore';
import type { OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import cn from '@/i18n/locales/zh-CN.json';
import tw from '@/i18n/locales/zh-TW.json';
import { openModelSettings } from '../../../tests/openModelSettings';

vi.mock('@/hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ allowNextNavigation: vi.fn() }),
}));

const i18n = createInstance();
const target = ' channel-A ';
const endpoint = 'https://fixture.invalid';
const connection = { apiBase: 'fixture-A', managementKey: '', timeout: 5000 };
const originalAuth = useAuthStore.getState();
const originalConfig = useConfigStore.getState();
const codex: ProviderKeyConfig = {
  apiKey: 'fixture-key',
  baseUrl: endpoint,
  priority: 8,
  credentialId: target,
  revision: 'v1',
};
const openai: OpenAIProviderConfig = {
  name: 'Demo',
  baseUrl: endpoint,
  priority: 8,
  credentialId: target,
  revision: 'v1',
  apiKeyEntries: [],
};
const detail = (
  kind: 'codex' | 'openai',
  overrides: Partial<CredentialDetail> = {}
): CredentialDetail => ({
  kind,
  id: target,
  revision: 'v1',
  values: { priority: 8 },
  is_parent: false,
  ...overrides,
});

function mount(kind: 'codex' | 'openai', id: string | undefined = target, path = '0') {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter
        initialEntries={[
          '/ai-providers',
          {
            pathname: '/ai-providers/' + kind + '/' + path,
            state: { fromAiProviders: true, credentialId: id },
          },
        ]}
      >
        <Routes>
          <Route path="/ai-providers" element={<div>saved</div>} />
          <Route path="/ai-providers/codex/:index" element={<AiProvidersCodexEditPage />} />
          <Route path="/ai-providers/codex/new" element={<AiProvidersCodexEditPage />} />
          <Route path="/ai-providers/openai/:index" element={<AiProvidersOpenAIEditLayout />}>
            <Route index element={<AiProvidersOpenAIEditPage />} />
            <Route path="models" element={<AiProvidersOpenAIModelsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nextProvider>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const button = (name: string) => screen.getByRole('button', { name });
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(button('common.save'));

beforeEach(async () => {
  if (!i18n.isInitialized)
    await i18n.init({ lng: 'en', resources: { en: { translation: {} }, ru: { translation: {} } } });
  await i18n.changeLanguage('en');
  useAuthStore.setState({
    connectionStatus: 'connected',
    apiBase: connection.apiBase,
    connectionGeneration: 1,
  });
  useConfigStore.setState({
    config: normalizeConfigResponse({
      'api-credential-management-supported': true,
      'service-tier-policy-supported': true,
      'service-tier-preview-supported': true,
    }),
    cache: new Map(),
  });
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(authFilesApi, 'getModelsForAuthFile').mockResolvedValue([]);
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({
    priority: 8,
    source: 'global',
    policy: 'force-fast',
    outbound_status: 'set',
    outbound_tier: 'priority',
    reason: 'forced',
    layers: [{ source: 'global', policy: 'force-fast', selected: true }],
  });
  vi.spyOn(providersApi, 'getCodexConfigs').mockResolvedValue([
    { ...codex, credentialId: 'other', apiKey: 'other-key' },
    codex,
  ]);
  vi.spyOn(providersApi, 'getOpenAIProviders').mockResolvedValue([
    { ...openai, credentialId: 'other', name: 'Other' },
    openai,
  ]);
  vi.spyOn(providersApi, 'saveOpenAIProviders').mockResolvedValue({});
  vi.spyOn(providersApi, 'saveCodexConfigs').mockResolvedValue({});
  vi.spyOn(providersApi, 'updateCodexConfig').mockResolvedValue({});
  vi.spyOn(providerCredentialsApi, 'get').mockResolvedValue(detail('openai'));
  vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  vi.spyOn(providerCredentialsApi, 'create').mockResolvedValue({ id: 'new' });
});

afterEach(() => {
  cleanup();
  useAuthStore.setState(originalAuth);
  useConfigStore.setState(originalConfig);
  useOpenAIEditDraftStore.setState({ drafts: {}, refCounts: {} });
});

test.each(['codex', 'openai'] as const)(
  '%s pins a reordered target across a language switch and Escape in preview',
  async (kind) => {
    vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail(kind));
    mount(kind);
    await screen.findByDisplayValue(kind === 'codex' ? 'fixture-key' : 'Demo');
    fill('ai_providers.priority_label', '12');
    await act(async () => {
      await i18n.changeLanguage('ru');
    });
    expect(screen.getByDisplayValue('12')).toBeTruthy();
    expect(providerCredentialsApi.get).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText('tier_preview.title'));
    await screen.findByLabelText('tier_preview.model');
    fill('tier_preview.model', 'upstream');
    const select = button('tier_preview.client');
    fireEvent.click(select);
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(select, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByDisplayValue('12')).toBeTruthy();
    fireEvent.click(button('tier_preview.action'));
    await screen.findByText('tier_preview.outbound');
    expect(apiClient.postAtConnection).toHaveBeenCalledWith(
      connection,
      '/routing/service-tier-preview',
      { config_id: target, model: 'upstream' },
      expect.any(Object)
    );
    save();
    await screen.findByText('saved');
    expect(providerCredentialsApi.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: target, revision: 'v1' }),
      { priority: 12 },
      connection,
      expect.any(AbortSignal)
    );
    expect(providersApi.updateCodexConfig).not.toHaveBeenCalled();
    expect(providersApi.saveCodexConfigs).not.toHaveBeenCalled();
    expect(providersApi.saveOpenAIProviders).not.toHaveBeenCalled();
  }
);

test('a standalone channel previews its own ID and clearing priority restores zero without generating an empty key', async () => {
  mount('openai');
  await screen.findByDisplayValue('Demo');
  expect(screen.queryByPlaceholderText('ai_providers.openai_key_placeholder')).toBeNull();
  expect(button('ai_providers.openai_keys_add_btn')).toBeTruthy();
  fill('ai_providers.priority_label', '');
  save();
  await screen.findByText('saved');
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toEqual({ priority: 0 });
});

test.each(['codex', 'openai'] as const)(
  '%s preserves edits on a stale revision and never writes by position',
  async (kind) => {
    vi.mocked(providerCredentialsApi.get)
      .mockResolvedValueOnce(detail(kind))
      .mockResolvedValue(detail(kind, { revision: 'v2' }));
    mount(kind);
    await screen.findByDisplayValue(kind === 'codex' ? 'fixture-key' : 'Demo');
    fill('ai_providers.prefix_label', 'my-draft');
    save();
    expect((await screen.findByRole('alert')).textContent).toContain('provider_draft.conflict');
    expect(screen.getByDisplayValue('my-draft')).toBeTruthy();
    expect(providerCredentialsApi.save).not.toHaveBeenCalled();
    expect(providersApi.saveOpenAIProviders).not.toHaveBeenCalled();
    expect(providersApi.updateCodexConfig).not.toHaveBeenCalled();
  }
);

test.each([{ id: 'B' }, { kind: 'codex' as const }, { revision: '' }, { revision: 'v2' }])(
  'rejects mismatched initial detail %o',
  async (mismatch) => {
    vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('openai', mismatch));
    mount('openai');
    expect((await screen.findByRole('alert')).textContent).toContain('provider_draft.conflict');
    expect(button('common.save').hasAttribute('disabled')).toBe(true);
    expect(screen.queryByDisplayValue('Other')).toBeNull();
    expect(providerCredentialsApi.save).not.toHaveBeenCalled();
  }
);

test('a fresh Codex detail supplies the missing revision without using the legacy index patch', async () => {
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([{ ...codex, revision: undefined }]);
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('codex'));
  mount('codex');
  await screen.findByDisplayValue('fixture-key');
  fill('ai_providers.priority_label', '');
  save();
  await screen.findByText('saved');
  expect(providerCredentialsApi.save).toHaveBeenCalledWith(
    expect.objectContaining({ id: target, revision: 'v1' }),
    { priority: 0 },
    connection,
    expect.any(AbortSignal)
  );
  expect(providersApi.updateCodexConfig).not.toHaveBeenCalled();
});

test('a missing ID cannot silently resolve to a different row, and retry uses the same ID', async () => {
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValueOnce([
    { ...codex, credentialId: 'B', apiKey: 'other' },
  ]);
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('codex'));
  mount('codex');
  expect((await screen.findByRole('alert')).textContent).toContain('provider_draft.conflict');
  expect(screen.queryByDisplayValue('other')).toBeNull();
  expect(providerCredentialsApi.get).not.toHaveBeenCalled();
  fireEvent.click(button('provider_draft.retry'));
  await screen.findByDisplayValue('fixture-key');
  expect(vi.mocked(providerCredentialsApi.get).mock.lastCall?.[0]).toBe(target);
});

test('a pending save is canceled on reconnect and cannot replace the next connection draft', async () => {
  const pending = deferred<CredentialDetail>();
  vi.mocked(providerCredentialsApi.get)
    .mockResolvedValueOnce(detail('openai'))
    .mockReturnValueOnce(pending.promise);
  mount('openai');
  await screen.findByDisplayValue('Demo');
  fill('ai_providers.prefix_label', 'old-draft');
  save();
  const signal = vi.mocked(providerCredentialsApi.get).mock.calls[1][2]!;
  expect(signal.aborted).toBe(false);
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    { ...openai, name: 'New connection' },
  ]);
  act(() => useAuthStore.setState({ connectionGeneration: 2 }));
  await screen.findByDisplayValue('New connection');
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve(detail('openai')));
  expect(screen.queryByDisplayValue('old-draft')).toBeNull();
  expect(screen.queryByText('saved')).toBeNull();
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
  expect(Object.keys(useOpenAIEditDraftStore.getState().drafts)).toHaveLength(1);
});

test('a late Codex save cannot refresh or navigate after unmount', async () => {
  const pending = deferred<unknown>();
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('codex'));
  vi.mocked(providerCredentialsApi.save).mockReturnValue(pending.promise);
  const view = mount('codex');
  await screen.findByDisplayValue('fixture-key');
  fill('ai_providers.prefix_label', 'changed');
  save();
  await waitFor(() => expect(providerCredentialsApi.save).toHaveBeenCalledOnce());
  const signal = vi.mocked(providerCredentialsApi.save).mock.calls[0][3]!;
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve({}));
  expect(providersApi.getCodexConfigs).toHaveBeenCalledOnce();
});

test('model picker and overlapping layers reuse the first draft and never rebase against new data', async () => {
  const models = vi
    .spyOn(modelsApi, 'fetchModelsViaApiCall')
    .mockResolvedValue([{ name: 'upstream' }]);
  mount('openai');
  await screen.findByDisplayValue('Demo');
  fill('ai_providers.prefix_label', 'edited');
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    { ...openai, name: 'Updated', revision: 'v2' },
  ]);
  const overlay = mount('openai');
  await waitFor(() => expect(screen.getAllByDisplayValue('edited')).toHaveLength(2));
  expect(providersApi.getOpenAIProviders).toHaveBeenCalledOnce();
  overlay.unmount();
  fireEvent.click(button('ai_providers.openai_models_fetch_button'));
  const option = await screen.findByRole('checkbox', { name: 'upstream' });
  fireEvent.click(option);
  await act(async () => {
    await i18n.changeLanguage('ru');
  });
  expect((screen.getByRole('checkbox', { name: 'upstream' }) as HTMLInputElement).checked).toBe(
    true
  );
  expect(models).toHaveBeenCalledOnce();
  fireEvent.click(button('ai_providers.openai_models_fetch_apply'));
  await screen.findByDisplayValue('edited');
  expect(screen.getByDisplayValue('upstream')).toBeTruthy();
  expect(providerCredentialsApi.get).toHaveBeenCalledOnce();
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('openai', { revision: 'v2' }));
  save();
  await screen.findByRole('alert');
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('edited')).toBeTruthy();
});

test('a channel-only edit does not send child keys or models and does not preview the parent', async () => {
  const entry = {
    apiKey: 'fixture-child',
    credentialId: 'child',
    revision: 'key-v1',
    weight: 3,
    channelName: 'Child',
  };
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    { ...openai, apiKeyEntries: [entry], models: [{ name: 'model' }] },
  ]);
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(
    detail('openai', { is_parent: true, keys: [{ id: 'child', name: 'Child', disabled: false }] })
  );
  mount('openai');
  await screen.findByDisplayValue('Demo');
  expect(screen.getAllByText('tier_preview.title')).toHaveLength(1);
  fireEvent.click(screen.getByText(/tier_policy.title · Child/));
  fireEvent.click(screen.getByText('tier_preview.title'));
  await screen.findByLabelText('tier_preview.model');
  fill('tier_preview.model', 'model');
  fireEvent.click(button('tier_preview.action'));
  await screen.findByText('tier_preview.outbound');
  expect(vi.mocked(apiClient.postAtConnection).mock.calls[0][2]).toEqual({
    config_id: 'child',
    model: 'model',
  });
  fill('ai_providers.openai_add_modal_name_label', 'Renamed');
  save();
  await screen.findByText('saved');
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toEqual({ name: 'Renamed' });
});

test('new Codex credentials on a managed server use create without loading or replacing the provider list first', async () => {
  mount('codex', undefined, 'new');
  await screen.findByLabelText('ai_providers.codex_add_modal_key_label');
  expect(providersApi.getCodexConfigs).not.toHaveBeenCalled();
  fill('ai_providers.codex_add_modal_key_label', 'fixture-new');
  fill('ai_providers.codex_add_modal_url_label', endpoint);
  save();
  await screen.findByText('saved');
  expect(providerCredentialsApi.create).toHaveBeenCalledWith(
    'codex',
    { 'api-key': 'fixture-new', 'base-url': endpoint },
    connection,
    expect.any(AbortSignal)
  );
  expect(providersApi.saveCodexConfigs).not.toHaveBeenCalled();
});

test('all draft messages exist in all four locales', () => {
  for (const bundle of [en, ru, tw]) {
    expect(Object.keys(bundle.provider_draft)).toEqual(Object.keys(cn.provider_draft));
    expect(Object.values(bundle.provider_draft).every((label) => label.trim().length > 0)).toBe(
      true
    );
  }
});

test.each(['current', 'stale', 'different-parent'] as const)(
  'one child key edit checks its own ID, parent and revision (%s)',
  async (outcome) => {
    const keys = ['first', 'second'].map((id) => ({ id, name: id, disabled: false }));
    vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
      {
        ...openai,
        apiKeyEntries: keys.map(({ id }) => ({
          apiKey: 'fixture-' + id,
          credentialId: id,
          revision: 'original-' + id,
          weight: 3,
          management: { 'connection-pool': { enabled: true }, priority: 0 },
        })),
      },
    ]);
    vi.mocked(providerCredentialsApi.get).mockImplementation(async (id) =>
      id === target
        ? detail('openai', { is_parent: true, keys })
        : detail('openai', {
            id,
            parent_id: outcome === 'different-parent' ? 'other' : target,
            revision: outcome === 'stale' ? 'newer' : 'original-' + id,
          })
    );
    mount('openai');
    await screen.findByDisplayValue('Demo');
    fill('ai_providers.weight_label 2', '0');
    save();
    if (outcome === 'current') {
      await screen.findByText('saved');
      expect(providerCredentialsApi.save).toHaveBeenCalledOnce();
      expect(providerCredentialsApi.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'second',
          parent_id: target,
          revision: 'original-second',
        }),
        { weight: 0 },
        connection,
        expect.any(AbortSignal)
      );
    } else {
      await screen.findByRole('alert');
      expect(providerCredentialsApi.save).not.toHaveBeenCalled();
      expect((screen.getByLabelText('ai_providers.weight_label 2') as HTMLInputElement).value).toBe(
        '0'
      );
    }
    expect(providersApi.saveOpenAIProviders).not.toHaveBeenCalled();
  }
);

test('when config has no revisions, reload the same ID before binding its revision to the draft', async () => {
  useConfigStore.setState({ config: null });
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue([
    { ...codex, apiKey: 'cached', revision: undefined },
  ]);
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('codex'));
  mount('codex', '');
  await screen.findByDisplayValue('fixture-key');
  expect(screen.queryByDisplayValue('cached')).toBeNull();
  expect(providersApi.getCodexConfigs).toHaveBeenCalledWith(expect.any(AbortSignal), connection);
});

test('changing a managed tier sends no key or unrelated model fields', async () => {
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(detail('codex'));
  mount('codex');
  await screen.findByDisplayValue('fixture-key');
  fireEvent.click(button('tier_policy.title'));
  fireEvent.click(screen.getByRole('option', { name: 'tier_policy.force-fast' }));
  save();
  await screen.findByText('saved');
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toEqual({
    'service-tier-policy': 'force-fast',
  });
});

test('a hidden credential conflict explains the YAML recovery path and preserves the draft', async () => {
  vi.mocked(providerCredentialsApi.save).mockRejectedValueOnce(
    Object.assign(new Error('inactive_credential_conflict'), {
      status: 400,
      data: { code: 'inactive_credential_conflict' },
    })
  );
  mount('openai');
  await screen.findByDisplayValue('Demo');
  fill('ai_providers.prefix_label', 'edited');
  save();
  expect((await screen.findByRole('alert')).textContent).toContain(
    'provider_draft.inactive_conflict'
  );
  expect(screen.getByDisplayValue('edited')).toBeTruthy();
  expect(providerCredentialsApi.save).toHaveBeenCalledOnce();
});

test('a rejected managed patch retains the pending edit and retry uses the original baseline', async () => {
  vi.mocked(providerCredentialsApi.save).mockRejectedValueOnce(
    Object.assign(new Error('changed'), { status: 409 })
  );
  mount('openai');
  await screen.findByDisplayValue('Demo');
  fill('ai_providers.prefix_label', 'edited');
  save();
  expect((await screen.findByRole('alert')).textContent).toContain('provider_draft.conflict');
  expect(screen.getByDisplayValue('edited')).toBeTruthy();
  save();
  await screen.findByText('saved');
  const writes = vi.mocked(providerCredentialsApi.save).mock.calls;
  expect(writes.map(([detail, patch]) => [detail.id, detail.revision, patch])).toEqual([
    [target, 'v1', { prefix: 'edited' }],
    [target, 'v1', { prefix: 'edited' }],
  ]);
});

test('managed model changes preserve extensions, input modalities and the public alias', async () => {
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    {
      ...openai,
      models: [
        {
          name: 'upstream',
          alias: 'public',
          displayName: 'old',
          inputModalities: ['text', 'image'],
          maxContextLength: 1024,
          'force-mapping': true,
          future: { keep: true },
        },
      ],
    },
  ]);
  mount('openai');
  await screen.findByDisplayValue('upstream');
  await openModelSettings();
  await screen.findByDisplayValue('old');
  fill('common.model_display_name_label 1', 'New name');
  save();
  await screen.findByText('saved');
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toEqual({
    models: [
      {
        name: 'upstream',
        alias: 'public',
        'display-name': 'New name',
        'input-modalities': ['text', 'image'],
        'max-context-length': 1024,
        'force-mapping': true,
        future: { keep: true },
      },
    ],
  });
});

test('managed OpenAI parent never accepts reordered or missing child IDs from a mismatched detail', async () => {
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    { ...openai, apiKeyEntries: [{ apiKey: 'fixture-child', credentialId: 'original' }] },
  ]);
  vi.mocked(providerCredentialsApi.get).mockResolvedValue(
    detail('openai', {
      is_parent: true,
      keys: [{ id: 'replacement', name: 'Key', disabled: false }],
    })
  );
  mount('openai');
  expect((await screen.findByRole('alert')).textContent).toContain('provider_draft.conflict');
  expect(button('common.save').hasAttribute('disabled')).toBe(true);
});

test('editing a standalone provider and adding a key never submits an empty sibling', async () => {
  mount('openai');
  await screen.findByDisplayValue('Demo');
  fireEvent.click(button('ai_providers.openai_keys_add_btn'));
  fill('common.api_key 1', 'new-fixture');
  save();
  await screen.findByText('saved');
  expect(vi.mocked(providerCredentialsApi.save).mock.calls[0][1]).toEqual({
    'api-key-entries': [{ 'api-key': 'new-fixture' }],
  });
});

test.each(['changed target', 'changed sibling'])(
  'legacy safe replacement with %s',
  async (mode) => {
    useConfigStore.setState({ config: null });
    const legacy = { apiKey: 'old-fixture', baseUrl: endpoint, priority: 2 };
    const sibling = { apiKey: 'sibling', baseUrl: endpoint, priority: 1 };
    const updated = { ...sibling, priority: 5 };
    vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValueOnce([legacy, sibling]);
    vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValueOnce(
      providerResponse(mode === 'changed target' ? [sibling, legacy] : [legacy, updated], {})
    );
    mount('codex', '');
    await screen.findByDisplayValue('old-fixture');
    fill('ai_providers.priority_label', '7');
    save();
    if (mode === 'changed target') {
      await screen.findByRole('alert');
      expect(providersApi.saveCodexConfigs).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue('7')).toBeTruthy();
    } else {
      await screen.findByText('saved');
      expect(vi.mocked(providersApi.saveCodexConfigs).mock.calls[0][0]).toEqual([
        expect.objectContaining({ ...legacy, priority: 7 }),
        expect.objectContaining(updated),
      ]);
    }
    expect(providerCredentialsApi.save).not.toHaveBeenCalled();
  }
);

test('OpenAI model discovery preserves unfinished and duplicate aliases until save', async () => {
  vi.mocked(providersApi.getOpenAIProviders).mockResolvedValue([
    {
      ...openai,
      models: [
        { name: 'same', alias: 'first' },
        { name: 'same', alias: 'second' },
      ],
    },
  ]);
  vi.spyOn(modelsApi, 'fetchModelsViaApiCall').mockResolvedValue([{ name: 'new-model' }]);
  const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
  mount('openai');
  await screen.findByDisplayValue('first');
  fireEvent.click(button('ai_providers.openai_models_add_btn'));
  fill('model_row.alias 3', 'pending');
  fireEvent.click(button('ai_providers.openai_models_fetch_button'));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'new-model' }));
  fireEvent.click(button('ai_providers.openai_models_fetch_apply'));
  await screen.findByDisplayValue('new-model');
  expect(screen.getByDisplayValue('first')).toBeTruthy();
  expect(screen.getByDisplayValue('second')).toBeTruthy();
  expect(screen.getByDisplayValue('pending')).toBeTruthy();
  save();
  expect(notify).toHaveBeenCalledWith('notification.openai_model_name_required', 'error');
  expect(providerCredentialsApi.save).not.toHaveBeenCalled();
});

test('an unconfirmed create keeps the draft and cannot be replayed by clicking save again', async () => {
  const create = vi
    .mocked(providerCredentialsApi.create)
    .mockRejectedValueOnce(Object.assign(new Error('lost'), { name: 'ApiError' }));
  mount('codex', undefined, 'new');
  await screen.findByLabelText('ai_providers.codex_add_modal_key_label');
  fill('ai_providers.codex_add_modal_key_label', 'fixture-new');
  fill('ai_providers.codex_add_modal_url_label', endpoint);
  save();
  expect((await screen.findByRole('alert')).textContent).toContain('provider_draft.uncertain');
  expect(screen.getByDisplayValue('fixture-new')).toBeTruthy();
  await act(async () => save());
  expect(create).toHaveBeenCalledOnce();
  expect(providersApi.saveCodexConfigs).not.toHaveBeenCalled();
  expect(screen.queryByText('saved')).toBeNull();
});
