import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore } from '@/stores';
import { useTrafficBatch } from './useTraffic';
import type { CredentialQuotaSource } from '@/domain/traffic/types';

const listed: CredentialQuotaSource & { name: string } = {
  name: 'example.json',
  quota_observation_enabled: true,
};
const at = '2026-12-01T10:00:00Z';
const changed = (id: string, version: string, percent = 35) => ({
  id,
  rpm_60s: 4,
  quota_observation_enabled: true,
  quota_observation_version: version,
  quota_observation: {
    observed_at: at,
    source: 'websocket',
    signals: {},
    pools: [
      {
        id: 'codex',
        source: 'http',
        observed_at: at,
        signals: {
          'X-Codex-Secondary-Window-Minutes': '10080',
          'X-Codex-Secondary-Used-Percent': String(percent),
        },
      },
    ],
  },
});
const unchanged = { id: 'a', rpm_60s: 9, quota_unchanged: true };
const tick = (ms = 3000) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const useQuotaTraffic = (version = 'A/1') =>
  useTrafficBatch('auth-files', ['a'], true, {
    ids: ['a'],
    quotaVersions: { a: version },
  });

beforeEach(() => {
  vi.useFakeTimers();
  useConfigStore.setState({ config: { raw: {} } });
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('uses the listing for unchanged rows, reuses each accepted delta and releases cleared data', async () => {
  const post = vi
    .spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({ items: [unchanged] })
    .mockResolvedValueOnce({ items: [changed('a', 'A/2')] })
    .mockResolvedValueOnce({ items: [unchanged] })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ items: [changed('a', 'A/3', 0)] })
    .mockResolvedValueOnce({
      items: [{ id: 'a', quota_observation_enabled: true, quota_observation_version: 'A/4' }],
    })
    .mockResolvedValueOnce({
      items: [{ id: 'a', quota_observation_enabled: false, quota_observation_version: 'A/off' }],
    })
    .mockResolvedValueOnce({ items: [unchanged] })
    .mockResolvedValueOnce({ items: [{ id: 'a', rpm_60s: 12 }] });
  const { result, unmount } = renderHook(() => useQuotaTraffic());
  const point = () => result.current.items.a;
  const source = () => result.current.quotas?.get('a') ?? listed;
  await tick(0);
  expect(source()).toBe(listed);
  await tick(2999);
  expect(post).toHaveBeenCalledTimes(1);
  await tick(1);
  const live = source().quota_observation;
  expect(live?.pools?.[0].signals['x-codex-secondary-used-percent']).toBe('35');
  await tick();
  expect(point().rpm_60s).toBe(9);
  expect(source().quota_observation).toBe(live);
  await tick();
  expect(result.current.stale).toBe(true);
  expect(source().quota_observation).toBe(live);
  await tick();
  expect(result.current.stale).toBe(false);
  expect(source().quota_observation?.pools?.[0].signals['x-codex-secondary-used-percent']).toBe(
    '0'
  );
  await tick();
  expect(source().quota_observation).toBeUndefined();
  expect(source().quota_observation_enabled).toBe(true);
  await tick();
  await tick();
  expect(source().quota_observation_enabled).toBe(false);
  await tick();
  expect(source()).toBe(listed);
  expect(point().rpm_60s).toBe(12);
  const versions = ['A/1', 'A/1', 'A/2', 'A/2', 'A/2', 'A/3', 'A/4', 'A/off', 'A/off'];
  expect(post.mock.calls.map(([, path, body]) => [path, body])).toEqual(
    versions.map((a) => ['/auth-files/traffic', { ids: ['a'], quota_versions: { a } }])
  );
  unmount();
});

it('discards older requests on a list refresh, same-index replacement and reconnect', async () => {
  let late!: (value: unknown) => void;
  const post = vi
    .spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({ items: [changed('a', 'A/2')] })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve;
        })
    )
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValueOnce({ items: [changed('a', 'B/2')] })
    .mockResolvedValue({ items: [unchanged] });
  const generation = useAuthStore.getState().connectionGeneration;
  const { result, rerender, unmount } = renderHook((version: string) => useQuotaTraffic(version), {
    initialProps: 'A/1',
  });
  await tick(0);
  expect(result.current.quotas?.get('a')?.quota_observation).toBeDefined();
  await tick();
  rerender('A/3');
  await tick(0);
  expect(post.mock.calls[1][3]?.signal?.aborted).toBe(true);
  expect(result.current.unsupported).toBe(true);
  expect(result.current.items.a).toBeUndefined();
  rerender('B/1');
  await tick(0);
  await act(async () => late({ items: [changed('a', 'A/3', 100)] }));
  expect(result.current.quotas?.get('a')?.quota_observation_version).toBe('B/2');
  await act(async () => useAuthStore.setState({ connectionGeneration: generation + 1 }));
  await tick(0);
  expect(post.mock.calls[4][2]).toEqual({ ids: ['a'], quota_versions: { a: 'B/1' } });
  expect(result.current.quotas?.get('a')?.quota_observation).toBeUndefined();
  unmount();
  useAuthStore.setState({ connectionGeneration: generation });
});

it('commits a batch only after all pages succeed and never forwards another page’s versions', async () => {
  const ids = Array.from({ length: 201 }, (_, i) => String(i));
  const versions = Object.fromEntries(ids.map((id) => [id, 'v/0']));
  const post = vi
    .spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({ items: [changed('0', 'v/1')] })
    .mockRejectedValueOnce(new Error('interrupted'))
    .mockResolvedValueOnce({ items: [changed('0', 'v/2')] })
    .mockResolvedValueOnce({ items: [changed('200', 'v/3')] })
    .mockResolvedValue({ items: [] });
  const { result, unmount } = renderHook(() =>
    useTrafficBatch('auth-files', ids, true, { ids: [], quotaVersions: versions })
  );
  await tick(0);
  expect(result.current.items).toEqual({});
  await tick();
  await tick();
  const bodies = post.mock.calls.map(
    ([, , body]) => body as { ids: string[]; quota_versions: Record<string, string> }
  );
  expect(bodies).toHaveLength(6);
  for (const body of bodies) {
    expect(Object.keys(body.quota_versions)).toEqual(body.ids);
    expect(body.ids.length).toBeLessThanOrEqual(200);
  }
  expect(bodies[2].quota_versions[0]).toBe('v/0');
  expect(bodies[4].quota_versions[0]).toBe('v/2');
  expect(bodies[5].quota_versions[200]).toBe('v/3');
  unmount();
});

it.each([true, false])(
  'freezes the last quota update while the live panel is hidden (enabled %s)',
  async (enabled) => {
    const update = enabled
      ? changed('a', 'A/2', 100)
      : {
          id: 'a',
          quota_observation_version: 'A/off',
          quota_observation_enabled: false,
        };
    const post = vi
      .spyOn(apiClient, 'postAtConnection')
      .mockResolvedValueOnce({ items: [update] })
      .mockResolvedValue({ items: [{ id: 'a', concurrency_limit: 4 }] });
    const { result, unmount, rerender } = renderHook(
      (version: string) => useQuotaTraffic(version),
      {
        initialProps: 'A/1',
      }
    );
    await tick(0);
    const current = result.current.quotas?.get('a');
    expect(current?.quota_observation_enabled).toBe(enabled);
    await act(async () =>
      useConfigStore.setState({
        config: { raw: { 'management-ui': { 'credential-traffic': false } } },
      })
    );
    await tick(9000);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][2]).toEqual({ ids: ['a'] });
    expect(result.current.visible).toBe(false);
    expect(result.current.quotas?.get('a')).toBe(current);
    rerender('B/1');
    expect(result.current.quotas?.get('a')).toBeUndefined();
    unmount();
  }
);

it('retries malformed deltas from the version in the list', async () => {
  const post = vi
    .spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({
      items: [{ ...changed('a', 'A/2'), quota_observation: { signals: {}, pools: [{}] } }],
    })
    .mockResolvedValueOnce({ items: [changed('a', 'A/3')] });
  const { result, unmount } = renderHook(() => useQuotaTraffic());
  await tick(0);
  expect(result.current.quotas?.get('a')).toBeUndefined();
  await tick();
  expect(post.mock.calls[1][2]).toEqual({ ids: ['a'], quota_versions: { a: 'A/1' } });
  expect(result.current.quotas?.get('a')?.quota_observation_version).toBe('A/3');
  unmount();
});

it('keeps key traffic, hidden fallback and legacy credentials on the plain request contract', async () => {
  const post = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ items: [] });
  useConfigStore.setState({
    config: { raw: { 'management-ui': { 'credential-traffic': false } } },
  });
  const { unmount } = renderHook(() => useQuotaTraffic());
  await tick(9000);
  unmount();
  useConfigStore.setState({ config: { raw: {} } });
  const legacy = renderHook(() => useTrafficBatch('auth-files', ['old']));
  const keys = renderHook(() => useTrafficBatch('api-keys', ['key']));
  await tick(0);
  expect(post.mock.calls.map(([, , body]) => body)).toEqual([
    { ids: ['a'] },
    { ids: ['old'] },
    { ids: ['key'] },
  ]);
  legacy.unmount();
  keys.unmount();
});
