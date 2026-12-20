import { act, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import {
  useAuthStore,
  useConfigStore,
  useNotificationStore,
  useStartupStatusStore,
} from '@/stores';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useConsoleSession } from './useConsoleSession';

const auth = useAuthStore.getState();
const config = useConfigStore.getState();
const notifications = useNotificationStore.getState();
const startup = useStartupStatusStore.getState();
const load = vi.fn(async (_key: string) => {});
const notify = vi.fn();
const fetchConfig = vi.fn(async () => ({}));

beforeEach(() => {
  useAuthStore.setState({
    apiBase: 'https://local.invalid',
    connectionStatus: 'connected',
    connectionGeneration: 3,
  });
  useConfigStore.setState({ fetchConfig, clearCache: vi.fn() });
  useStartupStatusStore.setState({ load });
  useNotificationStore.setState({ showNotification: notify });
});
afterEach(() => {
  useAuthStore.setState(auth);
  useConfigStore.setState(config);
  useStartupStatusStore.setState(startup);
  useNotificationStore.setState(notifications);
  vi.clearAllMocks();
});

test('one refresh per login, and stale completions cannot report or clear the next refresh', async () => {
  const pending: (() => void)[] = [];
  const refresh = vi.fn(() => new Promise<void>((resolve) => pending.push(resolve)));
  const { result, unmount } = renderHook(() => {
    useHeaderRefresh(refresh);
    return useConsoleSession(false);
  });
  expect(load).toHaveBeenCalledOnce();
  const old = result.current;
  const first = old();
  await old();
  expect(refresh).toHaveBeenCalledOnce();
  act(() => useAuthStore.setState({ connectionGeneration: 4 }));
  expect(load).toHaveBeenCalledTimes(2);
  await old();
  const second = result.current();
  pending[0]();
  await first;
  expect(notify).not.toHaveBeenCalled();
  await result.current();
  expect(refresh).toHaveBeenCalledTimes(2);
  pending[1]();
  await second;
  expect(notify).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledWith(expect.any(String), 'success');
  const retired = result.current;
  unmount();
  await retired();
  expect(notify).toHaveBeenCalledOnce();
});

test('handles current refresh failures and suppresses startup reads for a restricted server', async () => {
  const { result } = renderHook(() => {
    useHeaderRefresh(async () => {
      throw new Error('page refresh failed');
    });
    return useConsoleSession(true);
  });
  expect(load).not.toHaveBeenCalled();
  await result.current();
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('page refresh failed'), 'error');
});

test('disconnected layouts never issue configuration or startup reads', async () => {
  useAuthStore.setState({ connectionStatus: 'disconnected' });
  const { result } = renderHook(() => useConsoleSession(false));
  await result.current();
  expect(fetchConfig).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});
