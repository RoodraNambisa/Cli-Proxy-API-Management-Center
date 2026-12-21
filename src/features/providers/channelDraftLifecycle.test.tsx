import { providerResponse } from '../../../tests/providerListFixture';
import type { ClaudeEditOutletContext } from '@/features/providers/drafts/editorContext';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AiProvidersClaudeEditLayout } from '@/pages/AiProvidersClaudeEditLayout';
import { AiProvidersVertexEditPage } from '@/pages/AiProvidersVertexEditPage';
import { AiProvidersGeminiEditPage } from '@/pages/AiProvidersGeminiEditPage';
import { nativeKeyChanges } from './editorChanges';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { providersApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { configApi } from '@/services/api/config';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useClaudeEditDraftStore } from '@/features/providers/drafts/useClaudeEditDraftStore';

vi.mock('@/hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ allowNextNavigation: vi.fn() }),
}));

const i18n = createInstance();
const auth = useAuthStore.getState();
const config = useConfigStore.getState();
const drafts = useClaudeEditDraftStore.getState();

function ClaudeDraft() {
  const { loading, form, setForm, handleSave } = useOutletContext<ClaudeEditOutletContext>();
  if (loading) return <div>loading</div>;
  return (
    <>
      <input
        value={form.apiKey}
        onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
      />
      <button onClick={handleSave}>common.save</button>
    </>
  );
}

function mount(kind: 'claude' | 'vertex' | 'gemini' | 'interactions', credentialId?: string) {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[{ pathname: '/' + kind + '/0', state: { credentialId } }]}>
        <Routes>
          <Route path="/ai-providers" element={<span>returned</span>} />
          <Route path="/claude/:index" element={<AiProvidersClaudeEditLayout />}>
            <Route index element={<ClaudeDraft />} />
          </Route>
          <Route path="/gemini/:index" element={<AiProvidersGeminiEditPage />} />
          <Route
            path="/interactions/:index"
            element={<AiProvidersGeminiEditPage providerType="interactions" />}
          />
          <Route path="/vertex/:index" element={<AiProvidersVertexEditPage />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>
  );
}

beforeEach(async () => {
  if (!i18n.isInitialized) {
    await i18n.init({ lng: 'en', resources: { en: { translation: {} }, ru: { translation: {} } } });
  }
  await i18n.changeLanguage('en');
  vi.spyOn(useNotificationStore.getState(), 'showNotification').mockImplementation(() => {});
  useAuthStore.setState({ connectionStatus: 'connected' });
  useConfigStore.setState({ config: null, cache: new Map() });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  apiClient.setConfig({
    apiBase: auth.apiBase,
    managementAccessPath: auth.managementAccessPath,
    managementKey: auth.managementKey,
  });
  useAuthStore.setState(auth);
  useConfigStore.setState(config);
  useClaudeEditDraftStore.setState(drafts);
});

test('a cold Claude editor waits for its own result before initializing the shared draft', async () => {
  vi.spyOn(configApi, 'getConfig').mockResolvedValue({
    claudeApiKeys: [{ apiKey: 'current', credentialId: 'c-1', revision: 'rev-1' }],
  });
  const update = vi.spyOn(providersApi, 'updateClaudeConfig').mockResolvedValue({});
  mount('claude');
  fireEvent.change(await screen.findByDisplayValue('current'), { target: { value: 'editing' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('returned');
  expect(update).toHaveBeenCalledWith(
    0,
    expect.objectContaining({ apiKey: 'editing', credentialId: 'c-1', revision: 'rev-1' }),
    expect.objectContaining({ connection: expect.any(Object), signal: expect.any(AbortSignal) })
  );
});

test('a language switch leaves unsaved Vertex fields and the original baseline intact', async () => {
  vi.spyOn(configApi, 'getConfig').mockResolvedValue({});
  const load = vi
    .spyOn(providersApi, 'getVertexConfigs')
    .mockResolvedValue([{ apiKey: 'original', credentialId: 'v-1', revision: 'rev-2' }]);
  const update = vi.spyOn(providersApi, 'updateVertexConfig').mockResolvedValue({});
  mount('vertex');
  fireEvent.change(await screen.findByDisplayValue('original'), { target: { value: 'editing' } });
  await act(() => i18n.changeLanguage('ru').then(() => undefined));
  expect(screen.getByDisplayValue('editing')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('returned');
  expect(update).toHaveBeenCalledWith(
    0,
    expect.objectContaining({ apiKey: 'editing', credentialId: 'v-1', revision: 'rev-2' }),
    expect.objectContaining({ connection: expect.any(Object), signal: expect.any(AbortSignal) })
  );
});

test.each([
  ['claude', 'getClaudeConfigs'],
  ['vertex', 'getVertexConfigs'],
  ['gemini', 'getGeminiKeys'],
  ['interactions', 'getInteractionsKeys'],
] as const)('%s retains the selected credential after a list reorder', async (kind, read) => {
  const target = { credentialId: 'original', revision: 'rev', apiKey: 'picked' };
  const rows = [{ credentialId: 'different', revision: 'v2', apiKey: 'other' }, target];
  const rest = {
    raw: { 'api-credential-management-supported': true },
    claudeApiKeys: rows,
    geminiApiKeys: rows,
  };
  useConfigStore.setState({ config: rest });
  vi.spyOn(configApi, 'getConfig').mockResolvedValue(rest);
  vi.spyOn(providersApi, read).mockResolvedValue(rows);
  vi.spyOn(providerCredentialsApi, 'get').mockResolvedValue({
    id: 'original',
    revision: 'rev',
    kind,
    values: {},
  });
  const save = vi.spyOn(providerCredentialsApi, 'save').mockResolvedValue({});
  mount(kind, 'original');
  const key = await screen.findByDisplayValue('picked');
  expect(screen.queryByDisplayValue('other')).toBeNull();
  fireEvent.change(key, { target: { value: 'edited' } });
  await act(() => i18n.changeLanguage('ru').then(() => undefined));
  expect(screen.getByDisplayValue('edited')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('returned');
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'original', revision: 'rev', kind }),
    { 'api-key': 'edited' },
    expect.any(Object),
    expect.any(AbortSignal)
  );
});

test.each(['claude', 'vertex', 'gemini', 'interactions'] as const)(
  'rejects an ambiguous %s route instead of opening the row at that index',
  async (kind) => {
    const keys = [
      { apiKey: 'first', credentialId: 'dup', revision: '1' },
      { apiKey: 'second', credentialId: 'dup', revision: '2' },
    ];
    const get = vi.spyOn(providerCredentialsApi, 'get');
    const read = {
      claude: 'getClaudeConfigs',
      vertex: 'getVertexConfigs',
      gemini: 'getGeminiKeys',
      interactions: 'getInteractionsKeys',
    } as const;
    vi.spyOn(providersApi, read[kind]).mockResolvedValue(keys);
    mount(kind, 'dup');
    await waitFor(() =>
      expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
        'provider_draft.conflict',
        'error'
      )
    );
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue('first')).toBeNull();
    expect(screen.queryByDisplayValue('second')).toBeNull();
  }
);

test('a legacy save re-reads sibling rows, checks the old selection and submits once', async () => {
  const target = { apiKey: 'first' };
  const get = vi
    .spyOn(configApi, 'getConfig')
    .mockResolvedValueOnce({ claudeApiKeys: [target, { apiKey: 'other' }] });
  const latest = vi
    .spyOn(apiClient, 'requestRawAtConnection')
    .mockResolvedValue(
      providerResponse(
        { 'claude-api-key': [{ 'api-key': 'first' }, { 'api-key': 'other', priority: 44 }] },
        { etag: '"before"' }
      )
    );
  const replace = vi.spyOn(providersApi, 'saveClaudeConfigs').mockResolvedValue({});
  mount('claude');
  fireEvent.change(await screen.findByDisplayValue('first'), { target: { value: 'edited' } });
  const button = screen.getByRole('button', { name: 'common.save' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('returned');
  expect(get).toHaveBeenCalledTimes(1);
  expect(latest).toHaveBeenCalledOnce();
  expect(latest.mock.calls[0][1].url).toBe('/claude-api-key');
  expect(replace.mock.calls[0][1]?.guard?.snapshot.etag).toBe('"before"');
  expect(replace).toHaveBeenCalledOnce();
  expect(replace.mock.calls[0][0]).toEqual([
    expect.objectContaining({ apiKey: 'edited' }),
    expect.objectContaining({ apiKey: 'other', priority: 44 }),
  ]);
});

test('a changed legacy target aborts the write without losing the draft', async () => {
  vi.spyOn(configApi, 'getConfig').mockResolvedValueOnce({ claudeApiKeys: [{ apiKey: 'first' }] });
  vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValue(
    providerResponse([{ 'api-key': 'another' }], {})
  );
  const replace = vi.spyOn(providersApi, 'saveClaudeConfigs').mockResolvedValue({});
  mount('claude');
  fireEvent.change(await screen.findByDisplayValue('first'), { target: { value: 'edited' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      'provider_draft.conflict',
      'error'
    )
  );
  expect(screen.getByDisplayValue('edited')).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();
});

test('after switching servers a stale save cannot modify the next draft or navigate away', async () => {
  vi.spyOn(configApi, 'getConfig')
    .mockResolvedValueOnce({ claudeApiKeys: [{ apiKey: 'old' }] })
    .mockResolvedValue({ claudeApiKeys: [{ apiKey: 'new' }] });
  let finish!: () => void;
  const checking = vi.spyOn(apiClient, 'requestRawAtConnection').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(providerResponse([{ 'api-key': 'old' }], {}));
      })
  );
  const replace = vi.spyOn(providersApi, 'saveClaudeConfigs').mockResolvedValue({});
  mount('claude');
  fireEvent.change(await screen.findByDisplayValue('old'), { target: { value: 'edit' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(checking).toHaveBeenCalledOnce());
  await act(async () => {
    await useAuthStore
      .getState()
      .login({ apiBase: 'https://other.invalid', managementKey: 'fake', rememberPassword: false });
  });
  await screen.findByDisplayValue('new');
  await act(async () => {
    finish();
  });
  expect(screen.getByDisplayValue('new')).toBeTruthy();
  expect(screen.queryByText('returned')).toBeNull();
  expect(replace).not.toHaveBeenCalled();
});

test('a key edit preserves unrelated model settings and explicit clears use wire names', () => {
  const before = {
    apiKey: 'key',
    baseUrl: 'https://local.invalid',
    models: [{ name: 'a' }],
    priority: 1,
    cloak: { mode: 'auto', strictMode: false },
  };
  expect(
    nativeKeyChanges(before, { ...before, apiKey: 'only', models: [{ name: 'a', alias: 'a' }] })
      .values
  ).toEqual({ 'api-key': 'only' });
  expect(
    nativeKeyChanges(before, {
      ...before,
      baseUrl: undefined,
      cloak: undefined,
      priority: undefined,
    }).values
  ).toEqual({ 'base-url': '', cloak: null, priority: 0 });
});
