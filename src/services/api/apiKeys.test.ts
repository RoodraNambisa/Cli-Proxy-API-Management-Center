import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { apiKeysApi, createGroupUpdates } from './apiKeys';

function connect() {
  apiClient.setConfig({ apiBase: 'https://management.invalid', managementKey: 'example' }, {});
}
function pendingSave() {
  let finish!: () => void;
  const deferred = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const save = createGroupUpdates(() => deferred).updateGroup('test', []);
  return { finish, save };
}

afterEach(() => {
  vi.restoreAllMocks();
  apiClient.disconnect();
});

it('waits only for edits in the current login even after reconnecting to the same address', async () => {
  connect();
  const old = pendingSave();
  try {
    connect();
    let done = false;
    const read = apiKeysApi.waitForGroupUpdates().then(() => {
      done = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toBe(true);
    await read;
  } finally {
    old.finish();
    await old.save;
  }
});
it('still orders immediate writes and reads in the current login', async () => {
  connect();
  const first = pendingSave();
  let done = false;
  const read = apiKeysApi.waitForGroupUpdates().then(() => {
    done = true;
  });
  const next = pendingSave();
  first.finish();
  await first.save;
  await Promise.resolve();
  expect(done).toBe(false);
  next.finish();
  await next.save;
  await read;
  expect(done).toBe(true);
});

it('wakes a waiting reader on logout and never submits a deferred patch to a new owner', async () => {
  connect();
  const send = vi.spyOn(apiClient, 'patch').mockResolvedValue({});
  const next = vi.spyOn(apiClient, 'patchAtConnection').mockResolvedValue({});
  let resume!: () => void;
  const ready = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const write = createGroupUpdates(async (patch) => {
    await ready;
    return patch();
  }).updateGroup('test', []);
  const reader = apiKeysApi.waitForGroupUpdates();
  connect();
  try {
    await expect(reader).rejects.toMatchObject({ name: 'AbortError' });
  } finally {
    resume();
  }
  await expect(write).rejects.toMatchObject({ name: 'AbortError' });
  expect(send).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
});

it('aborts only the reader when an editor closes', async () => {
  connect();
  const pending = pendingSave();
  const c = new AbortController();
  const cancelled = apiKeysApi.waitForGroupUpdates(c.signal);
  const active = apiKeysApi.waitForGroupUpdates();
  c.abort();
  try {
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  } finally {
    pending.finish();
  }
  await Promise.all([pending.save, active]);
});
it('clears a failed write for subsequent reads without hiding the error', async () => {
  connect();
  const write = createGroupUpdates(async () => {
    throw new Error('refused');
  }).updateGroup('test', []);
  const read = apiKeysApi.waitForGroupUpdates();
  await expect(write).rejects.toThrow('refused');
  await read;
});

it('includes immediate deletions in the same document write order', async () => {
  connect();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(apiClient, 'delete').mockReturnValue(pending);
  const deletion = apiKeysApi.deleteGroup('test');
  let active = true;
  const reader = apiKeysApi.waitForGroupUpdates().then(() => {
    active = false;
  });
  await Promise.resolve();
  await Promise.resolve();
  expect(active).toBe(true);
  finish();
  await Promise.all([reader, deletion]);
  expect(active).toBe(false);
});
