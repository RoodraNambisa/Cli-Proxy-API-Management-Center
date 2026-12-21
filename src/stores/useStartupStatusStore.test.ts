import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { historyStorageApi } from '@/services/api';
import { normalizeStartupStatus } from '@/services/api/historyStorage';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import { useAuthStore } from './useAuthStore';
import { useStartupStatusStore } from './useStartupStatusStore';

const store = useStartupStatusStore.getState;
const loggedIn = useAuthStore.getState();
const key = () => managementConnectionKey(useAuthStore.getState());
const ready = normalizeStartupStatus({ status: 'ready', ready: true });
const failed = normalizeStartupStatus({ status: 'failed', ready: false });

beforeEach(() => {
  useAuthStore.setState({
    apiBase: 'https://example.com',
    managementAccessPath: '/a',
    managementKey: 'session-fixture',
    connectionGeneration: 1,
    connectionStatus: 'connected',
    isAuthenticated: true,
  });
  store().reset();
});
afterEach(() => {
  store().reset();
  useAuthStore.setState(loggedIn);
  vi.restoreAllMocks();
});

it('retires a late startup result without waiting for a layout cleanup', async () => {
  let finish!: (data: typeof ready) => void;
  const read = vi
    .spyOn(historyStorageApi, 'getStartupStatus')
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    )
    .mockResolvedValue(ready);
  const previous = store().load(key());
  await Promise.resolve();
  useAuthStore.setState({ connectionGeneration: 2 });
  expect(read.mock.calls[0][0]?.aborted).toBe(true);
  expect(store().loading).toBe(false);
  expect(store().connectionKey).toBe('');
  await store().load(key());
  store().reset('detached-layout');
  finish(failed);
  await previous;
  expect(store().snapshot).toBe(ready);
  expect(read).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(store())).not.toContain('session-fixture');
});

it('joins synchronous subscribers, including a refresh started by a loading notification', async () => {
  const read = vi.spyOn(historyStorageApi, 'getStartupStatus').mockResolvedValue(ready);
  let also: Promise<void> | undefined;
  const unsubscribe = useStartupStatusStore.subscribe((next, prior) => {
    if (next.loading && !prior.loading) also = next.load(key());
  });
  try {
    const initial = store().load(key());
    await Promise.all([initial, also]);
    expect(read).toHaveBeenCalledOnce();
    expect(store().snapshot).toBe(ready);
  } finally {
    unsubscribe();
  }
});

it('keeps the current session on version updates, clears on logout and supports legacy servers', async () => {
  vi.spyOn(historyStorageApi, 'getStartupStatus')
    .mockResolvedValueOnce(failed)
    .mockRejectedValue({ status: 404 });
  await store().load(key());
  useAuthStore.setState({ serverVersion: 'v2' });
  expect(store().snapshot).toBe(failed);
  useAuthStore.setState({ isAuthenticated: false, connectionStatus: 'disconnected' });
  expect(store().snapshot).toBeNull();
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    connectionGeneration: 2,
  });
  await store().load(key());
  expect(store().support).toBe('unsupported');
  expect(store().error).toBe('');
});
