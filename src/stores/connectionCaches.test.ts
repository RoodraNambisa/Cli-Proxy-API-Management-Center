import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { modelsApi } from '@/services/api/models';
import { usageApi } from '@/services/api/usage';
import { useAuthStore } from './useAuthStore';
import { useModelsStore } from './useModelsStore';
import { useUsageStatsStore } from './useUsageStatsStore';

const stats = useUsageStatsStore.getState;
const models = useModelsStore.getState;
const secret = 'fixture-management-key';
const page = (model: string) => ({ items: [{ model }], snapshot: '1.0.20' });
const previous = useAuthStore.getState();

beforeEach(() => {
  useAuthStore.setState({
    apiBase: 'https://one.example',
    managementAccessPath: '/a',
    managementKey: secret,
    connectionGeneration: 1,
    connectionStatus: 'connected',
    isAuthenticated: true,
  });
  stats().clearUsageStats();
  models().clearCache();
});

afterEach(() => {
  useAuthStore.setState(previous);
  vi.restoreAllMocks();
});

it('keeps the management key out of usage and model caches', async () => {
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(page('one'));
  vi.spyOn(modelsApi, 'fetchAvailableModels').mockResolvedValue([{ name: 'one' }]);
  await Promise.all([stats().loadUsageDetails(), models().fetchAvailableModels()]);
  expect(JSON.stringify([stats(), models()])).not.toContain(secret);
});

it.each([
  { apiBase: 'https://two.example' },
  { managementAccessPath: '/b' },
  { managementKey: 'other-fixture' },
  { connectionGeneration: 2 },
  { isAuthenticated: false },
])('invalidates rows and pending requests across %o', async (change) => {
  let finish!: (value: ReturnType<typeof page>) => void;
  const delayed = new Promise<ReturnType<typeof page>>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(usageApi, 'getUsageDetails')
    .mockResolvedValueOnce(page('one'))
    .mockReturnValueOnce(delayed)
    .mockResolvedValue(page('two'));
  const read = vi.spyOn(modelsApi, 'fetchAvailableModels').mockResolvedValue([{ name: 'one' }]);
  await models().fetchAvailableModels();
  const previousPage = await stats().loadUsageDetails();
  const pending = stats().loadUsageDetails();
  useAuthStore.setState({ serverVersion: 'v-next' });
  expect(stats().detailsPage).toBe(previousPage);
  useAuthStore.setState(change);
  expect(stats().detailsPage).toBeNull();
  expect(models().cache).toBeNull();
  await models().fetchAvailableModels();
  expect(read).toHaveBeenCalledTimes(2);
  await stats().loadUsageDetails();
  const fresh = await stats().loadUsageDetails({
    query: { snapshot: previousPage.snapshot, offset: 1 },
    appendTo: previousPage,
  });
  expect(fresh.details.map((row) => row.__modelName)).toEqual(['two']);
  finish(page('late'));
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(stats().detailsPage).toBe(fresh);
});

it('does not let an old unsupported response suppress reads after signing in again', async () => {
  let reject!: (reason: Error) => void;
  const read = vi
    .spyOn(usageApi, 'getUsageAuths')
    .mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    )
    .mockResolvedValue({ auths: [{ name: 'new' }] });
  const pending = stats().loadUsageAuths();
  useAuthStore.setState({ connectionGeneration: 2 });
  reject(Object.assign(new Error('old'), { status: 404 }));
  await expect(pending).resolves.toEqual([]);
  await expect(stats().loadUsageAuths()).resolves.toEqual([{ name: 'new' }]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('keeps the last successful summary range until the replacement succeeds', async () => {
  vi.spyOn(usageApi, 'getUsageMeta').mockResolvedValue({
    usage: { enabled: true, available: true, version: 'same' },
  });
  const summary = vi
    .spyOn(usageApi, 'getUsageSummary')
    .mockResolvedValueOnce({ usage: { total_requests: 5 } })
    .mockRejectedValueOnce(new Error('interrupted'))
    .mockResolvedValue({ usage: { total_requests: 1 } });
  const query = { range: { from: '2026-12-01T00:00:00Z' } };
  await stats().loadUsageStats();
  await expect(stats().loadUsageStats(query)).rejects.toThrow('interrupted');
  await stats().loadUsageStats(query);
  expect(summary).toHaveBeenCalledTimes(3);
  expect(stats().usage?.total_requests).toBe(1);
});

it('keeps a cached range selected when another range resolves late', async () => {
  vi.spyOn(usageApi, 'getUsageMeta').mockResolvedValue({
    usage: { enabled: true, available: true, version: 'stable' },
  });
  let finish!: (value: { usage: { total_requests: number } }) => void;
  const summary = vi
    .spyOn(usageApi, 'getUsageSummary')
    .mockResolvedValueOnce({ usage: { total_requests: 5 } })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
  await stats().loadUsageStats();
  const pending = stats().loadUsageStats({ range: { from: '2026-12-01T00:00:00Z' } });
  await vi.waitFor(() => expect(summary).toHaveBeenCalledTimes(2));
  await stats().loadUsageStats();
  finish({ usage: { total_requests: 1 } });
  await pending;
  expect(stats().usage?.total_requests).toBe(5);
  expect(stats().loading).toBe(false);
});

it('drops a pending model read when the same endpoint accepts a different login', async () => {
  let finish!: (value: { name: string }[]) => void;
  const read = vi
    .spyOn(modelsApi, 'fetchAvailableModels')
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    )
    .mockResolvedValue([{ name: 'next' }]);
  const prior = models().fetchAvailableModels();
  useAuthStore.setState({ managementKey: 'different' });
  expect(read.mock.calls[0][0]?.aborted).toBe(true);
  await models().fetchAvailableModels();
  finish([{ name: 'previous' }]);
  await expect(prior).rejects.toMatchObject({ name: 'AbortError' });
  expect(models().models).toEqual([{ name: 'next' }]);
});
