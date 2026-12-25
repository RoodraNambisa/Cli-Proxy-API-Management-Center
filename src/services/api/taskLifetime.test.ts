import { afterEach, expect, it, vi } from 'vitest';
import { readTaskSnapshot, taskSession } from './taskRequests';
import { apiClient } from './client';
import { captureTaskOrigin } from './taskOrigin';
import { chatGptWebApi } from './chatgptWeb';
import { managementTasksApi } from './managementTasks';

function connect() {
  apiClient.setConfig({ apiBase: 'https://panel.invalid', managementKey: 'example' }, {});
  return apiClient.captureConnection();
}
afterEach(() => {
  vi.restoreAllMocks();
  apiClient.disconnect();
});

it('does not reassign a live handle to an explicit replacement connection', async () => {
  const original = connect();
  const running = { id: 'reused', state: 'running' };
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(running);
  const remove = vi
    .spyOn(apiClient, 'deleteAtConnection')
    .mockResolvedValue({ ...running, state: 'canceled' });
  const task = await managementTasksApi.submit(
    { kind: 'account_info_refresh', names: ['example.json'] },
    original
  );
  const replacement = connect();
  await expect(managementTasksApi.cancel(task, replacement)).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(remove).not.toHaveBeenCalled();
});

it('requires a current binding for an ID-only cancel after logout and relogin', async () => {
  connect();
  const running = { id: 'refresh-old', state: 'running' };
  vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(running);
  const remove = vi
    .spyOn(apiClient, 'deleteAtConnection')
    .mockResolvedValue({ ...running, state: 'canceled' });
  await chatGptWebApi.startAccountInfoRefreshTask(['example.json'], false);
  apiClient.disconnect();
  const fresh = connect();
  await expect(chatGptWebApi.cancelAccountInfoRefreshTask(running.id)).rejects.toBeDefined();
  expect(remove).not.toHaveBeenCalled();
  await chatGptWebApi.startAccountInfoRefreshTask(['example.json'], false);
  await chatGptWebApi.cancelAccountInfoRefreshTask(running.id);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(remove.mock.calls[0]?.[0]).toEqual(fresh);
});

it('drops an old task submission that settles after changing login', async () => {
  connect();
  let release!: (value: unknown) => void;
  const pending = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  vi.spyOn(apiClient, 'postAtConnection').mockReturnValueOnce(pending);
  const start = chatGptWebApi.startAccountInfoRefreshTask(['example.json'], false);
  connect();
  release({ id: 'late', state: 'running' });
  await expect(start).rejects.toMatchObject({ name: 'AbortError' });
});

it('cancels obsolete task reads, releases deduplication, and ignores a late completion', async () => {
  const first = connect();
  let finish!: (v: unknown) => void;
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const get = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce('fresh');
  const page = new AbortController();
  const read = readTaskSnapshot('/example', page.signal, first);
  expect(readTaskSnapshot('/example', page.signal, first)).toBe(read);
  const actual = get.mock.calls[0]?.[2]?.signal;
  expect(actual?.aborted).toBe(false);
  const second = connect();
  expect(actual?.aborted).toBe(true);
  expect(page.signal.aborted).toBe(false);
  await expect(readTaskSnapshot('/example', page.signal, second)).resolves.toBe('fresh');
  finish('old');
  await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  expect(get).toHaveBeenCalledTimes(2);
});

it('bounds abandoned ID-only handles and still accepts an explicit current owner', async () => {
  const connection = connect();
  const owner = taskSession();
  for (let i = 0; i < 129; i++) owner.remember('id-' + i, connection);
  const get = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockResolvedValue({ id: 'id-0', state: 'completed' });
  await expect(chatGptWebApi.getAccountInfoRefreshTask('id-0')).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(get).not.toHaveBeenCalled();
  expect(owner.resolve('id-128').scope).toEqual(connection);
  await expect(
    chatGptWebApi.getAccountInfoRefreshTask('id-0', undefined, connection)
  ).resolves.toMatchObject({ id: 'id-0' });
});

it('evicts a repeated legacy identifier as a unit rather than choosing a different server', () => {
  connect();
  const owner = taskSession();
  const connection = {
    apiBase: 'https://fixture.invalid',
    managementKey: 'fixture',
    timeout: 2000,
  };
  const other = { ...connection, apiBase: 'https://reader.invalid' };
  owner.remember('overlap', connection);
  owner.remember('overlap', other);
  for (let i = 0; i < 127; i++) owner.remember('id-' + i, connection);
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(other);
  expect(() => owner.resolve('overlap')).toThrow();
  expect(owner.resolve('overlap', other).scope).toEqual(other);
});

it('late terminal cleanup cannot delete the next binding for the same task object', () => {
  const connection = connect();
  const owner = taskSession();
  owner.remember('same', connection);
  const pending = owner.resolve('same');
  owner.remember('same', connection);
  pending.release();
  expect(owner.resolve('same').scope).toEqual(connection);
});

it('keeps only the version and public settings of managed task origins', () => {
  const conn = connect();
  expect(captureTaskOrigin(conn)).toStrictEqual({
    generation: conn.generation,
    timeout: conn.timeout,
    serverId: conn.serverId,
  });
});

it('submits a conditional refresh and drops the handle on a retired task', async () => {
  const connection = connect();
  const running = { id: 'gone', state: 'running' };
  const post = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue(running);
  const revisions = { 'example.json': 'original' };
  await chatGptWebApi.startAccountInfoRefreshTask(['example.json'], true, connection, revisions);
  expect(post).toHaveBeenCalledExactlyOnceWith(
    connection,
    '/chatgpt-web/account-info/refresh-tasks',
    { names: ['example.json'], force: true, credential_revisions: revisions }
  );
  const read = vi.spyOn(apiClient, 'getAtConnection').mockRejectedValue({ status: 410 });
  await expect(chatGptWebApi.getAccountInfoRefreshTask(running.id)).rejects.toMatchObject({
    status: 410,
  });
  await expect(chatGptWebApi.getAccountInfoRefreshTask(running.id)).rejects.toBeDefined();
  expect(read).toHaveBeenCalledTimes(1);
});
