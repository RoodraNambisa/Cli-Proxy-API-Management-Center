import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SystemPage } from '@/pages/SystemPage';
import i18n from '@/i18n';
import {
  chatGptWebApi,
  configApi,
  historyStorageApi,
  systemMetricsApi,
  versionApi,
} from '@/services/api';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { apiKeysApi } from '@/services/api/apiKeys';
import { apiClient } from '@/services/api/client';
import { logsApi } from '@/services/api/logs';
import { normalizeImageTaskListSnapshot } from '@/services/api/chatgptWeb';
import { normalizeSystemMetricsSnapshot } from '@/services/api/systemMetrics';
import {
  normalizeStartupStatus,
  normalizeStorageHistory,
  normalizeUsagePruneTask,
} from '@/services/api/historyStorage';
import {
  useAuthStore,
  useConfigStore,
  useModelsStore,
  useNotificationStore,
  useStartupStatusStore,
} from '@/stores';
import { StartupHistoryPanel } from './StartupHistoryPanel';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import cn from '@/i18n/locales/zh-CN.json';
import tw from '@/i18n/locales/zh-TW.json';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';

const initialAuth = useAuthStore.getState();
const initialConfig = useConfigStore.getState();
const initialNotifications = useNotificationStore.getState();
const ready = normalizeStartupStatus({ ready: true, status: 'ready', phase: 'ready' });
const active = {
  task_id: 'prune-active',
  status: 'running',
  processed: 4,
  detail_count_before: 60,
  task_summary: {
    id: 'prune-active',
    kind: 'usage_prune',
    status: 'running',
    progress: { processed: 12, total: 80 },
  },
};
const failed = {
  task_id: 'prune-failed',
  status: 'failed',
  safe_error_code: 'usage_storage_inspect_failed',
};
const history = (pending: unknown = null, recent: unknown[] = []) =>
  normalizeStorageHistory({
    usage: {
      detail_retention_days: 14,
      storage: { available: true, total_bytes: 4000 },
      prune_tasks: { active: pending, recent },
    },
    logs: { retention_days: 5, storage: { available: true, total_bytes: 600 } },
  });
const updateStatus = {
  disabled: false,
  autoUpdateDisabled: true,
  localExists: true,
  localHash: 'local',
  remoteHash: 'remote',
  localModifiedAt: '',
  remoteDigestAvailable: true,
  updateAvailable: true,
  updated: false,
  checkedAt: '',
  releaseUrl: '',
  assetUrl: '',
  error: '',
};
const labels = cn.system_info;
const logV2 = { raw: { 'log-management-v2-supported': true } };
const imageTask = normalizeImageTaskListSnapshot({
  active: 1,
  tasks: [{ id: 'image-a', status: 'running', stage: 'polling', canceling: false }],
});
function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  vi.stubGlobal('__APP_VERSION__', 'test-ui');
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    apiBase: 'http://system.test',
    serverVersion: 'v2.4.2',
    serverCommit: 'abc',
    connectionGeneration: 3,
  });
  useConfigStore.setState({ config: { raw: {} } });
  useStartupStatusStore.getState().reset();
  useNotificationStore.setState({ showNotification: vi.fn() });
  useNotificationStore.getState().hideConfirmation();
  vi.spyOn(historyStorageApi, 'getStartupStatus').mockResolvedValue(ready);
  vi.spyOn(historyStorageApi, 'getStorageHistory').mockResolvedValue(history());
  vi.spyOn(historyStorageApi, 'getUsagePruneTask').mockResolvedValue(
    normalizeUsagePruneTask(active)
  );
  vi.spyOn(configApi, 'getControlPanelUpdateStatus').mockResolvedValue(updateStatus);
  vi.spyOn(apiKeysApi, 'list').mockResolvedValue([]);
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({} as never);
  vi.spyOn(useModelsStore.getState(), 'fetchModels').mockResolvedValue([]);
  vi.spyOn(systemMetricsApi, 'get').mockResolvedValue(
    normalizeSystemMetricsSnapshot({
      chatgpt_web_image_in_flight: { active: 3, limit: 5, queued: 1 },
    })
  );
  vi.spyOn(chatGptWebApi, 'getImageTasks').mockResolvedValue({
    collected_at: '',
    active: 0,
    canceling: 0,
    active_over_15_minutes: 0,
    registry_capacity: 5,
    tasks: [],
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useAuthStore.setState(initialAuth);
  useConfigStore.setState(initialConfig);
  useNotificationStore.setState(initialNotifications);
  useStartupStatusStore.getState().reset();
});

describe('system workspace', () => {
  it('uses the sidebar title and displays only reported build information', async () => {
    useAuthStore.setState({ serverCommit: 'none', serverBuildDate: 'unknown' });
    render(<SystemPage />);
    await screen.findByText(labels.image_runtime.tasks_title);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(cn.console_find.system);
    expect(screen.queryByText(cn.footer.api_commit)).toBeNull();
    expect(screen.queryByText(cn.footer.build_date)).toBeNull();
    act(() => useAuthStore.setState({ serverCommit: 'ab1234', serverBuildDate: '2026-06-08' }));
    expect(screen.getByText('ab1234')).toBeTruthy();
    expect(screen.getByText(cn.footer.build_date)).toBeTruthy();
  });

  it('shares startup state and keeps image reads opt-in without restarting runtime polling', async () => {
    await useStartupStatusStore.getState().load(managementConnectionKey(useAuthStore.getState()));
    const timers = vi.spyOn(window, 'setInterval');
    const view = render(<SystemPage />);
    const summary = await screen.findByText(labels.image_runtime.tasks_title);
    expect(historyStorageApi.getStartupStatus).toHaveBeenCalledTimes(1);
    expect(historyStorageApi.getStorageHistory).toHaveBeenCalledTimes(1);
    expect(chatGptWebApi.getImageTasks).not.toHaveBeenCalled();
    expect(summary.closest('details')?.parentElement?.closest('details')).toBeNull();
    vi.mocked(chatGptWebApi.getImageTasks).mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(summary);
    await waitFor(() => expect(chatGptWebApi.getImageTasks).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(chatGptWebApi.getImageTasks).mock.calls[0][0];
    fireEvent.click(summary);
    await waitFor(() => expect(signal?.aborted).toBe(true));
    expect(systemMetricsApi.get).toHaveBeenCalledTimes(1);
    expect(timers.mock.calls.filter(([, delay]) => delay === 5000)).toHaveLength(1);
    view.unmount();
  });

  it('invalidates the pre-cancel poll and keeps cancellation pending until a fresh list arrives', async () => {
    vi.useFakeTimers();
    const stale = deferred<typeof imageTask>();
    const fresh = deferred<typeof imageTask>();
    const read = vi
      .mocked(chatGptWebApi.getImageTasks)
      .mockResolvedValueOnce(imageTask)
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise);
    const cancel = vi
      .spyOn(chatGptWebApi, 'cancelImageTask')
      .mockResolvedValue({ id: 'image-a', status: 'canceling' });
    render(<SystemPage />);
    await tick(0);
    fireEvent.click(screen.getByText(labels.image_runtime.tasks_title));
    await tick(0);
    await tick(5000);
    expect(read).toHaveBeenCalledTimes(2);
    const oldSignal = read.mock.calls[1][0];
    const button = screen.getByText(labels.image_runtime.task_cancel).closest('button')!;
    fireEvent.click(button);
    const confirm = useNotificationStore.getState().confirmation.options!.onConfirm;
    await act(async () => {
      await Promise.all([confirm(), confirm()]);
      await confirm();
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(oldSignal?.aborted).toBe(true);
    expect(read).toHaveBeenCalledTimes(3);
    await act(async () => stale.resolve(imageTask));
    expect(button.disabled).toBe(true);
    expect(screen.getByText(labels.image_runtime.task_canceling)).toBeTruthy();
    await act(async () => fresh.resolve(normalizeImageTaskListSnapshot({ tasks: [] })));
    expect(screen.queryByText('image-a')).toBeNull();
    expect(screen.getByText(labels.image_runtime.tasks_empty)).toBeTruthy();
  });

  it('allows another manual retry after closing an unsupported task list mid-request', async () => {
    const stale = deferred<typeof imageTask>();
    const read = vi
      .mocked(chatGptWebApi.getImageTasks)
      .mockRejectedValueOnce({ status: 404 })
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(imageTask);
    render(<SystemPage />);
    const title = await screen.findByText(labels.image_runtime.tasks_title);
    fireEvent.click(title);
    await screen.findByText(labels.image_runtime.tasks_unavailable);
    fireEvent.click(screen.getByText(labels.image_runtime.tasks_refresh));
    expect(read).toHaveBeenCalledTimes(2);
    fireEvent.click(title);
    await waitFor(() => expect(read.mock.calls[1][0]?.aborted).toBe(true));
    fireEvent.click(title);
    const retry = (await screen.findByText(labels.image_runtime.tasks_refresh)).closest('button')!;
    expect(retry.disabled).toBe(false);
    fireEvent.click(retry);
    await screen.findByText('image-a');
    await act(async () => stale.resolve(normalizeImageTaskListSnapshot({ tasks: [] })));
    expect(screen.getByText('image-a')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('ignores old cancellation results and confirmations after a connection change', async () => {
    const pending = deferred<{ id: string; status: string }>();
    const cancel = vi.spyOn(chatGptWebApi, 'cancelImageTask').mockReturnValue(pending.promise);
    vi.mocked(chatGptWebApi.getImageTasks).mockResolvedValueOnce(imageTask);
    render(<SystemPage />);
    fireEvent.click(await screen.findByText(labels.image_runtime.tasks_title));
    fireEvent.click(await screen.findByText(labels.image_runtime.task_cancel));
    const confirm = useNotificationStore.getState().confirmation.options!.onConfirm;
    let result: ReturnType<typeof confirm>;
    act(() => {
      result = confirm();
    });
    await act(async () => {
      useAuthStore.setState({ connectionGeneration: 4 });
    });
    await act(async () => {
      pending.resolve({ id: 'image-a', status: 'canceling' });
      await result;
      await confirm();
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(screen.queryByText('image-a')).toBeNull();
    expect(chatGptWebApi.getImageTasks).toHaveBeenCalledOnce();
    expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
  });

  it('polls the folded summary and labels actual phase samples without mounting detail tables', async () => {
    vi.useFakeTimers();
    const sample = (seconds: number) =>
      normalizeSystemMetricsSnapshot({
        runtime: { goroutines: seconds },
        image_request_phases: {
          metrics: { route_request_total: { count: 8 } },
          rolling: {
            available: seconds > 0,
            requested_window_seconds: 60,
            sample_seconds: seconds,
          },
        },
      });
    const read = vi
      .mocked(systemMetricsApi.get)
      .mockResolvedValueOnce(sample(0))
      .mockResolvedValueOnce(sample(5))
      .mockResolvedValueOnce(sample(62.5))
      .mockResolvedValue(sample(0));
    render(<SystemPage />);
    await tick(0);
    await tick(5000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByText(labels.metrics.goroutines + ' 5')).toBeTruthy();
    expect(screen.queryByTestId('image-runtime-metrics')).toBeNull();
    const title = screen.getByText(labels.metrics_title);
    fireEvent.click(title);
    await tick(0);
    const phases = screen.getByText(labels.image_runtime.phases).closest('summary')!;
    expect(phases.textContent).toContain('最近 5 秒');
    expect(phases.textContent).toContain(cn.system_workspace.sampling);
    expect(phases.textContent).not.toContain('60 秒');
    expect(screen.queryByText(labels.image_runtime.phase_note)).toBeNull();
    await tick(5000);
    expect(phases.textContent).toContain('最近 62.5 秒');
    expect(phases.textContent).not.toContain(cn.system_workspace.sampling);
    await tick(5000);
    expect(phases.textContent).toContain(cn.system_workspace.sampling);
    expect(phases.textContent).not.toContain('最近');
    fireEvent.click(title);
    await tick(0);
    await tick(5000);
    expect(screen.queryByTestId('image-runtime-metrics')).toBeNull();
    expect(read).toHaveBeenCalledTimes(5);
    expect(chatGptWebApi.getImageTasks).not.toHaveBeenCalled();
  });

  it('advances a running stage without another snapshot and stops on the final server duration', async () => {
    vi.useFakeTimers();
    const started = '2026-08-18T00:00:01Z';
    vi.setSystemTime(new Date('2026-08-18T00:00:04Z'));
    const running = normalizeStartupStatus({
      status: 'initializing',
      ready: false,
      updated_at: started,
      stages: [{ name: 'auth_store_load', status: 'running', started_at: started }],
    });
    vi.mocked(historyStorageApi.getStartupStatus).mockResolvedValue(running);
    render(<StartupHistoryPanel connected connectionKey="one" />);
    await tick(0);
    expect(screen.getByText('3,000 ms')).toBeTruthy();
    await tick(2000);
    expect(screen.getByText('5,000 ms')).toBeTruthy();
    act(() => useStartupStatusStore.setState({ snapshot: { ...running } }));
    await tick(1000);
    expect(screen.getByText('6,000 ms')).toBeTruthy();
    expect(historyStorageApi.getStartupStatus).toHaveBeenCalledOnce();
    act(() =>
      useStartupStatusStore.setState({
        snapshot: {
          ...ready,
          stages: [{ ...running.stages[0], status: 'completed', duration_milliseconds: 4200 }],
        },
      })
    );
    fireEvent.click(screen.getByText(labels.startup.title));
    await tick(2000);
    expect(screen.getByText('4,200 ms')).toBeTruthy();
    expect(screen.queryByText('8,000 ms')).toBeNull();
  });

  it('links the directory summary to log settings and request files', async () => {
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = within(await screen.findByTestId('history-storage'));
    expect(panel.getByText(labels.history_storage.logs_title).getAttribute('href')).toBe(
      '#/config?section=config-logging'
    );
    expect(panel.getByText(cn.observability_workspace.request_files).getAttribute('href')).toBe(
      '#/logs?tab=files'
    );
  });

  it('shows supported usage memory limits separately from the cleanup policy', async () => {
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = within(await screen.findByTestId('history-storage'));
    const system = cn.config_management.visual.sections.system;
    expect(panel.queryByText(system.usage_statistics_memory_max_details)).toBeNull();
    const load = (max: number, days: number) =>
      act(() => {
        useConfigStore.setState({
          config: normalizeConfigResponse({
            'usage-memory-retention-supported': true,
            'usage-statistics-memory-max-details': max,
            'usage-statistics-memory-retention-days': days,
            'usage-statistics-persistence-enabled': false,
          }),
        });
      });
    load(0, 0);
    const limit = panel.getByText(system.usage_statistics_memory_max_details);
    const days = panel.getByText(system.usage_statistics_memory_retention_days);
    expect(limit.getAttribute('href')).toBe('#/config?section=config-usage-memory-max-details');
    expect(days.getAttribute('href')).toBe('#/config?section=config-usage-memory-retention-days');
    expect(limit.closest('dt')?.nextElementSibling?.textContent).toBe('1,000,000');
    expect(days.closest('dt')?.nextElementSibling?.textContent).toBe(
      labels.history_storage.no_expiry
    );
    load(12345, 2);
    expect(limit.closest('dt')?.nextElementSibling?.textContent).toBe('12,345');
    expect(days.closest('dt')?.nextElementSibling?.textContent).toBe('2');
    const cleanup = panel.getAllByLabelText(labels.history_storage.older_than_days);
    expect(cleanup.map((input) => (input as HTMLInputElement).value)).toEqual(['14', '5']);
  });

  it('keeps progress, failures and boot issues visible while maintenance is folded', async () => {
    vi.mocked(historyStorageApi.getStartupStatus).mockResolvedValue(
      normalizeStartupStatus({
        ready: false,
        status: 'failed',
        phase: 'failed',
        stages: [{ name: 'auth_store_load', status: 'failed', error_code: 'read_failed' }],
        issues: [{ stage: 'auth_store_load', code: 'auth_store_load_failed', severity: 'error' }],
      })
    );
    const data = history(active, [failed]);
    data.usage.restore.status = 'failed';
    data.usage.restore.error_code = 'restore_failed';
    vi.mocked(historyStorageApi.getStorageHistory).mockResolvedValue(data);
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const progress = await screen.findByRole('progressbar');
    expect(progress.getAttribute('value')).toBe('12');
    expect(progress.getAttribute('max')).toBe('80');
    expect(screen.getByText(labels.history_storage.title).closest('details')?.open).toBe(false);
    for (const label of [
      'prune-active',
      'prune-failed',
      'read_failed',
      'restore_failed',
      labels.startup.issues.auth_store_load_failed,
    ]) {
      expect(screen.getByText(label).closest('details')).toBeNull();
    }
    expect(screen.getByText(labels.history_storage.cleanup_usage).closest('button')?.disabled).toBe(
      true
    );
  });

  it('does not regress task progress if a slow poll arrives after a newer storage read', async () => {
    vi.useFakeTimers();
    const pending = deferred<ReturnType<typeof normalizeUsagePruneTask>>();
    vi.mocked(historyStorageApi.getUsagePruneTask).mockReturnValueOnce(pending.promise);
    vi.mocked(historyStorageApi.getStorageHistory)
      .mockResolvedValueOnce(history(active))
      .mockResolvedValueOnce(
        history({
          ...active,
          task_summary: { ...active.task_summary, progress: { processed: 32, total: 80 } },
        })
      );
    render(<StartupHistoryPanel connected connectionKey="one" />);
    await tick(0);
    await tick(1000);
    const card = screen.getByText(labels.history_storage.title).closest('details')!;
    fireEvent.click(within(card).getByRole('button', { name: cn.common.refresh }));
    await tick(0);
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('32');
    await act(async () => pending.resolve(normalizeUsagePruneTask(active)));
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('32');
  });

  it('stops a missing task, retries from storage and never polls a finished task twice', async () => {
    vi.useFakeTimers();
    vi.mocked(historyStorageApi.getStorageHistory).mockResolvedValue(history(active));
    const read = vi.mocked(historyStorageApi.getUsagePruneTask);
    read.mockRejectedValueOnce({ status: 404 }).mockResolvedValueOnce(
      normalizeUsagePruneTask({
        task_id: 'prune-active',
        status: 'completed',
        pruned: 3,
        processed: 80,
        detail_count_before: 80,
      })
    );
    render(<StartupHistoryPanel connected connectionKey="one" />);
    await tick(0);
    await tick(1000);
    await tick(5000);
    expect(read).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: cn.system_workspace.retry_status }));
    await tick(0);
    await tick(1000);
    await tick(5000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('usage-prune-task').getAttribute('data-status')).toBe('completed');
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledTimes(1);
  });

  it('keeps the current ID across a different storage head and ignores a poll superseded by completion', async () => {
    vi.useFakeTimers();
    const pending = deferred<ReturnType<typeof normalizeUsagePruneTask>>();
    const read = vi
      .mocked(historyStorageApi.getUsagePruneTask)
      .mockReturnValueOnce(pending.promise);
    vi.mocked(historyStorageApi.getStorageHistory)
      .mockResolvedValueOnce(history(active))
      .mockResolvedValueOnce(history({ task_id: 'other', status: 'running' }))
      .mockResolvedValueOnce(
        history(null, [{ task_id: active.task_id, status: 'completed', pruned: 6 }])
      );
    render(<StartupHistoryPanel connected connectionKey="one" />);
    await tick(0);
    await tick(1000);
    const card = screen.getByText(labels.history_storage.title).closest('details')!;
    const refresh = within(card).getByRole('button', { name: cn.common.refresh });
    fireEvent.click(refresh);
    await tick(0);
    expect(screen.getByText(active.task_id)).toBeTruthy();
    expect(screen.queryByText('other')).toBeNull();
    fireEvent.click(refresh);
    await tick(0);
    expect(read.mock.calls[0][1]?.aborted).toBe(true);
    await act(async () => pending.resolve(normalizeUsagePruneTask(active)));
    await tick(5000);
    expect(read).toHaveBeenCalledOnce();
    expect(screen.getByTestId('usage-prune-task').getAttribute('data-status')).toBe('completed');
    const notify = useNotificationStore.getState().showNotification;
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(
      i18n.t('system_workspace.followed_cleanup_complete', { count: 6 }),
      'info'
    );
  });

  it('aborts the previous connection poll and ignores its late terminal result', async () => {
    vi.useFakeTimers();
    vi.mocked(historyStorageApi.getStorageHistory).mockResolvedValueOnce(history(active));
    let resolveRead!: (task: ReturnType<typeof normalizeUsagePruneTask>) => void;
    const read = vi.mocked(historyStorageApi.getUsagePruneTask).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        })
    );
    const view = render(<StartupHistoryPanel connected connectionKey="one" />);
    await tick(0);
    await tick(1000);
    const signal = read.mock.calls[0][1];
    view.rerender(<StartupHistoryPanel connected connectionKey="two" />);
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      resolveRead(
        normalizeUsagePruneTask({ task_id: 'prune-active', status: 'completed', pruned: 12 })
      )
    );
    await tick(5000);
    expect(screen.queryByTestId('usage-prune-task')).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
  });

  it('discards confirmations on connection change and blocks cleanup if startup becomes read-only', async () => {
    const prune = vi
      .spyOn(historyStorageApi, 'pruneUsage')
      .mockResolvedValue(normalizeUsagePruneTask(active));
    const view = render(<StartupHistoryPanel connected connectionKey="one" />);
    const historyPanel = await screen.findByTestId('history-storage');
    fireEvent.click(screen.getByText(labels.history_storage.title));
    fireEvent.click(within(historyPanel).getByText(cn.system_workspace.usage_cleanup));
    const clean = within(historyPanel).getByText(labels.history_storage.cleanup_usage);
    fireEvent.click(clean);
    const first = useNotificationStore.getState().confirmation.options!;
    act(() =>
      useStartupStatusStore.setState({
        snapshot: { ...ready, status: 'initializing', ready: false },
      })
    );
    await act(async () => first.onConfirm());
    expect(prune).not.toHaveBeenCalled();
    act(() => useStartupStatusStore.setState({ snapshot: ready }));
    fireEvent.click(clean);
    const second = useNotificationStore.getState().confirmation.options!;
    view.rerender(<StartupHistoryPanel connected connectionKey="two" />);
    await act(async () => second.onConfirm());
    expect(prune).not.toHaveBeenCalled();
  });

  it('requires a versioned directory preview and refreshes the summary after partial removal', async () => {
    useConfigStore.setState({ config: logV2 });
    const legacy = vi.spyOn(historyStorageApi, 'pruneLogs').mockRejectedValue(new Error());
    const preview = { matched_files: 3, matched_bytes: 480, protected_files: 1, version: 'v3' };
    vi.spyOn(logsApi, 'previewPrune').mockResolvedValue(preview);
    const prune = vi.spyOn(logsApi, 'prune').mockResolvedValue({
      ...preview,
      removed_files: 2,
      removed_bytes: 400,
      failed_files: 1,
    });
    const storage = vi.mocked(historyStorageApi.getStorageHistory);
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = within(await screen.findByTestId('history-storage'));
    fireEvent.click(screen.getByText(labels.history_storage.title));
    expect(panel.queryByText(labels.history_storage.cleanup_logs)).toBeNull();
    expect(panel.getByText(labels.history_storage.cleanup_usage)).toBeTruthy();
    fireEvent.click(panel.getByText(cn.system_workspace.logs_cleanup));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('早于多少天'), { target: { value: '5' } });
    fireEvent.click(dialog.getByText('预览清理范围'));
    expect(await dialog.findByText('将删除 · 3 · 480 B')).toBeTruthy();
    expect(dialog.getByText('受保护文件 · 1')).toBeTruthy();
    const rules = { kind: 'all', older_than_days: 5, max_storage_megabytes: 0 };
    expect(logsApi.previewPrune).toHaveBeenCalledWith(rules, expect.any(AbortSignal));
    expect(prune).not.toHaveBeenCalled();
    const next = history();
    next.logs.storage.total_bytes = 200;
    storage.mockResolvedValueOnce(next);
    fireEvent.click(dialog.getByText('确认永久删除'));
    expect(await panel.findByText('200 B')).toBeTruthy();
    expect(dialog.getByText('删除失败 · 1')).toBeTruthy();
    expect(prune).toHaveBeenCalledWith({ ...rules, version: 'v3' }, expect.any(AbortSignal));
    expect(legacy).not.toHaveBeenCalled();
    expect(storage).toHaveBeenCalledTimes(2);
    expect(storage.mock.calls[1][0]).toBe(storage.mock.calls[0][0]);
    expect(historyStorageApi.getStartupStatus).toHaveBeenCalledOnce();
  });

  it('invalidates legacy confirmation when preview becomes required and never falls back on denial', async () => {
    const legacy = vi.spyOn(historyStorageApi, 'pruneLogs').mockRejectedValue(new Error());
    vi.spyOn(logsApi, 'previewPrune').mockRejectedValue({ status: 403 });
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = within(await screen.findByTestId('history-storage'));
    fireEvent.click(screen.getByText(labels.history_storage.title));
    fireEvent.click(panel.getByText(cn.system_workspace.logs_cleanup));
    fireEvent.click(panel.getByText(labels.history_storage.cleanup_logs));
    const stale = useNotificationStore.getState().confirmation.options!.onConfirm;
    act(() => useConfigStore.setState({ config: logV2 }));
    await act(async () => stale());
    expect(legacy).not.toHaveBeenCalled();
    fireEvent.click(panel.getByText(cn.system_workspace.logs_cleanup));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('checkbox'));
    fireEvent.click(dialog.getByText('预览清理范围'));
    expect(await dialog.findByText('无权访问此日志')).toBeTruthy();
    expect(dialog.queryByText('确认永久删除')).toBeNull();
    expect(panel.queryByText(labels.history_storage.cleanup_logs)).toBeNull();
    expect(legacy).not.toHaveBeenCalled();
  });

  it('retires log cleanup on read-only startup, role or instance changes', async () => {
    useConfigStore.setState({ config: logV2 });
    const preview = vi.spyOn(logsApi, 'previewPrune').mockReturnValue(new Promise(() => {}));
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = within(await screen.findByTestId('history-storage'));
    fireEvent.click(screen.getByText(labels.history_storage.title));
    const open = () => {
      fireEvent.click(panel.getByText(cn.system_workspace.logs_cleanup));
      expect(screen.getByRole('dialog')).toBeTruthy();
    };
    open();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByText('预览清理范围'));
    act(() => useStartupStatusStore.setState({ snapshot: { ...ready, ready: false } }));
    expect(preview.mock.calls[0][1]?.aborted).toBe(true);
    act(() => useStartupStatusStore.setState({ snapshot: ready }));
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    act(() => useConfigStore.setState({ config: { ...logV2, runtimeRole: 'sentinel-solver' } }));
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => useConfigStore.setState({ config: logV2 }));
    open();
    act(() => useAuthStore.setState({ serverIdMismatch: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel.getAllByLabelText(labels.history_storage.older_than_days)).toHaveLength(1);
    act(() => useAuthStore.setState({ serverIdMismatch: false }));
    open();
    act(() => useAuthStore.setState({ connectionGeneration: 4 }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel.queryByText(cn.system_workspace.logs_cleanup)).toBeNull();
  });

  it('waits for the logging capability and rejects a client replacement before opening', async () => {
    useConfigStore.setState({ config: null, loading: true });
    const first = { ...apiClient.captureConnection(), generation: 1 };
    const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = within(await screen.findByTestId('history-storage'));
    fireEvent.click(screen.getByText(labels.history_storage.title));
    expect(panel.getAllByLabelText(labels.history_storage.older_than_days)).toHaveLength(1);
    act(() => useConfigStore.setState({ config: logV2, loading: false }));
    capture.mockReturnValue({ ...first, generation: 2 });
    fireEvent.click(panel.getByText(cn.system_workspace.logs_cleanup));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('retires only the storage request owned by the detached panel', async () => {
    const pending = deferred<ReturnType<typeof history>>();
    const read = vi
      .mocked(historyStorageApi.getStorageHistory)
      .mockReturnValueOnce(pending.promise);
    const view = render(<StartupHistoryPanel connected connectionKey="one" />);
    expect(read.mock.calls[0][1]?.aborted).toBe(false);
    view.rerender(<StartupHistoryPanel connected connectionKey="two" />);
    expect(read.mock.calls[0][1]?.aborted).toBe(true);
    expect(read.mock.calls[1][1]?.aborted).toBe(false);
    const stale = history();
    stale.logs.storage.total_bytes = 500;
    await act(async () => pending.resolve(stale));
    expect(await screen.findByTestId('history-storage')).toBeTruthy();
    expect(screen.queryByText('500 B')).toBeNull();
    view.unmount();
    expect(read.mock.calls[1][1]?.aborted).toBe(true);
  });

  it('discards an old log cleanup prompt and binds cleanup and reload to the displayed server', async () => {
    const first = { apiBase: 'https://first.invalid', managementKey: '', timeout: 2500 };
    const second = { ...first, apiBase: 'https://second.invalid' };
    const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
    const storage = vi.mocked(historyStorageApi.getStorageHistory);
    const prune = vi.spyOn(historyStorageApi, 'pruneLogs').mockResolvedValue({
      removed_files: 3,
      removed_bytes: 600,
      failed_files: 0,
      before: history().logs.storage,
      after: { ...history().logs.storage, total_bytes: 0 },
    });
    const openPrompt = async () => {
      const panel = within(await screen.findByTestId('history-storage'));
      fireEvent.click(screen.getByText(labels.history_storage.title));
      fireEvent.click(panel.getByText(cn.system_workspace.logs_cleanup));
      fireEvent.click(panel.getByText(labels.history_storage.cleanup_logs));
      return useNotificationStore.getState().confirmation.options!.onConfirm;
    };
    const view = render(<StartupHistoryPanel connected connectionKey="one" />);
    const stale = await openPrompt();
    expect(storage.mock.calls[0][0]).toBe(first);
    capture.mockReturnValue(second);
    view.rerender(<StartupHistoryPanel connected connectionKey="two" />);
    const current = await openPrompt();
    await act(async () => stale());
    expect(prune).not.toHaveBeenCalled();
    expect(storage.mock.calls[1][0]).toBe(second);
    capture.mockReturnValue(first);
    await act(async () => current());
    expect(prune).toHaveBeenCalledOnce();
    expect(prune).toHaveBeenCalledWith({ older_than_days: 5, max_storage_megabytes: 0 }, second);
    expect(prune.mock.calls[0][1]).toBe(second);
    expect(storage).toHaveBeenCalledTimes(3);
    expect(storage.mock.calls[2][0]).toBe(second);
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      i18n.t('system_info.history_storage.cleanup_success', { count: 3 }),
      'success'
    );
  });

  it('keeps automatic update check failures local to the version panel', async () => {
    vi.spyOn(configApi, 'getControlPanelUpdateStatus').mockRejectedValue(
      new Error('fixture offline')
    );
    render(<SystemPage />);
    await screen.findByText(labels.control_panel_update_error);
    expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(labels.control_panel_update_title));
    expect((await screen.findByRole('alert')).textContent).toContain('fixture offline');
    fireEvent.click(screen.getByRole('button', { name: labels.control_panel_update_check_button }));
    await waitFor(() =>
      expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
        labels.control_panel_update_check_failed,
        'error'
      )
    );
  });

  it('keeps separate API and panel checks and shows the panel version as text', async () => {
    const server = vi
      .spyOn(versionApi, 'checkLatest')
      .mockResolvedValue({ latest_version: 'v2.4.3' });
    const install = vi
      .spyOn(configApi, 'updateControlPanel')
      .mockResolvedValue({ ...updateStatus, updated: true, updateAvailable: false });
    render(<SystemPage />);
    await screen.findByText(labels.control_panel_update_available);
    expect(server).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: labels.version_check_button }));
    await screen.findByText(/v2.4.3/);
    expect(configApi.getControlPanelUpdateStatus).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(labels.control_panel_update_title));
    fireEvent.click(screen.getByRole('button', { name: labels.control_panel_update_button }));
    await screen.findByText(labels.control_panel_update_success_refresh);
    expect(install).toHaveBeenCalledOnce();
    expect(screen.getByText('test-ui').closest('button')).toBeNull();
  });

  it('resumes a concurrent cleanup from its conflict snapshot without a second submission or history read', async () => {
    const prune = vi.spyOn(historyStorageApi, 'pruneUsage').mockRejectedValue({
      status: 409,
      data: {
        code: 'usage_prune_in_progress',
        task_id: active.task_id,
        task_summary: active.task_summary,
      },
    });
    render(<StartupHistoryPanel connected connectionKey="one" />);
    const panel = await screen.findByTestId('history-storage');
    fireEvent.click(screen.getByText(labels.history_storage.title));
    fireEvent.click(within(panel).getByText(cn.system_workspace.usage_cleanup));
    fireEvent.click(within(panel).getByText(labels.history_storage.cleanup_usage));
    const confirmation = useNotificationStore.getState().confirmation.options!;
    await act(async () => confirmation.onConfirm());
    await act(async () => confirmation.onConfirm());
    expect(prune).toHaveBeenCalledOnce();
    expect(historyStorageApi.getStorageHistory).toHaveBeenCalledOnce();
    expect(screen.getByRole('progressbar').getAttribute('max')).toBe('80');
    expect(screen.getByText(active.task_id).closest('details')).toBeNull();
    expect(
      within(panel).getByText(labels.history_storage.cleanup_usage).closest('button')?.disabled
    ).toBe(true);
  });

  it.each(['snapshot', 'id only', 'accepted'])(
    'tracks the exact cleanup and reports its own outcome for %s',
    async (mode) => {
      vi.useFakeTimers();
      const scope = { apiBase: 'http://server-a.test', managementKey: '', timeout: 5000 };
      vi.spyOn(apiClient, 'captureConnection').mockReturnValue(scope);
      const own = mode === 'accepted';
      const policy = { older_than_days: own ? 7 : 90, max_storage_megabytes: 0 };
      const running = { ...active, policy };
      const done = normalizeUsagePruneTask({
        task_id: active.task_id,
        status: 'completed',
        policy,
        processed: 80,
        pruned: 3,
      });
      const prune = vi.spyOn(historyStorageApi, 'pruneUsage');
      if (own) prune.mockResolvedValue(normalizeUsagePruneTask(running));
      else
        prune.mockRejectedValue({
          status: 409,
          data: {
            code: 'usage_prune_in_progress',
            task_id: active.task_id,
            ...(mode === 'snapshot' ? { task: running, task_summary: active.task_summary } : {}),
          },
        });
      const read = vi.mocked(historyStorageApi.getUsagePruneTask).mockResolvedValue(done);
      const storage = vi.mocked(historyStorageApi.getStorageHistory);
      const notify = useNotificationStore.getState().showNotification;
      render(<StartupHistoryPanel connected connectionKey="one" />);
      await tick(0);
      expect(storage.mock.calls[0][0]).toBe(scope);
      const panel = within(screen.getByTestId('history-storage'));
      fireEvent.click(screen.getByText(labels.history_storage.title));
      fireEvent.click(panel.getByText(cn.system_workspace.usage_cleanup));
      fireEvent.change(panel.getAllByLabelText(labels.history_storage.older_than_days)[0], {
        target: { value: '7' },
      });
      fireEvent.click(panel.getByText(labels.history_storage.cleanup_usage));
      await act(async () => useNotificationStore.getState().confirmation.options!.onConfirm());
      expect(prune).toHaveBeenCalledWith({ older_than_days: 7, max_storage_megabytes: 0 }, scope);
      expect(prune.mock.calls[0][1]).toBe(scope);
      expect(storage).toHaveBeenCalledOnce();
      expect(screen.getByText(active.task_id)).toBeTruthy();
      if (!own)
        expect(notify).toHaveBeenCalledWith(cn.system_workspace.cleanup_conflict, 'warning');
      if (mode === 'snapshot') expect(screen.getByText('保留 90 天')).toBeTruthy();
      await tick(1000);
      await tick(5000);
      expect(read).toHaveBeenCalledWith(active.task_id, expect.any(AbortSignal), scope);
      expect(read.mock.calls[0][2]).toBe(scope);
      expect(read).toHaveBeenCalledOnce();
      expect(prune).toHaveBeenCalledOnce();
      expect(storage).toHaveBeenCalledTimes(2);
      expect(storage.mock.calls[1][0]).toBe(scope);
      const task = screen.getByTestId('usage-prune-task');
      expect(task.getAttribute('data-status')).toBe('completed');
      expect(within(task).getByText(own ? '保留 7 天' : '保留 90 天')).toBeTruthy();
      expect(notify).toHaveBeenCalledTimes(2);
      if (own) {
        expect(notify).toHaveBeenCalledWith(
          i18n.t('system_info.history_storage.cleanup_success', { count: 3 }),
          'success'
        );
      } else {
        expect(notify).toHaveBeenCalledWith(
          i18n.t('system_workspace.followed_cleanup_complete', { count: 3 }),
          'info'
        );
        expect(notify).not.toHaveBeenCalledWith(expect.anything(), 'success');
      }
    }
  );

  it('keeps the local login cleanup behind confirmation and ignores an obsolete prompt', async () => {
    const logout = vi.spyOn(useAuthStore.getState(), 'logout').mockImplementation(() => {});
    render(<SystemPage />);
    await screen.findByTestId('history-storage');
    const title = screen.getByText(labels.clear_login_title);
    expect(title.closest('details')?.open).toBe(false);
    fireEvent.click(title);
    fireEvent.click(screen.getByRole('button', { name: labels.clear_login_button }));
    const confirmation = useNotificationStore.getState().confirmation.options!;
    expect(confirmation.variant).toBe('danger');
    expect(logout).not.toHaveBeenCalled();
    await act(async () => {
      useAuthStore.setState({ connectionGeneration: 4 });
    });
    await act(async () => confirmation.onConfirm());
    expect(logout).not.toHaveBeenCalled();
  });

  it('uses the same translations and variables across the four locales', () => {
    const fields = (values: Record<string, string>) =>
      Object.entries(values).map(([key, value]) => [key, value.match(/{{\w+}}/g) ?? []]);
    for (const locale of [tw, en, ru])
      expect(fields(locale.system_workspace)).toEqual(fields(cn.system_workspace));
  });
});
