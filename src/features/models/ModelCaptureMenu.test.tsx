import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { AuthFileModelsModal } from '@/features/authFiles/components/AuthFileModelsModal';
import { ModelsPanel } from '@/features/system/ModelsPanel';
import { modelsApi } from '@/services/api/models';
import { useAuthStore, useConfigStore, useModelsStore } from '@/stores';
import { ModelCaptureMenu } from './ModelCaptureMenu';

const raw = { 'request-capture-supported': true, 'available-models-supported': true };
const model = 'group/demo+v2';
const path = '/logs?tab=capture&model=group%2Fdemo%2Bv2';

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="path">{pathname + search}</output>;
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  useAuthStore.setState({
    apiBase: 'https://models.invalid',
    isAuthenticated: true,
    connectionStatus: 'connected',
    serverIdMismatch: false,
  });
  useConfigStore.setState({ config: { raw } });
  useModelsStore.getState().clearCache();
});

test('uses the current model directory and navigates only on an explicit selection', async () => {
  const load = vi
    .spyOn(modelsApi, 'fetchAvailableModels')
    .mockResolvedValue([
      { name: model },
      { name: 'user@example.invalid' },
      { name: 'two,filters' },
    ]);
  render(
    <MemoryRouter initialEntries={['/system?section=models']}>
      <ModelsPanel connected reveal />
      <ModelCaptureMenu />
      <Location />
    </MemoryRouter>
  );
  const picker = await screen.findByRole('button', { name: '按模型查看请求抓取' });
  expect(screen.getByText(i18n.t('system_info.models_title')).closest('details')?.open).toBe(true);
  fireEvent.click(picker);
  expect(screen.getByTestId('path').textContent).toBe('/system?section=models');
  const menu = within(screen.getByRole('listbox'));
  expect(menu.getAllByRole('option')).toHaveLength(1);
  fireEvent.click(menu.getByRole('option', { name: model }));
  expect(screen.getByTestId('path').textContent).toBe(path);
  expect(load).toHaveBeenCalledOnce();
  act(() => useModelsStore.getState().clearCache());
  expect(screen.queryByRole('button', { name: '按模型查看请求抓取' })).toBeNull();
});

test('keeps model copy separate from capture and hides links when access changes', () => {
  const copy = vi.fn();
  render(
    <MemoryRouter initialEntries={['/auth-files']}>
      <AuthFileModelsModal
        open
        fileName="private@example.invalid"
        fileType="codex"
        loading={false}
        error={null}
        models={[{ id: model, display_name: 'Alias', upstream_id: 'other' }, { id: 'sk-fixture' }]}
        loadedAtMs={0}
        excluded={{}}
        onClose={vi.fn()}
        onCopyText={copy}
      />
      <Location />
    </MemoryRouter>
  );
  const link = () => screen.queryByRole('link');
  expect(link()?.getAttribute('aria-label')).toBe('查看 ' + model + ' 的请求抓取');
  expect(link()?.getAttribute('href')).toBe(path);
  fireEvent.click(screen.getByText(model));
  expect(copy).toHaveBeenCalledExactlyOnceWith(model);
  expect(screen.getByTestId('path').textContent).toBe('/auth-files');
  act(() => useAuthStore.setState({ serverIdMismatch: true }));
  expect(link()).toBeNull();
  act(() => useAuthStore.setState({ serverIdMismatch: false, connectionStatus: 'disconnected' }));
  expect(link()).toBeNull();
  act(() => useAuthStore.setState({ connectionStatus: 'connected', isAuthenticated: false }));
  expect(link()).toBeNull();
  act(() => useAuthStore.setState({ isAuthenticated: true }));
  act(() => useConfigStore.setState({ config: { raw: { 'request-capture-supported': 'true' } } }));
  expect(link()).toBeNull();
  act(() => useConfigStore.setState({ config: { raw } }));
  fireEvent.click(link()!);
  expect(copy).toHaveBeenCalledOnce();
  expect(screen.getByTestId('path').textContent).toBe(path);
});
