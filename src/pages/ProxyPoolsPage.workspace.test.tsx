import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { proxyPoolsApi, type ManagementTaskSummary } from '@/services/api';
import { useAuthStore, useNotificationStore } from '@/stores';
import type { ProxyCheckTask, ProxyPool } from '@/types';
import { ProxyPoolsPage } from './ProxyPoolsPage';

vi.mock('@/hooks/useChannelProviders', () => ({ useChannelProviders: () => ({ runtime: [] }) }));
vi.mock('@/features/proxyIp/useRegionCapability', () => ({
  useProxyRegionCapability: () => false,
}));
vi.mock('@/features/proxyIp/ProxyRegionFields', () => ({ ProxyRegionFields: () => null }));

const pool: ProxyPool = {
  name: 'Primary',
  entries: [{ id: 'Alpha', 'url-template': 'http://fixture-user:private@pool.example:8080' }],
};
const task: ProxyCheckTask = {
  pool: pool.name,
  task_id: 'previous-7',
  status: 'completed',
  total: 2,
  completed: 2,
  running: 0,
  succeeded: 1,
  failed: 1,
  bound: 1,
  sampled: 1,
  created_at: '2026-09-01T02:00:00Z',
  results_truncated: true,
  results: [
    {
      pool: pool.name,
      entry: 'ok-entry',
      bound: true,
      ok: true,
      checked_at: '2026-09-01T02:00:00Z',
    },
    {
      pool: pool.name,
      entry: 'bad-entry',
      bound: false,
      ok: false,
      message: 'unavailable',
      checked_at: '2026-09-01T02:00:00Z',
    },
  ],
};
const liveTask: ProxyCheckTask = {
  ...task,
  task_id: 'current-1',
  status: 'running',
  completed: 1,
  running: 1,
  failed: 0,
  results: undefined,
  results_truncated: false,
};
const button = (key: string) => screen.getByRole('button', { name: i18n.t(key) });
const tab = (key: string) => screen.getByRole('tab', { name: i18n.t(key) });
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useAuthStore.setState({ connectionStatus: 'connected' });
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.setState({ showNotification: vi.fn() });
  vi.spyOn(proxyPoolsApi, 'getPools').mockResolvedValue([pool]);
  vi.spyOn(proxyPoolsApi, 'getRulesConfig').mockResolvedValue({ schemaVersion: 2, rules: [] });
  vi.spyOn(proxyPoolsApi, 'getHealthCheck').mockResolvedValue({
    config: {
      concurrency: 8,
      'endpoint-timeout-seconds': 8,
      'failure-threshold': 1,
      endpoints: [{ name: 'default', url: 'https://fixture.example/check', mode: 'http-status' }],
    },
  });
  vi.spyOn(proxyPoolsApi, 'getPoolStatus').mockImplementation(async (name) => ({
    name,
    binding_count: 1,
    healthy_count: name === 'Primary' ? 0 : 1,
    unhealthy_count: name === 'Primary' ? 1 : 0,
    unknown_count: 0,
  }));
  vi.spyOn(proxyPoolsApi, 'getCheckTasks').mockResolvedValue([]);
  vi.spyOn(proxyPoolsApi, 'getCheckTask').mockResolvedValue(liveTask);
  vi.spyOn(proxyPoolsApi, 'createCheckTask').mockResolvedValue(task);
  vi.spyOn(proxyPoolsApi, 'checkPool').mockResolvedValue([]);
  vi.spyOn(proxyPoolsApi, 'testHealthEndpoints').mockResolvedValue([]);
  vi.spyOn(proxyPoolsApi, 'updatePool').mockResolvedValue({ status: 'ok' });
});

test('pool search indexes labels only and filters existing health state without triggering checks', async () => {
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([pool, { name: 'Other', entries: [] }]);
  render(<ProxyPoolsPage />);
  await screen.findByText('Other');
  const input = screen.getByLabelText(i18n.t('proxy_workspace.search_pools'));
  change(input, 'private');
  expect(screen.getByText(i18n.t('proxy_workspace.no_matches'))).toBeTruthy();
  change(input, 'aLPhA');
  expect(screen.queryByText('Other')).toBeNull();
  expect(screen.getByText(pool.name)).toBeTruthy();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.getByText('Other')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /With issues 1/ }));
  expect(screen.queryByText('Other')).toBeNull();
  expect(screen.getByText(pool.name)).toBeTruthy();
  expect(proxyPoolsApi.createCheckTask).not.toHaveBeenCalled();
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
  expect(proxyPoolsApi.testHealthEndpoints).not.toHaveBeenCalled();
  expect(proxyPoolsApi.getPools).toHaveBeenCalledOnce();
});

test('shows all returned tasks, keeps active progress first and opens saved failures locally', async () => {
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValue([task, liveTask]);
  render(<ProxyPoolsPage />);
  await screen.findByText(i18n.t('proxy_pools.task_status.running'));
  fireEvent.click(button('proxy_workspace.view_tasks'));
  expect(document.activeElement).toBe(tab('proxy_workspace.tasks'));
  const rows = screen.getAllByRole('article');
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getByText('current-1')).toBeTruthy();
  expect(within(rows[0]).getByRole('progressbar').getAttribute('value')).toBe('1');
  expect(within(rows[0]).queryByText('ok-entry')).toBeNull();
  change(screen.getByLabelText(i18n.t('proxy_workspace.search_tasks')), 'PREVIOUS-7');
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByText(i18n.t('proxy_pools.results_truncated'))).toBeTruthy();
  fireEvent.click(screen.getByText(i18n.t('proxy_workspace.results', { count: 2 })));
  await screen.findByText('ok-entry');
  fireEvent.click(screen.getByRole('checkbox', { name: /Failed only/ }));
  expect(screen.queryByText('ok-entry')).toBeNull();
  expect(screen.getByText('bad-entry')).toBeTruthy();
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledWith(
    pool.name,
    liveTask.task_id,
    expect.any(AbortSignal)
  );
  expect(proxyPoolsApi.createCheckTask).not.toHaveBeenCalled();
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
});

test('handles tab keys and protects the endpoint draft from refresh while keeping typing focus', async () => {
  render(<ProxyPoolsPage />);
  const endpoint = await screen.findByLabelText(
    i18n.t('proxy_pools.health_settings.endpoint_name')
  );
  endpoint.focus();
  for (const value of ['a', 'ab', 'abc']) {
    change(endpoint, value);
    expect(document.activeElement).toBe(endpoint);
  }
  fireEvent.keyDown(tab('proxy_pools.tabs.pools'), { key: 'ArrowRight' });
  expect(tab('proxy_workspace.tasks').getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(tab('proxy_workspace.tasks'), { key: 'Home' });
  expect(screen.getByLabelText(i18n.t('proxy_pools.health_settings.endpoint_name'))).toHaveProperty(
    'value',
    'abc'
  );
  fireEvent.click(button('common.refresh'));
  expect(proxyPoolsApi.getPools).toHaveBeenCalledOnce();
  const confirmation = useNotificationStore.getState().confirmation.options;
  expect(confirmation?.message).toBe(i18n.t('proxy_workspace.reload_warning'));
  await act(async () => {
    await confirmation?.onConfirm();
  });
  expect(proxyPoolsApi.getPools).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText(i18n.t('proxy_pools.health_settings.endpoint_name'))).toHaveProperty(
    'value',
    'default'
  );
});

test('editing a filtered page keeps the other entries and sends the existing delete list only on save', async () => {
  const entries = Array.from({ length: 24 }, (_, index) => ({
    id: 'row-' + index,
    'url-template': 'http://fixture.example:80',
  }));
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([{ ...pool, entries }]);
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('common.edit'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getAllByLabelText(i18n.t('proxy_pools.entry_id'))).toHaveLength(20);
  fireEvent.click(dialog.getByRole('button', { name: i18n.t('auth_files.pagination_next') }));
  expect(dialog.getAllByLabelText(i18n.t('proxy_pools.entry_id'))).toHaveLength(4);
  change(dialog.getByLabelText(i18n.t('proxy_workspace.search_entries')), 'row-23');
  const entry = dialog.getByLabelText(i18n.t('proxy_pools.entry_id'));
  entry.focus();
  change(entry, 'renamed');
  expect(document.activeElement).toBe(entry);
  expect(proxyPoolsApi.updatePool).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: i18n.t('common.save') }));
  await waitFor(() => expect(proxyPoolsApi.updatePool).toHaveBeenCalledOnce());
  const [name, patch] = vi.mocked(proxyPoolsApi.updatePool).mock.calls[0];
  expect(name).toBe(pool.name);
  expect(patch.entries).toHaveLength(24);
  expect(patch.entries?.[0].id).toBe('row-0');
  expect(patch.entries?.[23].id).toBe('renamed');
  expect(patch['delete-entry-ids']).toEqual(['row-23']);
});

test('the row import shortcut stays draft-only and disconnected sessions cannot submit edits', async () => {
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_transfer.import'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByLabelText(i18n.t('proxy_transfer.input'))).toBeTruthy();
  act(() => useAuthStore.setState({ connectionStatus: 'disconnected' }));
  expect(dialog.getByRole('button', { name: i18n.t('common.save') })).toHaveProperty(
    'disabled',
    true
  );
  expect(proxyPoolsApi.updatePool).not.toHaveBeenCalled();
});

test('saving reveals invalid entries on other pages and never writes changed masked data', async () => {
  const entries = Array.from({ length: 21 }, (_, index) => ({
    id: 'row-' + index,
    'url-template': 'http://fixture.example:80',
  }));
  entries[20].id = 'row-0';
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([{ ...pool, entries }]);
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('common.edit'));
  const dialog = within(await screen.findByRole('dialog'));
  change(dialog.getByLabelText(i18n.t('proxy_workspace.search_entries')), 'row-12');
  const save = dialog.getByRole('button', { name: i18n.t('common.save') });
  fireEvent.click(save);
  const duplicate = dialog.getByLabelText(i18n.t('proxy_pools.entry_id'));
  expect(document.activeElement).toBe(duplicate);
  expect(duplicate).toHaveProperty('value', 'row-0');
  expect(proxyPoolsApi.updatePool).not.toHaveBeenCalled();
  change(duplicate, 'row-20');
  const url = dialog.getByLabelText(i18n.t('proxy_pools.url_template'));
  change(url, 'http://fixture:********@fixture.example:80');
  fireEvent.click(save);
  expect(document.activeElement).toBe(url);
  expect(proxyPoolsApi.updatePool).not.toHaveBeenCalled();
});

test('an older task list cannot replace a newer progress update or lose existing history', async () => {
  let resolve!: (tasks: ProxyCheckTask[]) => void;
  vi.mocked(proxyPoolsApi.getCheckTasks).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  vi.mocked(proxyPoolsApi.createCheckTask).mockResolvedValue(liveTask);
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await screen.findByText(i18n.t('proxy_pools.task_status.running'));
  await act(async () => resolve([task]));
  expect(screen.getByText(i18n.t('proxy_pools.task_status.running'))).toBeTruthy();
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(screen.getByText('previous-7')).toBeTruthy();
  expect(screen.getByText('current-1')).toBeTruthy();
  expect(proxyPoolsApi.createCheckTask).toHaveBeenCalledTimes(1);
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
});

test('pool links select an exact pool and clearing it restores cross-pool search', async () => {
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([pool, { ...pool, name: 'Primary-West' }]);
  vi.mocked(proxyPoolsApi.getCheckTasks).mockImplementation(async (name) => [
    { ...task, pool: name, task_id: 'task-' + name },
  ]);
  render(<ProxyPoolsPage />);
  const row = await screen.findByRole('article', { name: 'Primary' });
  fireEvent.click(
    await within(row).findByRole('button', { name: i18n.t('proxy_workspace.view_tasks') })
  );
  expect(screen.getByText('task-Primary')).toBeTruthy();
  expect(screen.queryByText('task-Primary-West')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: i18n.t('proxy_workspace.clear_filters') + ' Primary' })
  );
  change(screen.getByLabelText(i18n.t('proxy_workspace.search_tasks')), 'primary');
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(2);
  expect(proxyPoolsApi.createCheckTask).not.toHaveBeenCalled();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function summary(id: string, status: ManagementTaskSummary['status']): ManagementTaskSummary {
  return {
    id,
    kind: 'proxy_pool_check',
    status,
    terminal: status !== 'running' && status !== 'queued',
    cancelable: false,
    progress: { processed: 3, total: 5, succeeded: 2, failed: 1 },
  };
}

const notify = () => useNotificationStore.getState().showNotification;
const toggleHidden = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  fireEvent(document, new Event('visibilitychange'));
};
const advanceTime = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

test('409 follows only the conflicting ID when a different task starts in the same pool', async () => {
  const other = { ...liveTask, task_id: 'unrelated' };
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValueOnce([]).mockResolvedValue([other, task]);
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({
    status: 409,
    data: {
      code: 'proxy_check_task_active',
      task_id: liveTask.task_id,
      task: liveTask,
      task_summary: summary(liveTask.task_id, 'running'),
    },
  });
  vi.mocked(proxyPoolsApi.getCheckTask).mockImplementation(async (_, id) =>
    id === liveTask.task_id
      ? { ...task, task_id: id, task_summary: summary(id, 'completed_with_errors') }
      : other
  );
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await waitFor(() =>
    expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledWith(
      pool.name,
      liveTask.task_id,
      expect.any(AbortSignal)
    )
  );
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(1);
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(screen.queryByText(other.task_id)).toBeNull();
  expect(await screen.findByText(liveTask.task_id)).toBeTruthy();
  expect(screen.getByText(i18n.t('proxy_workspace.completed_with_errors'))).toBeTruthy();
  expect(notify()).not.toHaveBeenCalledWith(i18n.t('proxy_pools.check_complete'), 'success');
});

test('legacy ID-only conflict never switches to the first running task when its own task finished', async () => {
  vi.mocked(proxyPoolsApi.getCheckTasks)
    .mockResolvedValueOnce([])
    .mockResolvedValue([liveTask, task]);
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({
    status: 409,
    details: { task_id: task.task_id },
  });
  vi.mocked(proxyPoolsApi.getCheckTask).mockResolvedValue(task);
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await screen.findByText(i18n.t('proxy_workspace.completed_with_errors'));
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalledWith(
    pool.name,
    liveTask.task_id,
    expect.any(AbortSignal)
  );
  expect(notify()).not.toHaveBeenCalledWith(i18n.t('proxy_pools.check_task_reused'), 'warning');
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
});

test.each([
  { code: 'proxy_pool_not_found' },
  { error: 'proxy pool not found' },
  { error: 'proxy_pool_not_found' },
])('business 404 %j cannot submit twice or stop another pool polling', async (data) => {
  vi.useFakeTimers();
  const second = { ...pool, name: 'Second' };
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([pool, second]);
  vi.mocked(proxyPoolsApi.getCheckTasks).mockImplementation(async (name) =>
    name === pool.name ? [liveTask] : []
  );
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({ status: 404, data });
  render(<ProxyPoolsPage />);
  await advanceTime(0);
  const row = within(screen.getByRole('article', { name: 'Second' }));
  fireEvent.click(row.getByRole('button', { name: i18n.t('proxy_pools.check_pool') }));
  await advanceTime(1100);
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
  expect(notify()).toHaveBeenCalledWith(
    i18n.t('proxy_workspace.pool_missing', { pool: second.name }),
    'warning'
  );
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(2);
  fireEvent.click(row.getByRole('button', { name: i18n.t('proxy_pools.check_pool') }));
  await advanceTime(0);
  expect(proxyPoolsApi.createCheckTask).toHaveBeenCalledTimes(2);
});

test('prefers canonical terminal status and totals, falling back to normalized legacy failures', async () => {
  const partial = {
    ...liveTask,
    task_summary: summary(liveTask.task_id, 'completed_with_errors'),
    results: task.results,
  };
  const canceled = {
    ...task,
    status: 'failed' as const,
    task_id: 'stopped',
    error_code: 'proxy_check_canceled',
    failed: 0,
    results: [],
  };
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValue([partial, canceled, task]);
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(screen.getAllByText(i18n.t('proxy_workspace.completed_with_errors'))).toHaveLength(2);
  expect(screen.getByText(i18n.t('proxy_workspace.canceled'))).toBeTruthy();
  expect(
    screen.getByText(
      i18n.t('proxy_pools.task_progress', {
        total: 5,
        completed: 3,
        running: 0,
        succeeded: 2,
        failed: 1,
      })
    )
  ).toBeTruthy();
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalled();
});

test('a late health configuration response does not replace an in-progress edit', async () => {
  render(<ProxyPoolsPage />);
  const field = await screen.findByLabelText(i18n.t('proxy_pools.health_settings.concurrency'));
  let finish!: (value: Awaited<ReturnType<typeof proxyPoolsApi.getHealthCheck>>) => void;
  vi.mocked(proxyPoolsApi.getHealthCheck).mockImplementationOnce(
    () =>
      new Promise((done) => {
        finish = done;
      })
  );
  fireEvent.click(button('common.refresh'));
  await waitFor(() => expect(proxyPoolsApi.getHealthCheck).toHaveBeenCalledTimes(2));
  change(field, '88');
  await act(async () =>
    finish({
      config: {
        concurrency: 2,
        'endpoint-timeout-seconds': 5,
        'failure-threshold': 2,
        endpoints: [],
      },
    })
  );
  expect(field).toHaveProperty('value', '88');
  expect(button('common.save')).toHaveProperty('disabled', false);
});

test('failed history reads are distinguishable from empty history, without repeating requests', async () => {
  vi.mocked(proxyPoolsApi.getCheckTasks).mockRejectedValue({ status: 503 });
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(i18n.t('proxy_workspace.no_tasks'))).toBeNull();
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledOnce();
});

test('a polling error marks retained data stale and backs off, and hidden pages suspend reads', async () => {
  vi.useFakeTimers();
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValue([liveTask]);
  vi.mocked(proxyPoolsApi.getCheckTask).mockRejectedValue({ status: 503 });
  render(<ProxyPoolsPage />);
  await advanceTime(0);
  expect(screen.getByRole('alert').textContent).toContain(pool.name);
  expect(screen.getByText(i18n.t('proxy_pools.task_status.running'))).toBeTruthy();
  await advanceTime(1100);
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(1);
  await advanceTime(1000);
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(2);
  toggleHidden(true);
  await advanceTime(30000);
  expect(proxyPoolsApi.getHealthCheck).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(2);
  vi.mocked(proxyPoolsApi.getCheckTask).mockResolvedValue({ ...task, task_id: liveTask.task_id });
  toggleHidden(false);
  await advanceTime(0);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText(i18n.t('proxy_workspace.completed_with_errors'))).toBeTruthy();
});

test('pending submissions are locked independently for each pool', async () => {
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([pool, { ...pool, name: 'Second' }]);
  const finish = new Map<string, (value: ProxyCheckTask) => void>();
  vi.mocked(proxyPoolsApi.createCheckTask).mockImplementation(
    (name) =>
      new Promise((resolve) => {
        finish.set(name, resolve);
      })
  );
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  const [one, two] = screen.getAllByRole('button', { name: i18n.t('proxy_pools.check_pool') });
  fireEvent.click(one);
  fireEvent.click(two);
  expect(one).toHaveProperty('disabled', true);
  expect(two).toHaveProperty('disabled', true);
  await act(async () => finish.get(pool.name)?.(task));
  expect(two).toHaveProperty('disabled', true);
  fireEvent.click(two);
  expect(proxyPoolsApi.createCheckTask).toHaveBeenCalledTimes(2);
  await act(async () => finish.get('Second')?.({ ...task, pool: 'Second' }));
});

test('history is lazy per visible row and shared with task filters and the history tab', async () => {
  const observed = new Set<Element>();
  let intersect!: (item: Element) => void;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = (target) =>
          callback(
            [{ target, isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver
          );
      }
      observe(target: Element) {
        observed.add(target);
      }
      unobserve(target: Element) {
        observed.delete(target);
      }
      disconnect() {
        observed.clear();
      }
    }
  );
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([pool, { ...pool, name: 'Second' }]);
  render(<ProxyPoolsPage />);
  const row = await screen.findByRole('article', { name: pool.name });
  expect(observed.has(row)).toBe(true);
  expect(proxyPoolsApi.getCheckTasks).not.toHaveBeenCalled();
  await act(async () => intersect(row));
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledExactlyOnceWith(
    pool.name,
    undefined,
    expect.any(AbortSignal)
  );
  fireEvent.click(tab('proxy_workspace.tasks'));
  await waitFor(() => expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(2));
  fireEvent.click(tab('proxy_pools.tabs.pools'));
  fireEvent.click(screen.getByRole('button', { name: /With issues 1/ }));
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(2);
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalled();
});

test('a typed ID-only 409 reads just that ID and defers polling until the next interval', async () => {
  vi.useFakeTimers();
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({
    status: 409,
    data: { code: 'proxy_check_task_active', task_id: liveTask.task_id },
  });
  render(<ProxyPoolsPage />);
  await advanceTime(0);
  fireEvent.click(button('proxy_pools.check_pool'));
  await advanceTime(0);
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledExactlyOnceWith(
    pool.name,
    liveTask.task_id,
    expect.any(AbortSignal)
  );
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledTimes(1);
  await advanceTime(1000);
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(2);
});

test('a failed conflict lookup retains its ID and never falls through to synchronous submission', async () => {
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({
    status: 409,
    data: { error: 'proxy_check_task_active', task_id: 'conflicting-id' },
  });
  vi.mocked(proxyPoolsApi.getCheckTask).mockRejectedValue({
    status: 404,
    data: { code: 'proxy_check_task_not_found' },
  });
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await waitFor(() =>
    expect(notify()).toHaveBeenCalledWith(
      i18n.t('proxy_workspace.conflict_unavailable', { id: 'conflicting-id' }),
      'warning'
    )
  );
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledExactlyOnceWith(
    pool.name,
    'conflicting-id',
    expect.any(AbortSignal)
  );
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
});

test('the polling snapshot must belong to the requested pool and task before updating progress', async () => {
  vi.useFakeTimers();
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValue([liveTask]);
  vi.mocked(proxyPoolsApi.getCheckTask)
    .mockResolvedValueOnce(task)
    .mockResolvedValueOnce({ ...task, task_id: liveTask.task_id, pool: 'Another' })
    .mockResolvedValue({ ...task, task_id: liveTask.task_id, failed: 0 });
  render(<ProxyPoolsPage />);
  await advanceTime(0);
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.queryByText(task.task_id)).toBeNull();
  await advanceTime(2000);
  expect(screen.getByText(liveTask.task_id)).toBeTruthy();
  expect(screen.queryByText('Another')).toBeNull();
  expect(notify()).not.toHaveBeenCalled();
  await advanceTime(4000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText(i18n.t('proxy_pools.task_status.completed'))).toBeTruthy();
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(3);
  expect(
    vi
      .mocked(proxyPoolsApi.getCheckTask)
      .mock.calls.every(([name, id]) => name === pool.name && id === liveTask.task_id)
  ).toBe(true);
});

test('a missing pool during history load leaves asynchronous submission available', async () => {
  vi.mocked(proxyPoolsApi.getCheckTasks).mockRejectedValue({
    status: 404,
    data: { code: 'proxy_pool_not_found' },
  });
  render(<ProxyPoolsPage />);
  expect((await screen.findByRole('alert')).textContent).toContain(
    i18n.t('proxy_workspace.pool_missing', { pool: pool.name })
  );
  fireEvent.click(button('proxy_pools.check_pool'));
  await waitFor(() => expect(proxyPoolsApi.createCheckTask).toHaveBeenCalledOnce());
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
  expect(screen.queryByText(i18n.t('proxy_pools.legacy_sync_warning'))).toBeNull();
});

test('after a connection change a delayed 409 cannot start a follow-up read on the new server', async () => {
  let reject!: (error: unknown) => void;
  vi.mocked(proxyPoolsApi.createCheckTask).mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      })
  );
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await act(async () => {
    useAuthStore.setState(({ connectionGeneration }) => ({
      connectionGeneration: connectionGeneration + 1,
    }));
    reject({
      status: 409,
      data: { code: 'proxy_check_task_active', task_id: liveTask.task_id, task: liveTask },
    });
  });
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalled();
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
  expect(notify()).not.toHaveBeenCalled();
});

test('a canceled summary overrides a failed raw snapshot and preserves its node details', async () => {
  const canceled = {
    ...task,
    status: 'failed' as const,
    error_code: 'proxy_check_failed',
    task_summary: {
      ...summary(task.task_id, 'canceled'),
      error: { code: 'proxy_check_canceled', message: 'The proxy check was canceled.' },
    },
  };
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValue([canceled]);
  render(<ProxyPoolsPage />);
  expect(await screen.findByText(i18n.t('proxy_workspace.canceled'))).toBeTruthy();
  fireEvent.click(tab('proxy_workspace.tasks'));
  expect(screen.getByText(i18n.t('management_tasks_api.proxy_check_canceled'))).toBeTruthy();
  expect(screen.queryByText(i18n.t('proxy_pools.task_status.failed'))).toBeNull();
  fireEvent.click(screen.getByText(i18n.t('proxy_workspace.results', { count: 2 })));
  expect(await screen.findByText('bad-entry')).toBeTruthy();
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalled();
});

test('an unversioned route miss still permits the existing synchronous fallback exactly once', async () => {
  vi.mocked(proxyPoolsApi.getCheckTasks).mockRejectedValue({
    status: 404,
    data: '404 page not found',
  });
  vi.mocked(proxyPoolsApi.checkPool).mockResolvedValue([]);
  render(<ProxyPoolsPage />);
  await screen.findByText(i18n.t('proxy_pools.legacy_sync_warning'));
  fireEvent.click(button('proxy_pools.check_pool'));
  await waitFor(() =>
    expect(proxyPoolsApi.checkPool).toHaveBeenCalledExactlyOnceWith(pool.name, 10)
  );
  expect(proxyPoolsApi.createCheckTask).not.toHaveBeenCalled();
});

test('a conflict with contradictory IDs never adopts either task', async () => {
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({
    status: 409,
    data: {
      code: 'proxy_check_task_active',
      task_id: 'another',
      task: liveTask,
      task_summary: summary(liveTask.task_id, 'running'),
    },
  });
  render(<ProxyPoolsPage />);
  await screen.findByText(pool.name);
  fireEvent.click(button('proxy_pools.check_pool'));
  await waitFor(() =>
    expect(notify()).toHaveBeenCalledWith(i18n.t('proxy_workspace.conflict_unresolved'), 'warning')
  );
  expect(proxyPoolsApi.getCheckTask).not.toHaveBeenCalled();
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
  expect(proxyPoolsApi.getCheckTasks).toHaveBeenCalledOnce();
});

test('the per-pool stop and backoff schedules are independent', async () => {
  vi.useFakeTimers();
  const second = { ...pool, name: 'Second' };
  vi.mocked(proxyPoolsApi.getPools).mockResolvedValue([pool, second]);
  vi.mocked(proxyPoolsApi.getCheckTasks).mockImplementation(async (name) => [
    { ...liveTask, pool: name, task_id: name },
  ]);
  vi.mocked(proxyPoolsApi.getCheckTask).mockImplementation(async (name) => {
    if (name === pool.name) throw { status: 503 };
    return { ...liveTask, pool: name, task_id: name };
  });
  render(<ProxyPoolsPage />);
  await advanceTime(0);
  await advanceTime(3000);
  const reads = vi.mocked(proxyPoolsApi.getCheckTask).mock.calls;
  expect(reads.filter(([name]) => name === pool.name)).toHaveLength(2);
  expect(reads.filter(([name]) => name === second.name)).toHaveLength(4);
  fireEvent.click(tab('proxy_pools.tabs.rules'));
  await advanceTime(12000);
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledTimes(6);
  expect(proxyPoolsApi.getHealthCheck).toHaveBeenCalledOnce();
});

test('leaving a pool workspace aborts the pending status read without canceling the job', async () => {
  vi.mocked(proxyPoolsApi.getCheckTasks).mockResolvedValue([liveTask]);
  vi.mocked(proxyPoolsApi.getCheckTask).mockReturnValue(new Promise(() => {}));
  const page = render(<ProxyPoolsPage />);
  await waitFor(() => expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledOnce());
  const signal = vi.mocked(proxyPoolsApi.getCheckTask).mock.calls[0][2];
  expect(signal?.aborted).toBe(false);
  page.unmount();
  expect(signal?.aborted).toBe(true);
});

test('refreshing the same pool retires a pending conflict lookup with no duplicate submission', async () => {
  vi.useFakeTimers();
  vi.mocked(proxyPoolsApi.createCheckTask).mockRejectedValue({
    status: 409,
    data: { code: 'proxy_check_task_active', task_id: liveTask.task_id },
  });
  let resolve!: (value: ProxyCheckTask) => void;
  vi.mocked(proxyPoolsApi.getCheckTask).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    })
  );
  render(<ProxyPoolsPage />);
  await advanceTime(0);
  fireEvent.click(button('proxy_pools.check_pool'));
  await advanceTime(0);
  const read = vi.mocked(proxyPoolsApi.getCheckTask).mock.calls[0][2];
  expect(read?.aborted).toBe(false);
  fireEvent.click(button('common.refresh'));
  await advanceTime(0);
  expect(read?.aborted).toBe(true);
  await act(async () => resolve(liveTask));
  await advanceTime(3000);
  expect(proxyPoolsApi.getCheckTask).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.createCheckTask).toHaveBeenCalledOnce();
  expect(proxyPoolsApi.checkPool).not.toHaveBeenCalled();
});
