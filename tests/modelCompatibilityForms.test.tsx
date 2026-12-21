import { mockListPut, rejectedWrite } from './providerListFixture';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { AiProvidersCodexEditPage } from '@/pages/AiProvidersCodexEditPage';
import { AiProvidersGeminiEditPage } from '@/pages/AiProvidersGeminiEditPage';
import { AiProvidersVertexEditPage } from '@/pages/AiProvidersVertexEditPage';
import { AiProvidersClaudeEditLayout } from '@/pages/AiProvidersClaudeEditLayout';
import { AiProvidersClaudeEditPage } from '@/pages/AiProvidersClaudeEditPage';
import { apiClient } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useClaudeEditDraftStore } from '@/features/providers/drafts/useClaudeEditDraftStore';
import { areModelEntriesEqual } from '@/utils/compare';
import { openModelSettings } from './openModelSettings';

const mocks = vi.hoisted(() => ({ t: (key: string) => key, guard: vi.fn(() => ({ allowNextNavigation: vi.fn() })) }));
vi.mock('react-i18next', async (original) => ({ ...(await original<typeof import('react-i18next')>()), useTranslation: () => ({ t: mocks.t }) }));
vi.mock('@/hooks/useUnsavedChangesGuard', () => ({ useUnsavedChangesGuard: mocks.guard }));
beforeEach(() => {
  vi.restoreAllMocks(); mocks.guard.mockClear(); localStorage.clear(); sessionStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected' });
  useClaudeEditDraftStore.setState({ drafts: {}, refCounts: {} });
});
const forms = [
  { kind: 'codex', section: 'codex-api-key', field: 'codexApiKeys', element: <AiProvidersCodexEditPage /> },
  { kind: 'gemini', section: 'gemini-api-key', field: 'geminiApiKeys', element: <AiProvidersGeminiEditPage /> },
  { kind: 'interactions', section: 'interactions-api-key', field: 'interactionsApiKeys', element: <AiProvidersGeminiEditPage providerType="interactions" /> },
  { kind: 'vertex', section: 'vertex-api-key', field: 'vertexApiKeys', element: <AiProvidersVertexEditPage /> },
  { kind: 'claude', section: 'claude-api-key', field: 'claudeApiKeys', element: <AiProvidersClaudeEditLayout /> },
] as const;

test.each(forms)('$kind compatibility alone becomes dirty, survives rejection and reloads both states', async ({ kind, section, field, element }) => {
  const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
  const model = { name: 'upstream', alias: kind === 'vertex' ? 'upstream' : 'local', 'display-name': 'Label', 'max-context-length': 131072, thinking: { levels: [], future: true }, future: { keep: true } };
  let saved: Array<Record<string, unknown>> = [{ 'api-key': 'fixture', 'base-url': 'https://example.invalid', weight: 7, models: [model] }, { 'api-key': 'untouched', models: [{ name: 'other', alias: kind === 'vertex' ? 'other' : 'other-local', 'is-compat': true }] }];
  const untouched = copy(saved[1]);
  vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async () => ({ [section]: copy(saved) }));
  vi.spyOn(useConfigStore.getState(), 'isCacheValid').mockReturnValue(false);
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockImplementation(async () => normalizeConfigResponse({ [section]: saved })[field]);
  const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
  const put = mockListPut(section, () => saved, (rows) => { saved = rows; });
  const patch = vi.spyOn(apiClient, 'patchAtConnection').mockImplementation(async (_connection, _url, body) => {
    const payload = body as { index: number; value: Record<string, unknown> };
    Object.assign(saved[payload.index], copy(payload.value)); return {};
  });
  const writer = kind === 'interactions' ? patch : put;
  const path = `/ai-providers/${kind}/0`;
  const dirty = () => (mocks.guard.mock.lastCall?.[0] as unknown as { shouldBlock: (value: unknown) => boolean }).shouldBlock({ currentLocation: { pathname: path }, nextLocation: { pathname: '/ai-providers' } });
  const mount = () => render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path={`/ai-providers/${kind}/:index`} element={element}>{kind === 'claude' && <Route index element={<AiProvidersClaudeEditPage />} />}</Route>
    <Route path="/ai-providers" element={<div>saved</div>} />
  </Routes></MemoryRouter>);
  const first = mount();
  await screen.findAllByDisplayValue('upstream');
  await openModelSettings();
  const toggle = () => screen.getByRole('checkbox', { name: 'model_compatibility.label 1' }) as HTMLInputElement;
  expect(toggle().checked).toBe(false);
  expect(dirty()).toBe(false);
  fireEvent.click(toggle()); expect(dirty()).toBe(true);
  fireEvent.click(toggle()); expect(dirty()).toBe(false);
  fireEvent.click(toggle());
  writer.mockRejectedValueOnce(rejectedWrite('compatibility save rejected'));
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('compatibility save rejected'), 'error'));
  expect(dirty()).toBe(true); expect(toggle().checked).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(saved[0]).toMatchObject({ 'api-key': 'fixture', weight: 7, models: [{ ...model, 'is-compat': true }] });
  expect(saved[1]).toEqual(untouched);
  first.unmount(); const second = mount();
  await screen.findAllByDisplayValue('upstream');
  await openModelSettings();
  await waitFor(() => expect(toggle().checked).toBe(true));
  expect(dirty()).toBe(false);
  fireEvent.click(toggle()); expect(dirty()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await screen.findByText('saved');
  expect(saved[0].models).toEqual([{ ...model, 'is-compat': false }]);
  second.unmount(); mount();
  await screen.findAllByDisplayValue('upstream');
  await openModelSettings();
  expect(toggle().checked).toBe(false); expect(dirty()).toBe(false);
});

test('compatibility dirty comparison treats missing and false as the same default', () => {
  const base = { name: 'upstream', alias: '' };
  expect(areModelEntriesEqual([base], [{ ...base, isCompat: false }])).toBe(true);
  expect(areModelEntriesEqual([base], [{ ...base, isCompat: true }])).toBe(false);
});

test.each(forms)('$kind keeps the editor open on help Escape and rejects an alias without a model', async ({ kind, section, field, element }) => {
  const source = [{ 'api-key': 'fixture', 'base-url': 'https://example.invalid', models: [{ name: 'upstream', alias: 'local' }] }];
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({ [section]: source });
  vi.spyOn(useConfigStore.getState(), 'isCacheValid').mockReturnValue(false);
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockImplementation(async () => normalizeConfigResponse({ [section]: source })[field]);
  const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
  const put = mockListPut(section, () => [], () => {});
  const patch = vi.spyOn(apiClient, 'patchAtConnection').mockResolvedValue({});
  render(<MemoryRouter initialEntries={['/ai-providers/' + kind + '/0']}><Routes>
    <Route path={`/ai-providers/${kind}/:index`} element={element}>{kind === 'claude' && <Route index element={<AiProvidersClaudeEditPage />} />}</Route>
    <Route path="/ai-providers" element={<div>left editor</div>} />
  </Routes></MemoryRouter>);
  await screen.findByDisplayValue('upstream');
  const panel = await openModelSettings();
  const help = panel.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
  fireEvent.click(help);
  const dialog = screen.getByRole('dialog');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByText('left editor')).toBeNull();
  const provider = kind === 'interactions' ? 'gemini' : kind;
  fireEvent.click(screen.getByText(`ai_providers.${provider}_models_add_btn`));
  fireEvent.change(screen.getByLabelText('model_row.alias 2'), { target: { value: 'partial' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  expect(notify).toHaveBeenCalledWith('notification.openai_model_name_required', 'error');
  expect(put).not.toHaveBeenCalled();
  expect(patch).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('partial')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  await screen.findByText('left editor');
});
