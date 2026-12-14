import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import axios from 'axios';
import i18n from '@/i18n';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiKeysApi } from '@/services/api/apiKeys';
import { apiClient } from '@/services/api/client';
import { configApi } from '@/services/api/config';
import { useAuthStore, useConfigStore, useModelsStore } from '@/stores';
import { ModelsPanel } from './ModelsPanel';

const directory = { raw: { 'available-models-supported': true } };
const response = (id: string) => ({ object: 'list', data: [{ id }] });

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  useAuthStore.setState({
    apiBase: 'https://system.test',
    connectionStatus: 'connected',
    connectionGeneration: 1,
    serverIdMismatch: false,
  });
  useModelsStore.getState().clearCache();
  useConfigStore.getState().clearCache();
  useConfigStore.setState({ config: directory });
  vi.spyOn(apiKeysApi, 'list').mockResolvedValue(['fixture-first', 'fixture-other']);
  vi.spyOn(axios, 'get').mockRejectedValue(new Error('unexpected client request'));
  vi.spyOn(apiClient, 'get').mockRejectedValue(new Error('unexpected management request'));
});

test('waits for the layout config, lists global models and clears the list when refresh fails', async () => {
  let resolve!: (value: typeof directory) => void;
  const config = vi.spyOn(configApi, 'getConfig').mockReturnValue(
    new Promise((done) => {
      resolve = done;
    })
  );
  useConfigStore.setState({ config: { apiKeys: ['old-fixture'] } });
  const pending = useConfigStore.getState().fetchConfig(undefined, true);
  const read = vi
    .mocked(apiClient.get)
    .mockResolvedValueOnce({ object: 'list', data: [{ id: 'gpt-one' }, { id: 'other-two' }] })
    .mockRejectedValueOnce(new Error('sensitive-fixture'))
    .mockResolvedValueOnce({ object: 'list', data: [] });
  render(
    <StrictMode>
      <ModelsPanel connected />
    </StrictMode>
  );
  await screen.findByText(i18n.t('system_info.models_loading'));
  expect(read).not.toHaveBeenCalled();
  await act(async () => {
    resolve(directory);
    await pending;
  });
  expect(config).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledOnce();
  expect(screen.getByText(i18n.t('system_info.models_count', { count: 2 }))).toBeTruthy();
  fireEvent.click(screen.getByText(i18n.t('system_info.models_title')));
  expect(screen.getByText('gpt-one')).toBeTruthy();
  expect(screen.getByText('other-two')).toBeTruthy();
  expect(screen.getByText(i18n.t('console_overview.models_global_desc'))).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.refresh') }));
  expect((await screen.findByRole('alert')).textContent).toBe(i18n.t('system_info.models_error'));
  expect(document.body.textContent).not.toMatch(/gpt-one|sensitive-fixture/);
  expect(screen.queryByText(i18n.t('console_overview.no_models'))).toBeNull();
  expect(useModelsStore.getState().cache).toBeNull();
  await act(() => triggerHeaderRefresh());
  expect(screen.getByText(i18n.t('console_overview.no_models'))).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(3);
  expect(apiKeysApi.list).not.toHaveBeenCalled();
  expect(axios.get).not.toHaveBeenCalled();
});

test('opens the dashboard directory and leaves the ordinary system view collapsed', async () => {
  vi.mocked(apiClient.get).mockResolvedValue(response('gpt-one'));
  const view = render(<ModelsPanel connected />);
  const header = screen.getByText(i18n.t('system_info.models_title'));
  await screen.findByText('gpt-one');
  expect(header.closest('details')?.open).toBe(false);
  view.rerender(<ModelsPanel connected reveal />);
  const shown = screen.getByText(i18n.t('system_info.models_title'));
  expect(shown.closest('details')?.open).toBe(true);
  await waitFor(() => expect(document.activeElement).toBe(shown.closest('summary')));
  expect(apiClient.get).toHaveBeenCalledOnce();
});

test('uses just one legacy key and distinguishes anonymous empty lists from global zero', async () => {
  useConfigStore.setState({ config: {} });
  const read = vi
    .mocked(axios.get)
    .mockResolvedValueOnce({ data: { data: ['gpt-one'] } })
    .mockResolvedValueOnce({ data: { data: [] } })
    .mockResolvedValueOnce({ data: [] });
  render(<ModelsPanel connected />);
  const summary = screen.getByText(i18n.t('system_info.models_title')).closest('summary')!;
  await screen.findByText('gpt-one');
  expect(summary.textContent).toContain(i18n.t('console_overview.models_first_key'));
  expect(screen.getByText(i18n.t('console_overview.models_legacy_desc'))).toBeTruthy();
  expect(read).toHaveBeenCalledOnce();
  expect(read.mock.calls[0][1]?.headers).toEqual({ Authorization: 'Bearer fixture-first' });
  expect(document.body.textContent).not.toContain('fixture-first');
  expect(JSON.stringify(useModelsStore.getState())).not.toContain('fixture-first');
  await act(() => triggerHeaderRefresh());
  expect(summary.textContent).toContain(i18n.t('console_overview.models_first_key_empty'));
  vi.mocked(apiKeysApi.list).mockRejectedValueOnce(new Error('missing endpoint'));
  await act(() => triggerHeaderRefresh());
  expect(summary.textContent).not.toContain(i18n.t('console_overview.models_first_key'));
  expect(summary.textContent).toContain(i18n.t('console_overview.models_anonymous_empty'));
  expect(read.mock.calls[2][1]?.headers).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(3);
  expect(apiClient.get).not.toHaveBeenCalled();
  expect(screen.queryByText(i18n.t('console_overview.no_models'))).toBeNull();
});

test('aborts the retired connection and rejects late results at the same address', async () => {
  let finish!: (value: unknown) => void;
  const read = vi
    .mocked(apiClient.get)
    .mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      })
    )
    .mockResolvedValueOnce(response('current'))
    .mockResolvedValueOnce(response('reconnected'));
  const view = render(<ModelsPanel connected />);
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  act(() => useAuthStore.setState({ connectionGeneration: 2 }));
  await screen.findByText('current');
  expect(read.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => finish(response('old')));
  expect(screen.queryByText('old')).toBeNull();
  expect(useModelsStore.getState().models).toEqual([{ name: 'current' }]);
  act(() => useAuthStore.setState({ connectionGeneration: 3 }));
  await screen.findByText('reconnected');
  expect(screen.queryByText('current')).toBeNull();
  view.rerender(<ModelsPanel connected={false} />);
  expect(screen.queryByText('reconnected')).toBeNull();
  expect(screen.getByText(i18n.t('notification.connection_required'))).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(3);
});

test('cancels a legacy key read on unmount before it can authorize a model request', async () => {
  useConfigStore.setState({ config: {} });
  let finish!: (value: string[]) => void;
  const keys = vi.mocked(apiKeysApi.list).mockReturnValueOnce(
    new Promise((done) => {
      finish = done;
    })
  );
  const view = render(<ModelsPanel connected />);
  await waitFor(() => expect(keys).toHaveBeenCalledOnce());
  view.unmount();
  expect(keys.mock.calls[0][0]?.aborted).toBe(true);
  await act(async () => finish(['stale-fixture']));
  expect(axios.get).not.toHaveBeenCalled();
  expect(apiClient.get).not.toHaveBeenCalled();
});

test('does not send a key if the server identity changed while waiting for the key list', async () => {
  useConfigStore.setState({ config: {} });
  vi.mocked(apiKeysApi.list).mockImplementationOnce(async () => {
    useAuthStore.setState({ serverIdMismatch: true });
    return ['stale-fixture'];
  });
  render(<ModelsPanel connected />);
  await screen.findByText(i18n.t('system_info.models_error'), { selector: 'span' });
  expect(axios.get).not.toHaveBeenCalled();
  expect(apiClient.get).not.toHaveBeenCalled();
});

test('shows the time from a denied directory read without attempting a client query', async () => {
  vi.mocked(apiClient.get).mockRejectedValueOnce(
    Object.assign(new Error('Blocked until 13:48:00.'), {
      status: 403,
      code: 'management_ip_banned',
    })
  );
  render(<ModelsPanel connected />);
  expect(await screen.findByText('Blocked until 13:48:00.')).toBeTruthy();
  expect(axios.get).not.toHaveBeenCalled();
  expect(apiKeysApi.list).not.toHaveBeenCalled();
});
