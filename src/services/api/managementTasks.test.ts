import { describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { apiClient } from './client';
import { chatGptWebApi } from './chatgptWeb';
import { historyStorageApi, normalizeStorageHistory } from './historyStorage';
import {
  ManagementTaskError,
  managementTaskError,
  managementTasksApi,
  normalizeManagementTask,
} from './managementTasks';
import { proxyPoolsApi } from './proxyPools';

const first = { apiBase: 'https://first.invalid/v0/management', managementKey: '', timeout: 2000 };
const second = { ...first, apiBase: 'https://second.invalid/v0/management' };
const account = { kind: 'account_info_refresh' } as const;
const proxy = { kind: 'proxy_pool_check', pool: 'pool A' } as const;
const usage = { kind: 'usage_prune' } as const;
const policy = { older_than_days: 10, max_storage_megabytes: 0 };
const running = { task_id: 'existing/1', status: 'running' };
const activeSummary = {
  id: running.task_id,
  status: 'running',
  terminal: false,
  cancelable: false,
  progress: { processed: 2, total: 4, failed: 1 },
};
const notFound = { status: 404, data: { code: 'usage_prune_task_not_found', error: 'not found' } };

describe('management task contract', () => {
  it('forwards the selected credential revisions without retaining them in the task', async () => {
    const post = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({
      id: 'account/revisions',
      state: 'completed',
      total: 1,
      processed: 1,
    });
    const batch = {
      names: ['selected.json'],
      force: true,
      credential_revisions: { 'selected.json': 'original-version' },
    };
    const task = await managementTasksApi.submit({ ...account, ...batch });
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      '/chatgpt-web/account-info/refresh-tasks',
      batch
    );
    expect(JSON.stringify(task)).not.toMatch(/selected.json|original-version/);
  });

  it('uses the same submit/get/cancel API for refresh and waits for canceling to finish', async () => {
    const start = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({
      id: 'account/1',
      state: 'running',
      total: 3,
      processed: 1,
      partial: 1,
      succeeded: 1,
      results: [{ name: 'private.json', error: 'private item' }],
    });
    const cancel = vi.spyOn(apiClient, 'deleteAtConnection').mockResolvedValue({
      id: 'account/1',
      state: 'canceling',
      total: 3,
    });
    const done = { id: 'account/1', state: 'canceled', canceled: 3, total: 3, processed: 3 };
    const otherConnection = vi.spyOn(apiClient, 'get').mockResolvedValue(done);
    let release!: (task: unknown) => void;
    const stale = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockReturnValueOnce(stale)
      .mockResolvedValue(done);
    const task = await managementTasksApi.submit({ ...account, names: ['private.json'] });
    expect(start).toHaveBeenCalledWith(
      expect.anything(),
      '/chatgpt-web/account-info/refresh-tasks',
      {
        names: ['private.json'],
        force: false,
      }
    );
    expect(task).toMatchObject({
      id: 'account/1',
      status: 'running',
      terminal: false,
      cancelable: true,
      progress: { processed: 1, total: 3, partial: 1, succeeded: 1 },
    });
    expect(JSON.stringify(task)).not.toContain('private');
    const beforeCancel = managementTasksApi.get(task);
    const pending = await managementTasksApi.cancel(task);
    expect(cancel).toHaveBeenCalledWith(
      expect.anything(),
      '/chatgpt-web/account-info/refresh-tasks/account%2F1'
    );
    expect(pending).toMatchObject({ status: 'canceling', terminal: false, cancelable: false });
    await expect(managementTasksApi.cancel(pending)).rejects.toMatchObject({
      code: 'task_not_cancelable',
    });
    const afterCancel = managementTasksApi.get(pending);
    release({ id: task.id, state: 'running' });
    await beforeCancel;
    await expect(afterCancel).resolves.toMatchObject({
      status: 'canceled',
      terminal: true,
      cancelable: false,
      progress: { canceled: 3 },
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(otherConnection).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('preserves a new proxy summary and shares the existing service read without caching', async () => {
    const task_summary = { ...activeSummary, kind: proxy.kind };
    const body = { task: { ...running, completed: 0 }, task_summary };
    const post = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(body);
    const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(body);
    const created = await managementTasksApi.submit({ ...proxy, sample: 3 });
    expect(created).toMatchObject({ ...activeSummary, ...proxy });
    expect(post).toHaveBeenCalledWith(expect.anything(), '/proxy-pools/pool%20A/check-tasks', {
      sample: 3,
    });
    const [raw, summary] = await Promise.all([
      proxyPoolsApi.getCheckTask(proxy.pool, created.id),
      managementTasksApi.get(created),
    ]);
    expect(raw).toEqual({ ...body.task, task_summary });
    expect(summary).toEqual(created);
    expect(get).toHaveBeenCalledTimes(1);
    await managementTasksApi.get(created);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith(
      expect.anything(),
      '/proxy-pools/pool%20A/check-tasks/existing%2F1',
      { signal: apiClient.sessionSignal }
    );
  });

  it('retains cleanup history, supports synchronous cleanup and rejects malformed successes', async () => {
    const task_summary = {
      ...activeSummary,
      kind: usage.kind,
      progress: { processed: 0, total: null },
    };
    const active = { ...running, task_summary };
    const post = vi
      .spyOn(apiClient, 'postAtConnection')
      .mockResolvedValueOnce(active)
      .mockResolvedValueOnce({
        saved: true,
        size_bytes: 7,
        pruned: 2,
        detail_count_before: 80,
        detail_count_after: 78,
      })
      .mockResolvedValueOnce({ error: 'unexpected' })
      .mockResolvedValueOnce({ task_id: 'bad', status: 'unexpected' });
    await expect(managementTasksApi.submit({ ...usage, ...policy })).resolves.toMatchObject(
      task_summary
    );
    expect(post).toHaveBeenCalledWith(expect.anything(), '/usage/prune', policy);
    const history = normalizeStorageHistory({ usage: { prune_tasks: { active } } });
    expect(history.usage.prune_tasks.active).toMatchObject({ task_summary });
    const sync = await managementTasksApi.submit({ ...usage, ...policy });
    expect(sync).toMatchObject({
      terminal: true,
      status: 'completed',
      id: '',
      progress: { processed: 80, total: 80 },
    });
    await expect(managementTasksApi.get(sync)).rejects.toMatchObject({
      code: 'invalid_task_response',
    });
    for (let i = 0; i < 2; i++) {
      await expect(managementTasksApi.submit({ ...usage, ...policy })).rejects.toMatchObject({
        code: 'invalid_task_response',
      });
    }
  });

  it.each([
    {
      request: { ...proxy, sample: 10 },
      code: 'proxy_check_task_active',
      body: { error: 'proxy_check_task_active', task_id: running.task_id, task: running },
      lookup: { task: { ...running, completed: 1, total: 1, failed: 1, status: 'completed' } },
      status: 'completed_with_errors',
      failure: 'proxy_check_incomplete',
    },
    {
      request: { ...usage, ...policy },
      code: 'usage_prune_in_progress',
      body: {
        code: 'usage_prune_in_progress',
        task_id: running.task_id,
        task: running,
        task_summary: { ...activeSummary, kind: usage.kind },
      },
      lookup: { ...running, status: 'failed', safe_error_code: 'usage_storage_inspect_failed' },
      status: 'failed',
      failure: 'usage_storage_inspect_failed',
    },
  ])(
    'rejects $code but can follow the original ID with one GET',
    async ({ request, body, lookup, status, failure, code }) => {
      const post = vi
        .spyOn(apiClient, 'postAtConnection')
        .mockRejectedValue({ status: 409, data: body, code: 'ERR_BAD_REQUEST' });
      const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(lookup);
      const remove = vi.spyOn(apiClient, 'deleteAtConnection');
      const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
      const error = await managementTasksApi.submit(request).catch((err: unknown) => err);
      capture.mockReturnValue(second);
      expect(error).toBeInstanceOf(ManagementTaskError);
      if (!(error instanceof ManagementTaskError) || !error.activeTask)
        throw new Error('Missing active task');
      expect(error).toMatchObject({
        status: 409,
        code,
        activeTask: { id: running.task_id, kind: request.kind },
      });
      expect(error.message).not.toBe(code);
      expect(get).not.toHaveBeenCalled();
      await expect(managementTasksApi.cancel(error.activeTask)).rejects.toMatchObject({
        code: 'task_not_cancelable',
      });
      const result = await managementTasksApi.get(error.activeTask);
      expect(result).toMatchObject({
        terminal: true,
        status,
        error: { code: failure, message: expect.any(String) },
      });
      expect(post).toHaveBeenCalledTimes(1);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get.mock.calls[0][0]).toBe(first);
      expect(remove).not.toHaveBeenCalled();
    }
  );

  it('does not invent tasks for business conflicts and preserves ID-only legacy conflicts', () => {
    for (const [target, code] of [
      [account, 'account_info_auto_refresh_disabled'],
      [usage, 'usage_restore_in_progress'],
      [usage, 'usage_history_not_loaded'],
      [usage, 'usage_history_changed'],
    ] as const) {
      const error = managementTaskError(target, {
        status: 409,
        data: { code, task_id: 'irrelevant' },
      });
      expect(error).toMatchObject({ status: 409, code });
      expect(error.activeTask).toBeUndefined();
    }
    const error = managementTaskError(usage, {
      status: 409,
      details: { code: 'usage_prune_in_progress', task_id: 'old' },
    });
    expect(error.activeTask).toEqual({ ...usage, id: 'old' });
    expect(
      managementTaskError(proxy, { status: 503, data: { error: 'proxy_check_task_capacity' } })
    ).toMatchObject({
      code: 'proxy_check_task_capacity',
      status: 503,
      activeTask: undefined,
    });
  });

  it('isolates concurrent reads by connection and signal, then releases failed requests', async () => {
    const get = vi.spyOn(apiClient, 'getAtConnection').mockRejectedValue(notFound);
    const capture = vi.spyOn(apiClient, 'captureConnection');
    const scope = { apiBase: 'fixture', managementKey: '', timeout: 2000 };
    capture.mockReturnValueOnce(scope).mockReturnValue({ ...scope, apiBase: 'other' });
    const read = (signal?: AbortSignal) => managementTasksApi.get({ ...usage, id: 'test' }, signal);
    await Promise.allSettled([read(), read(), read(new AbortController().signal), read()]);
    expect(get).toHaveBeenCalledTimes(3);
    await expect(read()).rejects.toMatchObject({ code: 'usage_prune_task_not_found', status: 404 });
    get.mockResolvedValue({ ...running, task_id: 'test' });
    await expect(historyStorageApi.getUsagePruneTask('test')).resolves.toMatchObject({
      task_id: 'test',
    });
    expect(get).toHaveBeenCalledTimes(5);
  });

  it('pins requests before dispatch and keeps subsequent reads on their originating server', async () => {
    const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
    const response = { task_id: 'same-id', status: 'running' };
    const post = vi
      .spyOn(apiClient, 'postAtConnection')
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({ task: response })
      .mockResolvedValueOnce(response);
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({ task: response })
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(response);
    const started = managementTasksApi.submit({ ...usage, ...policy });
    const checked = managementTasksApi.submit(proxy);
    capture.mockReturnValue(second);
    const other = await managementTasksApi.submit({ ...usage, ...policy });
    const [prune, check] = await Promise.all([started, checked]);
    const [next] = await Promise.all([
      managementTasksApi.get(prune),
      managementTasksApi.get(check),
      managementTasksApi.get(other),
    ]);
    await managementTasksApi.get(next);
    expect(post.mock.calls.map(([scope]) => scope)).toEqual([first, first, second]);
    expect(get.mock.calls.map(([scope]) => scope)).toEqual([first, first, second, first]);
    expect(JSON.stringify([prune, next, check, other])).not.toMatch(
      /managementKey|apiBase|\.invalid/
    );
  });

  it('keeps the binding across transient DELETE failures and canceling until a terminal read', async () => {
    const id = 'cancel-retry';
    const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
    vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ id, state: 'running' });
    const remove = vi
      .spyOn(apiClient, 'deleteAtConnection')
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ id, state: 'canceling' });
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockResolvedValueOnce({ id, state: 'running' })
      .mockResolvedValueOnce({ id, state: 'canceled' })
      .mockResolvedValueOnce({ id, state: 'canceled' });
    const task = await managementTasksApi.submit({ ...account, names: ['fixture.json'] });
    capture.mockReturnValue(second);
    await expect(managementTasksApi.cancel(task)).rejects.toMatchObject({ status: 503 });
    await chatGptWebApi.getAccountInfoRefreshTask(id);
    const canceling = await managementTasksApi.cancel(task);
    await expect(managementTasksApi.get(canceling)).resolves.toMatchObject({ status: 'canceled' });
    await chatGptWebApi.getAccountInfoRefreshTask(id);
    expect(remove.mock.calls.map(([scope]) => scope)).toEqual([first, first]);
    expect(get.mock.calls.map(([scope]) => scope)).toEqual([first, first, second]);
  });

  it('releases an ID binding on DELETE 404 from an equivalent connection snapshot', async () => {
    const id = 'gone-on-cancel';
    vi.spyOn(apiClient, 'captureConnection').mockReturnValue(second);
    vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ id, state: 'running' });
    vi.spyOn(apiClient, 'deleteAtConnection').mockRejectedValue({ status: 404 });
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockResolvedValue({ id, state: 'completed' });
    await chatGptWebApi.startAccountInfoRefreshTask(['fixture.json'], false, first);
    await expect(
      chatGptWebApi.cancelAccountInfoRefreshTask(id, undefined, { ...first })
    ).rejects.toMatchObject({ status: 404 });
    await chatGptWebApi.getAccountInfoRefreshTask(id);
    expect(get.mock.calls[0][0]).toBe(second);
  });

  it('isolates cancellation and pending reads of the same account task ID across connections', async () => {
    const id = 'shared-account-id';
    const task = { id, state: 'running' };
    vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(task);
    const a = await managementTasksApi.submit({ ...account, names: ['a.json'] }, first);
    const b = await managementTasksApi.submit({ ...account, names: ['b.json'] }, second);
    let release!: (value: unknown) => void;
    const pending = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const get = vi.spyOn(apiClient, 'getAtConnection').mockReturnValue(pending);
    const remove = vi.spyOn(apiClient, 'deleteAtConnection').mockRejectedValue({ status: 404 });
    const read = managementTasksApi.get(b);
    await expect(managementTasksApi.cancel(a)).rejects.toMatchObject({ status: 404 });
    const shared = chatGptWebApi.getAccountInfoRefreshTask(id);
    release({ id, state: 'completed' });
    await Promise.all([read, shared]);
    expect(remove.mock.calls[0][0]).toBe(first);
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][0]).toBe(second);
  });

  it('keeps ID-only refresh calls on the right service after failed cancellation of a shared ID', async () => {
    const id = 'overlapping-legacy';
    const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(first);
    vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ id, state: 'running' });
    const cancel = vi.spyOn(apiClient, 'deleteAtConnection').mockRejectedValue({ status: 503 });
    const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({
      id,
      state: 'running',
      task_summary: {
        kind: account.kind,
        id,
        status: 'completed',
        progress: { processed: 1, total: 1 },
      },
    });
    await chatGptWebApi.startAccountInfoRefreshTask(['a.json'], false, first);
    await chatGptWebApi.startAccountInfoRefreshTask(['b.json'], false, second);
    await expect(chatGptWebApi.cancelAccountInfoRefreshTask(id)).rejects.toMatchObject({
      status: 503,
    });
    expect(cancel.mock.calls[0][0]).toBe(first);
    capture.mockReturnValue({ ...first, apiBase: 'https://third.invalid' });
    await expect(chatGptWebApi.getAccountInfoRefreshTask(id)).rejects.toMatchObject({
      code: 'invalid_task_response',
    });
    expect(get).not.toHaveBeenCalled();
    await chatGptWebApi.getAccountInfoRefreshTask(id, undefined, second);
    await chatGptWebApi.getAccountInfoRefreshTask(id);
    await chatGptWebApi.getAccountInfoRefreshTask(id);
    expect(get.mock.calls.map(([scope]) => scope.apiBase)).toEqual([
      second.apiBase,
      first.apiBase,
      'https://third.invalid',
    ]);
  });

  it('uses explicit snapshots for page calls, including legacy proxy checks and restored references', async () => {
    vi.spyOn(apiClient, 'captureConnection').mockReturnValue(second);
    const id = 'restored';
    const signal = new AbortController().signal;
    const get = vi
      .spyOn(apiClient, 'getAtConnection')
      .mockResolvedValueOnce({ tasks: [] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ usage: {} })
      .mockResolvedValueOnce({ task_id: id, status: 'running' })
      .mockResolvedValueOnce({ task: { task_id: id, status: 'running' } })
      .mockResolvedValueOnce({ id, state: 'running' });
    const post = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ results: [] });
    const remove = vi
      .spyOn(apiClient, 'deleteAtConnection')
      .mockResolvedValue({ id, state: 'canceled' });
    await proxyPoolsApi.getCheckTasks(proxy.pool, first);
    await proxyPoolsApi.getPoolStatus(proxy.pool, first);
    await proxyPoolsApi.checkPool(proxy.pool, 4, first);
    await historyStorageApi.getStorageHistory(first, signal);
    await historyStorageApi.getUsagePruneTask(id, signal, first);
    await proxyPoolsApi.getCheckTask(proxy.pool, id, signal, first);
    const resumed = await managementTasksApi.get({ ...account, id }, signal, first);
    await managementTasksApi.cancel(resumed);
    expect(get.mock.calls.map(([scope]) => scope)).toEqual(Array(6).fill(first));
    expect(get.mock.calls.slice(2).every(([, , options]) => options?.signal === signal)).toBe(true);
    expect(post).toHaveBeenCalledWith(first, '/proxy-pools/pool%20A/check', { sample: 4 });
    expect(remove).toHaveBeenCalledWith(first, '/chatgpt-web/account-info/refresh-tasks/restored');
  });

  it('uses the legacy detail count only for completed synchronous cleanup with no processed count', async () => {
    const sync = { pruned: 2, detail_count_before: 80 };
    vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(sync);
    await expect(historyStorageApi.pruneUsage(policy, first)).resolves.toMatchObject({
      processed: 80,
      pruned: 2,
      task_summary: { progress: { processed: 80, total: 80 } },
    });
    expect(normalizeManagementTask(usage, { ...sync, processed: 0 }).progress.processed).toBe(0);
    expect(normalizeManagementTask(usage, { ...running, ...sync }).progress.processed).toBe(0);
    expect(normalizeManagementTask(usage, { pruned: 0 }).progress).toEqual({
      processed: 0,
      total: null,
    });
  });

  it('keeps legacy failure details out of the summary and translates stable codes', () => {
    const summary = normalizeManagementTask(proxy, {
      task: {
        ...running,
        status: 'failed',
        error_code: 'private detail',
        results: [{ proxy_url: 'private URL' }],
      },
    });
    expect(summary.error?.code).toBe('proxy_check_failed');
    expect(JSON.stringify(summary)).not.toContain('private');
    expect(
      normalizeManagementTask(usage, {
        ...running,
        status: 'failed',
        safe_error_code: 'usage_prune_canceled',
      })
    ).toMatchObject({
      status: 'canceled',
      terminal: true,
      cancelable: false,
    });
    for (const lang of ['zh-CN', 'zh-TW', 'en', 'ru']) {
      const keys = i18n.getResource(lang, 'translation', 'management_tasks_api');
      expect(Object.keys(keys).sort()).toEqual(
        Object.keys(i18n.getResource('en', 'translation', 'management_tasks_api')).sort()
      );
      expect(keys.task_not_cancelable).toBeTruthy();
    }
  });
});

it('only marks explicit, pre-execution capacity rejections as retryable', () => {
  const proxy = { kind: 'proxy_pool_check', pool: 'one' } as const;
  const account = { kind: 'account_info_refresh' } as const;
  const code = 'proxy_check_task_capacity';
  expect(
    managementTaskError(proxy, { status: 503, data: { code, retryable: true } }).retryable
  ).toBe(true);
  expect(
    managementTaskError(account, {
      status: 429,
      data: { code: 'account_info_task_limit', retryable: true },
    }).retryable
  ).toBe(true);
  expect(managementTaskError(proxy, { status: 503, data: { code } }).retryable).toBe(false);
  expect(
    managementTaskError(proxy, {
      status: 409,
      data: { code: 'proxy_check_task_active', retryable: true },
    }).retryable
  ).toBe(false);
  expect(
    managementTaskError(account, { status: 503, data: { code, retryable: true } }).retryable
  ).toBe(false);
});
