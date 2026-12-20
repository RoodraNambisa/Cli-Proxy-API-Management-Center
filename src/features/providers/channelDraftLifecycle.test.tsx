import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  AiProvidersClaudeEditLayout,
  type ClaudeEditOutletContext,
} from '@/pages/AiProvidersClaudeEditLayout';
import { AiProvidersVertexEditPage } from '@/pages/AiProvidersVertexEditPage';
import { providersApi } from '@/services/api';
import { configApi } from '@/services/api/config';
import {
  useAuthStore,
  useClaudeEditDraftStore,
  useConfigStore,
  useNotificationStore,
} from '@/stores';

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

function mount(kind: 'claude' | 'vertex') {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/' + kind + '/0']}>
        <Routes>
          <Route path="/ai-providers" element={<span>returned</span>} />
          <Route path="/claude/:index" element={<AiProvidersClaudeEditLayout />}>
            <Route index element={<ClaudeDraft />} />
          </Route>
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
    expect.objectContaining({ apiKey: 'editing', credentialId: 'c-1', revision: 'rev-1' })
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
    expect.objectContaining({ apiKey: 'editing', credentialId: 'v-1', revision: 'rev-2' })
  );
});
