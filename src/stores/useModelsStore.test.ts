import { beforeEach, expect, test, vi } from 'vitest';
import { modelsApi } from '@/services/api/models';
import { CACHE_EXPIRY_MS } from '@/utils/constants';
import { useAuthStore } from './useAuthStore';
import { useModelsStore } from './useModelsStore';

const base = 'https://cache.test';
const store = useModelsStore.getState();

beforeEach(() => {
  store.clearCache();
  useAuthStore.setState({ apiBase: base, managementAccessPath: '', connectionGeneration: 1 });
});

test('shares the active directory request but lets each reader cancel independently', async () => {
  let finish!: (list: { name: string }[]) => void;
  const read = vi.spyOn(modelsApi, 'fetchAvailableModels').mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const first = new AbortController();
  const second = new AbortController();
  const dashboard = store.fetchAvailableModels(false, first.signal);
  const system = store.fetchAvailableModels(false, second.signal);
  first.abort();
  await expect(dashboard).rejects.toMatchObject({ name: 'AbortError' });
  expect(read.mock.calls[0][0]?.aborted).toBe(false);
  finish([{ name: 'current' }]);
  await expect(system).resolves.toEqual([{ name: 'current' }]);
  await expect(store.fetchAvailableModels()).resolves.toEqual([{ name: 'current' }]);
  expect(read).toHaveBeenCalledOnce();
});

test('joins a synchronous reader notified that loading has started', async () => {
  const read = vi.spyOn(modelsApi, 'fetchAvailableModels').mockResolvedValue([{ name: 'current' }]);
  let joined: ReturnType<typeof store.fetchAvailableModels> | undefined;
  const stop = useModelsStore.subscribe((next, previous) => {
    if (next.loading && !previous.loading) joined = next.fetchAvailableModels();
  });
  try {
    const first = store.fetchAvailableModels();
    const results = await Promise.all([first, joined]);
    expect(read).toHaveBeenCalledOnce();
    expect(results[0]).toBe(results[1]);
  } finally {
    stop();
  }
});

test('re-reads an empty directory on a new visit and reuses the populated list', async () => {
  const read = vi
    .spyOn(modelsApi, 'fetchAvailableModels')
    .mockResolvedValueOnce([])
    .mockResolvedValue([{ name: 'newly-enabled' }]);
  await expect(store.fetchAvailableModels()).resolves.toEqual([]);
  expect(useModelsStore.getState().cache).toBeNull();
  for (let i = 0; i < 2; i++) {
    await expect(store.fetchAvailableModels()).resolves.toEqual([{ name: 'newly-enabled' }]);
  }
  expect(read).toHaveBeenCalledTimes(2);
});

test('never reuses cached models across management, public, key or connection boundaries', async () => {
  const time = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const directory = vi
    .spyOn(modelsApi, 'fetchAvailableModels')
    .mockResolvedValue([{ name: 'catalog' }]);
  const legacy = vi.spyOn(modelsApi, 'fetchModels').mockResolvedValue([{ name: 'one' }]);
  await store.fetchAvailableModels();
  await store.fetchAvailableModels();
  expect(directory).toHaveBeenCalledOnce();
  expect(store.isCacheValid(base)).toBe(false);
  await store.fetchModels(base);
  await store.fetchModels(base, 'fixture');
  await store.fetchModels(base, ' fixture ');
  expect(store.isCacheValid(base, 'fixture')).toBe(true);
  await store.fetchModels(base, 'other');
  expect(legacy).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(useModelsStore.getState())).not.toContain('other');
  await expect(store.fetchAvailableModels()).resolves.toEqual([{ name: 'catalog' }]);
  useAuthStore.setState({ managementAccessPath: '/next' });
  await store.fetchAvailableModels();
  useAuthStore.setState({ connectionGeneration: 2 });
  await store.fetchAvailableModels();
  time.mockReturnValue(1000 + CACHE_EXPIRY_MS);
  await store.fetchAvailableModels();
  expect(directory).toHaveBeenCalledTimes(5);
});
