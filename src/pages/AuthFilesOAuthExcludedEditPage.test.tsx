import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { useAuthStore, useNotificationStore } from '@/stores';
import { authFilesApi } from '@/services/api';
import { AuthFilesOAuthExcludedEditPage } from './AuthFilesOAuthExcludedEditPage';

import { AuthFilesOAuthModelAliasEditPage } from './AuthFilesOAuthModelAliasEditPage';

const auth = useAuthStore.getState();
const save = () =>
  screen.getByRole('button', { name: i18n.t('oauth_excluded.save') }) as HTMLButtonElement;
function mount(alias = false) {
  const router = createMemoryRouter(
    [
      {
        path: '/edit',
        element: alias ? <AuthFilesOAuthModelAliasEditPage /> : <AuthFilesOAuthExcludedEditPage />,
      },
      { path: '/auth-files', element: <span>back to list</span> },
    ],
    { initialEntries: ['/edit?provider=codex'] }
  );
  return render(<RouterProvider router={router} />);
}
beforeEach(() => {
  useAuthStore.setState({ connectionStatus: 'connected' });
  vi.spyOn(useNotificationStore.getState(), 'showNotification').mockImplementation(() => {});
  vi.spyOn(authFilesApi, 'getModelDefinitions').mockResolvedValue([{ id: 'model-one' }]);
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
  vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({
    files: [],
    facets: { providers: [{ value: 'custom', count: 24 }], plans: [], priorities: [] },
  });
  vi.spyOn(authFilesApi, 'saveOauthModelAlias').mockResolvedValue(undefined);
  vi.spyOn(authFilesApi, 'deleteOauthModelAlias').mockResolvedValue(undefined);
  vi.spyOn(authFilesApi, 'getOauthModelAlias').mockResolvedValue({});
  vi.spyOn(authFilesApi, 'getOauthExcludedModels').mockResolvedValue({ codex: ['model-one'] });
  vi.spyOn(authFilesApi, 'saveOauthExcludedModels').mockResolvedValue({});
  vi.spyOn(authFilesApi, 'deleteOauthExcludedEntry').mockResolvedValue({});
});
afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.setState(auth);
});

test('a failed exclusion read cannot be mistaken for an empty list or trigger a deletion', async () => {
  vi.mocked(authFilesApi.getOauthExcludedModels).mockRejectedValueOnce({ status: 500 });
  mount();
  expect(save().disabled).toBe(true);
  await screen.findByText(i18n.t('oauth_excluded.load_failed'));
  fireEvent.click(save());
  expect(authFilesApi.deleteOauthExcludedEntry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.refresh') }));
  await screen.findByText('model-one');
  expect(save().disabled).toBe(false);
  expect(screen.getByText('Custom')).toBeTruthy();
  expect(authFilesApi.list).not.toHaveBeenCalled();
});

test('rejects a stale exclusion edit and preserves the current selection', async () => {
  mount();
  await screen.findByText('model-one');
  vi.mocked(authFilesApi.getOauthExcludedModels).mockResolvedValue({ codex: ['newer'] });
  fireEvent.click(save());
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      i18n.t('oauth_excluded.changed'),
      'warning'
    )
  );
  expect(authFilesApi.saveOauthExcludedModels).not.toHaveBeenCalled();
  expect(authFilesApi.deleteOauthExcludedEntry).not.toHaveBeenCalled();
  expect(screen.getByText('model-one')).toBeTruthy();
});

test('a late preflight cannot write after closing the editor', async () => {
  const view = mount();
  await screen.findByText('model-one');
  let finish!: () => void;
  vi.mocked(authFilesApi.getOauthExcludedModels).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ codex: ['model-one'] });
      })
  );
  fireEvent.click(save());
  expect(authFilesApi.getOauthExcludedModels).toHaveBeenCalledTimes(2);
  view.unmount();
  await act(async () => finish());
  expect(authFilesApi.saveOauthExcludedModels).not.toHaveBeenCalled();
  expect(authFilesApi.deleteOauthExcludedEntry).not.toHaveBeenCalled();
});

test('another provider can change without blocking a scoped save', async () => {
  mount();
  await screen.findByText('model-one');
  vi.mocked(authFilesApi.getOauthExcludedModels).mockResolvedValue({
    codex: ['model-one'],
    other: ['different'],
  });
  fireEvent.click(save());
  await screen.findByText('back to list');
  expect(authFilesApi.saveOauthExcludedModels).toHaveBeenCalledExactlyOnceWith('codex', [
    'model-one',
  ]);
});

test('a read failure never exposes an empty alias list for saving', async () => {
  vi.mocked(authFilesApi.getOauthModelAlias).mockRejectedValueOnce({ status: 500 });
  mount(true);
  await screen.findByText(i18n.t('notification.load_failed'));
  expect(save().disabled).toBe(true);
  fireEvent.click(save());
  expect(authFilesApi.deleteOauthModelAlias).not.toHaveBeenCalled();
});

test('checks partial alias rows and only removes an explicitly emptied mapping', async () => {
  const aliases = { codex: [{ name: 'first', alias: 'first-name' }] };
  vi.mocked(authFilesApi.getOauthModelAlias).mockResolvedValue(aliases);
  mount(true);
  const name = await screen.findByDisplayValue('first');
  const alias = screen.getByDisplayValue('first-name');
  fireEvent.change(alias, { target: { value: '' } });
  fireEvent.click(save());
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    i18n.t('oauth_model_alias.incomplete_pair'),
    'error'
  );
  expect(authFilesApi.deleteOauthModelAlias).not.toHaveBeenCalled();
  fireEvent.change(name, { target: { value: '' } });
  fireEvent.click(save());
  await screen.findByText('back to list');
  expect(authFilesApi.deleteOauthModelAlias).toHaveBeenCalledExactlyOnceWith('codex');
});

test('never overwrites a mapping that changed after editing began', async () => {
  vi.mocked(authFilesApi.getOauthModelAlias)
    .mockResolvedValueOnce({ codex: [{ name: 'one', alias: 'initial' }] })
    .mockResolvedValue({ codex: [{ name: 'one', alias: 'different' }] });
  mount(true);
  fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'edited' } });
  fireEvent.click(save());
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      i18n.t('oauth_excluded.changed'),
      'warning'
    )
  );
  expect(screen.getByDisplayValue('edited')).toBeTruthy();
  expect(authFilesApi.saveOauthModelAlias).not.toHaveBeenCalled();
});
