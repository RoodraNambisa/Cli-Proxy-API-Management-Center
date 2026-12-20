import { useAuthStore } from '@/stores/useAuthStore';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { afterEach, expect, test, vi } from 'vitest';
import { createInstance } from 'i18next';
import { modelsApi } from '@/services/api';
import { AiProvidersClaudeModelsPage } from '@/pages/AiProvidersClaudeModelsPage';
import { AiProvidersOpenAIModelsPage } from '@/pages/AiProvidersOpenAIModelsPage';
import type { ModelInfo } from '@/utils/models';

const i18n = createInstance();
await i18n.init({ lng: 'en', resources: { en: { translation: {} }, ru: { translation: {} } } });
afterEach(() => vi.restoreAllMocks());
function page(baseUrl: string, disabled = false, provider = 'claude', invalidIndex = false) {
  const form = { baseUrl, apiKey: 'fixture', headers: [], apiKeyEntries: [{ apiKey: 'fixture' }] };
  const outlet = {
    form,
    loading: false,
    invalidIndex,
    saving: false,
    disableControls: disabled,
    mergeDiscoveredModels: vi.fn(),
  };
  return (
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={outlet} />}>
            <Route
              index
              element={
                provider === 'claude' ? (
                  <AiProvidersClaudeModelsPage />
                ) : (
                  <AiProvidersOpenAIModelsPage />
                )
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nextProvider>
  );
}

test('a late catalog cannot replace a new endpoint or clear its selection', async () => {
  let finish!: (models: ModelInfo[]) => void;
  const pending = new Promise<ModelInfo[]>((resolve) => {
    finish = resolve;
  });
  const fetch = vi
    .spyOn(modelsApi, 'fetchClaudeModelsViaApiCall')
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce([{ name: 'current' }]);
  const view = render(page('https://one.invalid'));
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  view.rerender(page('https://two.invalid'));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'current' }));
  await act(async () => finish([{ name: 'old' }]));
  expect(screen.queryByRole('checkbox', { name: 'old' })).toBeNull();
  expect((screen.getByRole('checkbox', { name: 'current' }) as HTMLInputElement).checked).toBe(
    true
  );
  await act(async () => {
    await i18n.changeLanguage('ru');
  });
  expect((screen.getByRole('checkbox', { name: 'current' }) as HTMLInputElement).checked).toBe(
    true
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('disconnected and invalid channels never start auto discovery', async () => {
  const fetch = vi.spyOn(modelsApi, 'fetchClaudeModelsViaApiCall').mockResolvedValue([]);
  await act(async () => {
    render(page('https://one.invalid', true));
  });
  expect(fetch).not.toHaveBeenCalled();
});

test('a failed initial request after unmount must not start an unauthenticated fallback', async () => {
  let reject!: (reason: Error) => void;
  const fetch = vi
    .spyOn(modelsApi, 'fetchModelsViaApiCall')
    .mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    )
    .mockResolvedValue([]);
  const view = render(
    <StrictMode>{page('https://example.invalid/models', false, 'openai')}</StrictMode>
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(screen.getByDisplayValue('https://example.invalid/models')).toBeTruthy();
  view.unmount();
  await act(async () => reject(new Error('unavailable')));
  expect(fetch).toHaveBeenCalledOnce();
});

test('invalid index and credential switches cannot dispatch or reuse an old catalog', async () => {
  const fetch = vi
    .spyOn(modelsApi, 'fetchClaudeModelsViaApiCall')
    .mockResolvedValue([{ name: 'private-catalog' }]);
  const previous = useAuthStore.getState().connectionGeneration;
  const view = render(page('https://one.invalid', false, 'claude', true));
  expect(fetch).not.toHaveBeenCalled();
  view.rerender(page('https://one.invalid'));
  expect(await screen.findByRole('checkbox', { name: 'private-catalog' })).toBeTruthy();
  try {
    act(() => useAuthStore.setState({ connectionGeneration: previous + 1 }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  } finally {
    view.unmount();
    useAuthStore.setState({ connectionGeneration: previous });
  }
});
test('an error never includes the configured key echoed by the provider', async () => {
  vi.spyOn(modelsApi, 'fetchClaudeModelsViaApiCall').mockRejectedValue(
    new Error('401 invalid key fixture')
  );
  render(page('https://one.invalid'));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('401');
  expect(alert.textContent).not.toContain('fixture');
});
