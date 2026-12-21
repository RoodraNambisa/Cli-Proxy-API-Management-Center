import { StrictMode } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { ProxyPoolsPage } from '@/pages/ProxyPoolsPage';
import { proxyPoolsApi } from '@/services/api';
import { useAuthStore, useNotificationStore } from '@/stores';
import type { ProxyCheckTask, ProxyPoolStatus } from '@/types';
import { usePoolStatuses } from './usePoolCatalog';

vi.mock('@/hooks/useChannelProviders', () => ({ useChannelProviders: () => ({ runtime: [] }) }));
vi.mock('@/features/proxyIp/useRegionCapability', () => ({
  useProxyRegionCapability: () => false,
}));

const pool = { name: 'One', entries: [{ id: 'test', 'url-template': 'http://pool.example' }] };
const status = {
  name: pool.name,
  binding_count: 1,
  healthy_count: 0,
  unhealthy_count: 0,
  unknown_count: 1,
};
const running: ProxyCheckTask = {
  pool: pool.name,
  task_id: 'live',
  status: 'running',
  total: 1,
  completed: 0,
  running: 1,
  succeeded: 0,
  failed: 0,
  bound: 0,
  sampled: 1,
  created_at: '2026-01-01T00:00:00Z',
};
const button = (key: string) => screen.getByRole('button', { name: i18n.t(key) });
const tab = (key: string) => screen.getByRole('tab', { name: i18n.t(key) });
const notify = vi.fn();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useAuthStore.setState({ connectionStatus: 'connected' });
  notify.mockClear();
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.setState({ showNotification: notify });
  vi.spyOn(proxyPoolsApi, 'getRulesConfig').mockResolvedValue({ schemaVersion: 2, rules: [] });
  vi.spyOn(proxyPoolsApi, 'getPools').mockResolvedValue([pool]);
  vi.spyOn(proxyPoolsApi, 'getPoolStatus').mockResolvedValue(status);
  vi.spyOn(proxyPoolsApi, 'getCheckTasks').mockResolvedValue([]);
  vi.spyOn(proxyPoolsApi, 'getCheckTask').mockResolvedValue(running);
  vi.spyOn(proxyPoolsApi, 'getHealthCheck').mockResolvedValue({
    config: {
      concurrency: 8,
      'endpoint-timeout-seconds': 8,
      'failure-threshold': 1,
      endpoints: [{ name: 'test', url: 'https://check.example', mode: 'http-status' }],
    },
  });
  vi.spyOn(proxyPoolsApi, 'deletePool').mockResolvedValue(undefined);
});

it('loads once in StrictMode and shares row reads across tab changes and visibility changes', async () => {
  render(
    <StrictMode>
      <ProxyPoolsPage />
    </StrictMode>
  );
  await screen.findByText(pool.name);
  fireEvent.click(tab('proxy_workspace.tasks'));
  fireEvent.click(tab('proxy_pools.tabs.pools'));
  const hidden = vi.spyOn(document, 'hidden', 'get');
  for (const value of [true, false]) {
    hidden.mockReturnValue(value);
    fireEvent(document, new Event('visibilitychange'));
  }
  expect(proxyPoolsApi.getPools).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.getRulesConfig).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.getHealthCheck).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledExactlyOnceWith(
    pool.name,
    undefined,
    expect.any(AbortSignal)
  );
  expect(proxyPoolsApi.getPoolStatus).toHaveBeenCalledExactlyOnceWith(pool.name);
});

it('discards late history after a refresh of the same pool without starting an obsolete watcher', async () => {
  const old = deferred<ProxyCheckTask[]>();
  vi.mocked(proxyPoolsApi.getCheckTasks).mockReturnValueOnce(old.promise);
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  await waitFor(() => expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledOnce());
  fireEvent.click(button('common.refresh'));
  await waitFor(() => expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(2));
  const reads = vi.mocked(proxyPoolsApi.getCheckTasks).mock.calls;
  expect(reads[0][2]?.aborted).toBe(true);
  expect(reads[1][2]?.aborted).toBe(false);
  await act(async () => {
    old.resolve([running]);
  });
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(screen.queryByText(running.task_id)).toBeNull();
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalled();
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(2);
});

it('keeps the newer single-pool result when a slow status batch arrives last', async () => {
  const old = deferred<ProxyPoolStatus>();
  const updated = { ...status, binding_count: 12 };
  vi.mocked(proxyPoolsApi.getPoolStatus)
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(updated);
  const { result } = renderHook(() => usePoolStatuses(() => true));
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.loadStatuses([pool]);
  });
  await act(() => result.current.refreshStatus(pool.name));
  await act(async () => {
    old.resolve(status);
    await pending;
  });
  expect(result.current.statuses[pool.name]).toEqual(updated);
});

async function openDelete() {
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_workspace.details'));
  fireEvent.click(button('proxy_pools.delete_pool_title'));
  const confirm = useNotificationStore.getState().confirmation.options?.onConfirm;
  if (!confirm) throw new Error('Expected a delete confirmation');
  return confirm;
}

it('preserves edits made after opening the delete confirmation and refreshes the pool list once', async () => {
  render(<ProxyPoolsPage />);
  const confirm = await openDelete();
  const input = await screen.findByLabelText(i18n.t('proxy_pools.health_settings.concurrency'));
  fireEvent.change(input, { target: { value: '17' } });
  await act(async () => {
    await confirm();
  });
  expect(proxyPoolsApi.deletePool).toHaveBeenCalledExactlyOnceWith(pool.name);
  expect(proxyPoolsApi.getPools).toHaveBeenCalledTimes(2);
  expect(proxyPoolsApi.getHealthCheck).toHaveBeenCalledOnce();
  expect(input).toHaveProperty('value', '17');
});

it('does not let a retained confirmation delete from another workspace', async () => {
  const { unmount } = render(<ProxyPoolsPage />);
  const confirm = await openDelete();
  unmount();
  await act(async () => {
    await confirm();
  });
  expect(proxyPoolsApi.deletePool).not.toHaveBeenCalled();
  expect(proxyPoolsApi.getPools).toHaveBeenCalledTimes(1);
  expect(notify).not.toHaveBeenCalled();
});

it('does not resurrect a lost task when the initial history request resolves after the 404', async () => {
  const pending = deferred<ProxyCheckTask[]>();
  vi.mocked(proxyPoolsApi.getCheckTasks).mockReturnValueOnce(pending.promise);
  vi.spyOn(proxyPoolsApi, 'createCheckTask').mockResolvedValue(running);
  vi.mocked(proxyPoolsApi.getCheckTask).mockRejectedValue({ status: 404 });
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await screen.findByRole('alert');
  await act(async () => {
    pending.resolve([running]);
  });
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledOnce();
  expect(button('proxy_pools.check_pool')).toHaveProperty('disabled', false);
});

it('uses the latest pool names when an earlier rebind callback runs', async () => {
  const { result } = renderHook(() => usePoolStatuses(() => true));
  await act(() => result.current.loadStatuses([pool]));
  const rebound = result.current.onRebound;
  const replacement = { ...pool, name: 'Two' };
  await act(() => result.current.loadStatuses([replacement]));
  await act(async () => {
    rebound();
  });
  expect(vi.mocked(proxyPoolsApi.getPoolStatus).mock.calls.map(([name]) => name)).toEqual([
    'One',
    'Two',
    'Two',
  ]);
});

it('coalesces repeated reload confirmation while the first read is pending', async () => {
  render(<ProxyPoolsPage />);
  const field = await screen.findByLabelText(i18n.t('proxy_pools.health_settings.concurrency'));
  fireEvent.change(field, { target: { value: '55' } });
  fireEvent.click(button('common.refresh'));
  const confirm = useNotificationStore.getState().confirmation.options?.onConfirm;
  if (!confirm) throw new Error('Expected reload confirmation');
  const read = deferred<(typeof pool)[]>();
  vi.mocked(proxyPoolsApi.getPools).mockReturnValueOnce(read.promise);
  await act(async () => {
    const first = confirm();
    const second = confirm();
    read.resolve([pool]);
    await Promise.all([first, second]);
  });
  expect(proxyPoolsApi.getPools).toHaveBeenCalledTimes(2);
  expect(proxyPoolsApi.getRulesConfig).toHaveBeenCalledTimes(2);
  expect(proxyPoolsApi.getHealthCheck).toHaveBeenCalledTimes(2);
  expect(field).toHaveProperty('value', '8');
});
