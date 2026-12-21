import { mockListPut, rejectedWrite } from './providerListFixture';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { AiProvidersClaudeEditLayout } from '@/pages/AiProvidersClaudeEditLayout';
import { AiProvidersClaudeEditPage } from '@/pages/AiProvidersClaudeEditPage';
import { AiProvidersOpenAIEditLayout } from '@/pages/AiProvidersOpenAIEditLayout';
import { AiProvidersOpenAIEditPage } from '@/pages/AiProvidersOpenAIEditPage';
import { apiClient } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useClaudeEditDraftStore } from '@/features/providers/drafts/useClaudeEditDraftStore';
import { useOpenAIEditDraftStore } from '@/features/providers/drafts/useOpenAIEditDraftStore';
import type { ModelEntry } from '@/components/providers/types';
import { openModelSettings } from './openModelSettings';

const mocks = vi.hoisted(() => ({ t: (key: string) => key, guard: vi.fn(() => ({ allowNextNavigation: vi.fn() })) }));
vi.mock('react-i18next', async (original) => ({ ...(await original<typeof import('react-i18next')>()), useTranslation: () => ({ t: mocks.t }) }));
vi.mock('@/hooks/useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: mocks.guard }));
beforeEach(() => {
  vi.restoreAllMocks(); mocks.guard.mockClear(); localStorage.clear(); sessionStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected' });
  useClaudeEditDraftStore.setState({ drafts: {}, refCounts: {} });
  useOpenAIEditDraftStore.setState({ drafts: {}, refCounts: {} });
});
function DraftViewer() {
  const { form } = useOutletContext<{ form: { modelEntries: ModelEntry[] } }>();
  return <output aria-label="draft-models">{JSON.stringify(form.modelEntries)}</output>;
}
const forms = [{
  key: 'claude', section: 'claude-api-key', layout: <AiProvidersClaudeEditLayout />, page: <AiProvidersClaudeEditPage />,
  credential: { 'api-key': 'fixture', weight: 7 },
}, {
  key: 'openai', section: 'openai-compatibility', layout: <AiProvidersOpenAIEditLayout />, page: <AiProvidersOpenAIEditPage />,
  credential: { name: 'compat', 'api-key-entries': [{ 'api-key': 'fixture', weight: 7 }, { 'api-key': 'other', weight: 4 }] },
}];
const dirty = () => (mocks.guard.mock.lastCall?.[0] as unknown as { shouldBlock: (value: unknown) => boolean }).shouldBlock({ nextLocation: { pathname: '/ai-providers' } });

test.each(forms)('$key retains context capacity drafts across layers, rejection, save and reload', async ({ key, section, layout, page, credential }) => {
  const model = { name: 'upstream', alias: 'local', 'display-name': 'Label', thinking: { levels: [] }, 'force-mapping': true, future: { keep: true } };
  let saved: Array<Record<string, unknown>> = [{ ...credential, 'base-url': 'https://example.invalid', models: [{ ...model, 'max-context-length': 131072 }] }];
  vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async () => ({ [section]: saved }));
  vi.spyOn(useConfigStore.getState(), 'isCacheValid').mockReturnValue(false);
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockImplementation(async () => {
    const config = normalizeConfigResponse({ [section]: saved });
    return key === 'openai' ? config.openaiCompatibility : config.claudeApiKeys;
  });
  const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
  const put = mockListPut(section, () => saved, (rows) => { saved = rows; });
  const mount = (viewer = false) => render(<MemoryRouter initialEntries={[`/ai-providers/${key}/0`]}><Routes>
    <Route path={`/ai-providers/${key}/:index`} element={layout}><Route index element={viewer ? <DraftViewer /> : page} /></Route>
    <Route path="/ai-providers" element={<div>saved</div>} />
  </Routes></MemoryRouter>);
  const first = mount();
  await screen.findByDisplayValue('upstream');
  await openModelSettings();
  const input = await screen.findByRole('spinbutton', { name: 'common.model_context_length_label 1' });
  await waitFor(() => expect((input as HTMLInputElement).value).toBe('131072'));
  expect(dirty()).toBe(false);
  for (const value of ['-1', '1.5', '2147483648']) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    expect(put).not.toHaveBeenCalled();
    expect(dirty()).toBe(true);
  }
  fireEvent.change(input, { target: { value: '1048576' } });
  expect(dirty()).toBe(true);
  const layer = mount(true);
  await waitFor(() => expect(within(layer.container).getByLabelText('draft-models').textContent).toContain('1048576'));
  layer.unmount();
  put.mockRejectedValueOnce(rejectedWrite('save rejected'));
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('save rejected'), 'error'));
  expect(dirty()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(saved[0]).toMatchObject({ ...credential, models: [{ ...model, 'max-context-length': 1048576 }] });
  first.unmount(); const second = mount();
  await screen.findByDisplayValue('upstream');
  await openModelSettings();
  await waitFor(() => expect((screen.getByRole('spinbutton', { name: 'common.model_context_length_label 1' }) as HTMLInputElement).value).toBe('1048576'));
  const reloaded = screen.getByRole('spinbutton', { name: 'common.model_context_length_label 1' });
  expect(dirty()).toBe(false);
  fireEvent.change(reloaded, { target: { value: '' } });
  expect(dirty()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(saved[0].models).toEqual([model]);
  second.unmount(); mount();
  await screen.findByDisplayValue('upstream');
  await openModelSettings();
  const empty = screen.getByRole('spinbutton', { name: 'common.model_context_length_label 1' });
  expect((empty as HTMLInputElement).value).toBe('');
  expect(dirty()).toBe(false);
});
