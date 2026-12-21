import { mockListPut, rejectedWrite } from './providerListFixture';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { AiProvidersGeminiEditPage } from '@/pages/AiProvidersGeminiEditPage';
import { AiProvidersVertexEditPage } from '@/pages/AiProvidersVertexEditPage';
import { apiClient } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useAuthStore, useConfigStore } from '@/stores';
import { openModelSettings } from './openModelSettings';

const mocks = vi.hoisted(() => ({ t: (key: string) => key, guard: vi.fn(() => ({ allowNextNavigation: vi.fn() })) }));
vi.mock('react-i18next', async (original) => ({ ...(await original<typeof import('react-i18next')>()), useTranslation: () => ({ t: mocks.t }) }));
vi.mock('@/hooks/useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: mocks.guard }));
beforeEach(() => { vi.restoreAllMocks(); mocks.guard.mockClear(); localStorage.clear(); sessionStorage.clear(); useAuthStore.setState({ connectionStatus: 'connected' }); });
const forms = [
  { section: 'gemini-api-key', element: <AiProvidersGeminiEditPage /> },
  { section: 'interactions-api-key', element: <AiProvidersGeminiEditPage providerType="interactions" /> },
  { section: 'vertex-api-key', element: <AiProvidersVertexEditPage /> },
];
const dirty = () => (mocks.guard.mock.lastCall?.[0] as unknown as { shouldBlock: (value: unknown) => boolean }).shouldBlock({ currentLocation: { pathname: '/edit/0' }, nextLocation: { pathname: '/ai-providers' } });

test.each(forms)('$section validates, saves, reloads and clears capacity with model metadata intact', async ({ section, element }) => {
  const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
  const baseModel = { name: 'gemini-test', alias: 'local', 'display-name': 'Label', 'force-mapping': true, future: { keep: true } };
  let saved: Array<Record<string, unknown>> = [{ 'api-key': 'fixture', 'base-url': 'https://example.invalid', weight: 7, models: [{ ...baseModel, 'max-context-length': 131072 }] }];
  vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async () => ({ [section]: copy(saved) }));
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockImplementation(async () => {
    const config = normalizeConfigResponse({ [section]: saved });
    return section === 'vertex-api-key' ? config.vertexApiKeys : section === 'interactions-api-key' ? config.interactionsApiKeys : config.geminiApiKeys;
  });
  const put = mockListPut(section, () => saved, (rows) => { saved = rows; });
  const patch = vi.spyOn(apiClient, 'patchAtConnection').mockImplementation(async (_connection, _url, body) => {
    const payload = body as { index: number; value: Record<string, unknown> };
    Object.assign(saved[payload.index], copy(payload.value)); return {};
  });
  const writer = section === 'interactions-api-key' ? patch : put;
  const mount = () => render(<MemoryRouter initialEntries={['/edit/0']}><Routes><Route path="/edit/:index" element={element} /><Route path="/ai-providers" element={<div>saved</div>} /></Routes></MemoryRouter>);
  const first = mount();
  await screen.findByDisplayValue('gemini-test');
  await openModelSettings();
  const input = await screen.findByRole('spinbutton', { name: 'common.model_context_length_label 1' });
  await waitFor(() => expect((input as HTMLInputElement).value).toBe('131072'));
  expect(dirty()).toBe(false);
  for (const value of ['-1', '1.5', '2147483648']) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    expect(put).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(dirty()).toBe(true);
  }
  fireEvent.change(input, { target: { value: '1048576' } });
  expect(dirty()).toBe(true);
  writer.mockRejectedValueOnce(rejectedWrite('save rejected'));
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('save rejected');
  expect(dirty()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(saved[0]).toMatchObject({ 'api-key': 'fixture', weight: 7, models: [{ ...baseModel, 'max-context-length': 1048576 }] });
  first.unmount(); const second = mount();
  await screen.findByDisplayValue('gemini-test');
  await openModelSettings();
  await waitFor(() => expect((screen.getByRole('spinbutton', { name: 'common.model_context_length_label 1' }) as HTMLInputElement).value).toBe('1048576'));
  const reloaded = screen.getByRole('spinbutton', { name: 'common.model_context_length_label 1' });
  expect(dirty()).toBe(false);
  fireEvent.change(reloaded, { target: { value: '' } });
  expect(dirty()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(saved[0].models).toEqual([baseModel]);
  second.unmount(); mount();
  await screen.findByDisplayValue('gemini-test');
  await openModelSettings();
  const empty = screen.getByRole('spinbutton', { name: 'common.model_context_length_label 1' });
  expect((empty as HTMLInputElement).value).toBe('');
  expect(dirty()).toBe(false);
});
