import { configResponse } from '../../tests/fixtures/configResponse';
import { configSections, sectionValue, withSection } from './configSections';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import type { Config } from '@/types';
import { configApi } from '@/services/api/config';
import { apiClient } from '@/services/api/client';
import { useConfigStore } from './useConfigStore';

const store = () => useConfigStore.getState();
beforeEach(() => store().clearCache());
afterEach(() => {
  store().clearCache();
  vi.restoreAllMocks();
});

test('replacing a full snapshot removes omitted sections, including credentials', async () => {
  const read = vi
    .spyOn(configApi, 'getConfig')
    .mockResolvedValueOnce({ apiKeys: ['previous'], proxyUrl: 'local', debug: true })
    .mockResolvedValueOnce({ debug: false });
  await store().fetchConfig();
  expect(await store().fetchConfig('api-keys')).toEqual(['previous']);
  await store().fetchConfig(undefined, true);
  expect(await store().fetchConfig('api-keys')).toBeUndefined();
  expect(await store().fetchConfig('proxy-url')).toBeUndefined();
  expect(store().isCacheValid('api-keys')).toBe(false);
  expect(await store().fetchConfig('debug')).toBe(false);
  expect(read).toHaveBeenCalledTimes(2);
});

test('a connection reset retires both the full read and joined section callers', async () => {
  let done!: (value: Config) => void;
  const read = vi
    .spyOn(configApi, 'getConfig')
    .mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      })
    )
    .mockResolvedValueOnce({ apiKeys: ['active'] });
  const first = store().fetchConfig();
  const second = store().fetchConfig('api-keys');
  const result = Promise.allSettled([first, second]);
  store().clearCache();
  await store().fetchConfig();
  done({ apiKeys: ['old'] });
  expect(await result).toMatchObject([
    { status: 'rejected', reason: { name: 'AbortError' } },
    { status: 'rejected', reason: { name: 'AbortError' } },
  ]);
  expect(await store().fetchConfig('api-keys')).toEqual(['active']);
  expect(read).toHaveBeenCalledTimes(2);
});

test('no YAML fallback starts on a retired connection', async () => {
  let done!: () => void;
  const read = vi.spyOn(apiClient, 'requestRawAtConnection').mockReturnValueOnce(
    new Promise((resolve) => {
      done = () => resolve(configResponse({ debug: true }));
    })
  );
  const yaml = vi.spyOn(apiClient, 'getAtConnection');
  const result = Promise.allSettled([store().fetchConfig()]);
  store().clearCache();
  done();
  await result;
  expect(read).toHaveBeenCalledOnce();
  expect(read.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(yaml).not.toHaveBeenCalled();
});

test('an optimistic change invalidates old reads and publishes config and cache atomically', async () => {
  let done!: (value: Config) => void;
  vi.spyOn(configApi, 'getConfig')
    .mockResolvedValueOnce({ debug: false, proxyUrl: 'one' })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      })
    );
  await store().fetchConfig();
  const first = store().fetchConfig(undefined, true);
  // A forced section refresh joins the pending reader even if the previous
  // snapshot is still available to callers that did not request a refresh.
  const joined = store().fetchConfig('debug', true);
  const observations: unknown[] = [];
  const stop = useConfigStore.subscribe((state) => {
    if (state.config?.debug) observations.push([state.isCacheValid('debug'), state.isCacheValid()]);
  });
  store().updateConfigValue('debug', true);
  stop();
  done({ debug: false, proxyUrl: 'stale' });
  expect(await first).toMatchObject({ debug: true, proxyUrl: 'one' });
  expect(await joined).toBe(true);
  expect(observations).toEqual([[false, false]]);
  expect(store().isCacheValid('proxy-url')).toBe(true);
});

test('subscribers joining a loading notification share one network read', async () => {
  let joined: Promise<unknown> | undefined;
  const stop = useConfigStore.subscribe((state) => {
    if (state.loading && !joined) joined = state.fetchConfig('debug', true);
  });
  const get = vi.spyOn(configApi, 'getConfig').mockResolvedValue({ debug: true });
  try {
    const full = store().fetchConfig();
    expect(joined).toBeTruthy();
    expect(await full).toEqual({ debug: true });
    expect(await joined).toBe(true);
    expect(get).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
});

test('clearing while the YAML fallback is outstanding invalidates both responses', async () => {
  let done!: (value: string) => void;
  vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValueOnce(
    configResponse({ debug: true })
  );
  const read = vi.spyOn(apiClient, 'getAtConnection').mockReturnValueOnce(
    new Promise((resolve) => {
      done = resolve;
    })
  );
  const result = Promise.allSettled([store().fetchConfig()]);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  store().clearCache();
  done('management-ui: {api-key-traffic: false}');
  expect(await result).toMatchObject([{ status: 'rejected', reason: { name: 'AbortError' } }]);
  expect(store().config).toBeNull();
  expect(store().error).toBeNull();
});

test('all declared settings use the same key when read and written', () => {
  const original = { debug: false, raw: { untouched: true } };
  for (const section of configSections) {
    const marker = { section };
    const next = withSection(original, section, marker);
    expect(sectionValue(next, section)).toBe(marker);
    expect(next.raw?.[section]).toBe(marker);
    expect(original).toEqual({ debug: false, raw: { untouched: true } });
  }
  const streaming = { trustUpstreamSSE: true };
  expect(withSection(null, 'streaming', streaming).streaming).toBe(streaming);
  expect(sectionValue({ raw: { 'management-ui': { enabled: true } } }, 'management-ui')).toEqual({
    enabled: true,
  });
});
