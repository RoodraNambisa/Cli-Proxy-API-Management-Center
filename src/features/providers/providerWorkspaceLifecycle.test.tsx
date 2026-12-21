import { providerResponse } from '../../../tests/providerListFixture';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  PAGE_TRANSITION_LAYER_CONTEXT_VALUES,
  PageTransitionLayerContext,
  type LayerStatus,
} from '@/components/common/PageTransitionLayer';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import en from '@/i18n/locales/en.json';
import { AiProvidersPage } from '@/pages/AiProvidersPage';
import { providersApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore, useNotificationStore, useUsageStatsStore } from '@/stores';
import type { ProviderKeyConfig } from '@/types';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { type CredentialDetail } from '@/types/providerCredential';

const i18n = createInstance();
const channel: ProviderKeyConfig = {
  apiKey: 'fixture',
  channelName: 'Alpha',
  management: { 'channel-name': 'Alpha' },
  models: [{ name: 'upstream', alias: 'route' }],
};
const toggle = () => screen.getByRole('checkbox', { name: 'Enabled Alpha' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
});

beforeEach(() => {
  useAuthStore.setState({ connectionStatus: 'connected' });
  useConfigStore.setState({ config: null, cache: new Map(), loading: false });
  useNotificationStore.getState().hideConfirmation();
  vi.spyOn(useNotificationStore.getState(), 'showNotification').mockImplementation(() => {});
  vi.spyOn(useUsageStatsStore.getState(), 'loadUsageAuths').mockResolvedValue([]);
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue({
    apiBase: 'https://fixture.invalid',
    managementKey: '',
    timeout: 1000,
  });
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
  vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValue(
    providerResponse(
      [{ 'api-key': channel.apiKey, 'channel-name': channel.channelName, models: channel.models }],
      {}
    )
  );
  vi.spyOn(apiClient, 'putAtConnection').mockRejectedValue(new Error('Unexpected write'));
  vi.spyOn(apiClient, 'deleteAtConnection').mockRejectedValue(new Error('Unexpected deletion'));
  vi.spyOn(providersApi, 'getCodexConfigs').mockResolvedValue([channel]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function workspace(layer: LayerStatus = 'current', search = '?provider=codex') {
  return (
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/ai-providers' + search]}>
        <PageTransitionLayerContext.Provider value={PAGE_TRANSITION_LAYER_CONTEXT_VALUES[layer]}>
          <header className="main-header" />
          <main className="content">
            <AiProvidersPage />
          </main>
        </PageTransitionLayerContext.Provider>
      </MemoryRouter>
    </I18nextProvider>
  );
}

it('focuses the Codex section once after a deep link finishes loading', async () => {
  const pending = deferred<ProviderKeyConfig[]>();
  vi.mocked(providersApi.getCodexConfigs).mockReturnValueOnce(pending.promise);
  render(workspace('current', '?provider=codex&section=image-generation'));
  const region = screen.getByRole('region', { name: en.ai_providers.codex_title });
  const scroll = vi.spyOn(region, 'scrollIntoView');
  expect(scroll).not.toHaveBeenCalled();
  await act(async () => pending.resolve([channel]));
  await waitFor(() => expect(region.contains(document.activeElement)).toBe(true));
  expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
  const search = screen.getByRole('searchbox', { name: en.provider_workspace.search });
  search.focus();
  await act(async () => triggerHeaderRefresh());
  expect(scroll).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(search);
});

it('keeps the focused toolbar mounted and scrolls the correct container when the view changes', async () => {
  const { container, rerender, unmount } = render(workspace());
  await screen.findByText('Alpha');
  const scroller = screen.getByRole('main');
  const header = screen.getByRole('banner');
  const anchor = container.querySelector<HTMLElement>('[style*="--filter-offset"]')!;
  const search = screen.getByRole('searchbox', { name: en.provider_workspace.search });
  vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 64));
  const bounds = vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -36));
  vi.stubGlobal('innerWidth', 769);
  scroller.scrollTop = 400;
  search.focus();
  fireEvent.scroll(scroller);
  expect(anchor.style.getPropertyValue('--filter-offset')).toBe('100px');
  fireEvent.change(search, { target: { value: 'route' } });
  expect(scroller.scrollTop).toBe(300);
  expect(document.activeElement).toBe(search);
  expect(screen.getByText('Alpha')).toBeTruthy();

  vi.stubGlobal('innerWidth', 768);
  vi.stubGlobal('scrollY', 80);
  const scroll = vi.spyOn(window, 'scrollTo');
  bounds.mockReturnValue(new DOMRect(0, 14));
  fireEvent.resize(window);
  fireEvent.click(screen.getByRole('button', { name: 'All 1' }));
  expect(scroll).toHaveBeenCalledWith({ top: 30 });
  expect(scroller.scrollTop).toBe(300);
  expect(screen.getByRole('searchbox', { name: en.provider_workspace.search })).toBe(search);

  rerender(workspace('stacked'));
  expect(anchor.style.getPropertyValue('--filter-offset')).toBe('');
  bounds.mockClear();
  fireEvent.scroll(window);
  fireEvent.scroll(scroller);
  fireEvent.resize(window);
  expect(bounds).not.toHaveBeenCalled();
  rerender(workspace());
  expect(anchor.style.getPropertyValue('--filter-offset')).toBe('50px');
  unmount();
  expect(anchor.style.getPropertyValue('--filter-offset')).toBe('');
});

it('drops a vanished alias from active filters while keeping the selected family', async () => {
  render(workspace());
  await screen.findByText('Alpha');
  fireEvent.click(screen.getByRole('button', { name: en.provider_workspace.models }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'route' }));
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([
    { ...channel, channelName: 'Updated', models: [{ name: 'upstream' }] },
  ]);
  await act(async () => triggerHeaderRefresh());
  expect(screen.getByText('Updated')).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: 'route' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Codex 1' }).getAttribute('aria-pressed')).toBe('true');
});

it('coalesces refreshes during a switch and reads the saved list only after the write settles', async () => {
  const write = deferred<unknown>();
  const save = vi.spyOn(providersApi, 'saveCodexConfigs').mockReturnValue(write.promise);
  render(workspace());
  await screen.findByText('Alpha');
  fireEvent.click(toggle());
  await act(async () => {
    await triggerHeaderRefresh();
    await triggerHeaderRefresh();
  });
  expect(providersApi.getCodexConfigs).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledOnce();
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual([channel]);
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([{ ...channel, channelName: 'Saved' }]);
  await act(async () => write.resolve({}));
  expect(screen.getByText('Saved')).toBeTruthy();
  expect(providersApi.getCodexConfigs).toHaveBeenCalledTimes(2);
});

it('retires pending writes and their queued refresh when the page becomes inactive', async () => {
  const write = deferred<unknown>();
  const save = vi.spyOn(providersApi, 'saveCodexConfigs').mockReturnValue(write.promise);
  const { rerender } = render(workspace());
  await screen.findByText('Alpha');
  fireEvent.click(toggle());
  await act(async () => triggerHeaderRefresh());
  rerender(workspace('exiting'));
  expect(save.mock.calls[0][1]?.signal.aborted).toBe(true);
  await act(async () => write.resolve({}));
  expect(providersApi.getCodexConfigs).toHaveBeenCalledOnce();
  expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual([channel]);
  rerender(workspace());
  await waitFor(() => expect((toggle() as HTMLInputElement).disabled).toBe(false));
  expect(providersApi.getCodexConfigs).toHaveBeenCalledTimes(2);
  expect((toggle() as HTMLInputElement).checked).toBe(true);
});

it('ignores a late config fallback when a newer refresh has already populated the list', async () => {
  const fallback = deferred<unknown>();
  vi.mocked(providersApi.getCodexConfigs).mockRejectedValueOnce(new Error('Legacy endpoint'));
  const read = vi
    .mocked(apiClient.getAtConnection)
    .mockImplementation(async (_, path) => (path === '/config' ? fallback.promise : {}));
  render(workspace());
  await waitFor(() => expect(read.mock.calls.some(([, path]) => path === '/config')).toBe(true));
  const request = read.mock.calls.find(([, path]) => path === '/config')!;
  await act(async () => triggerHeaderRefresh());
  expect(request[2]?.signal?.aborted).toBe(true);
  expect(screen.getByText('Alpha')).toBeTruthy();
  await act(async () => fallback.resolve({ 'codex-api-key': [] }));
  expect(useConfigStore.getState().config?.codexApiKeys).toEqual([channel]);
  expect(screen.getByText('Alpha')).toBeTruthy();
});

it('preserves an editor update published while the page is reading that family', async () => {
  const pending = deferred<ProviderKeyConfig[]>();
  vi.mocked(providersApi.getCodexConfigs).mockReturnValueOnce(pending.promise);
  render(workspace());
  const newer = [{ ...channel, channelName: 'Edited' }];
  act(() => useConfigStore.getState().updateConfigValue('codex-api-key', newer));
  expect(screen.queryByText('Edited')).toBeNull();
  await act(async () => pending.resolve([channel]));
  expect(screen.getByText('Edited')).toBeTruthy();
  expect(useConfigStore.getState().config?.codexApiKeys).toBe(newer);
});

it('skips the old deletion prompt if a refresh was queued while resolving the revision', async () => {
  const pending = deferred<CredentialDetail>();
  const get = vi.spyOn(providerCredentialsApi, 'get').mockReturnValue(pending.promise);
  vi.mocked(providersApi.getCodexConfigs).mockResolvedValue([{ ...channel, credentialId: 'id' }]);
  render(workspace());
  await screen.findByText('Alpha');
  fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }));
  expect(get).toHaveBeenCalledOnce();
  await act(async () => triggerHeaderRefresh());
  await act(async () => pending.resolve({ id: 'id', kind: 'codex', revision: '1', values: {} }));
  expect(providersApi.getCodexConfigs).toHaveBeenCalledTimes(2);
  expect(useNotificationStore.getState().confirmation.options).toBeNull();
  expect(apiClient.deleteAtConnection).not.toHaveBeenCalled();
});
