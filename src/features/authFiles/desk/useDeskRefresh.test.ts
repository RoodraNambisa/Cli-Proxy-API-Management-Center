import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import type { AuthFileItem } from '@/types';
import { CREDENTIAL_COST_REFRESH_MS } from '../hooks/useAuthFilesStats';
import { collectPageIndexes, useDeskRefresh, useVisibleMetrics } from './useDeskRefresh';

vi.mock('@/features/traffic/useTraffic', () => ({ useTrafficBatch: vi.fn() }));

const requestLimit = {
  limit: 10,
  window_minutes: 1,
  source: 'global',
  priority: 0,
  concurrency_limit: 0,
  concurrency_source: 'global',
};
const session = { connectionGenerationKey: 'one', isCurrentLayer: true };
const files: AuthFileItem[] = [
  { name: 'one', auth_index: ' b ', quota_observation_version: 'b:1', request_limit: requestLimit },
  { name: 'two', authIndex: 10, quota_observation_version: 'a/1', request_limit: requestLimit },
  { name: 'three', authIndex: 'b', quota_observation_version: 'b:2' },
  { name: 'four', auth_index: 'b', quota_observation_version: 'b:3' },
  { name: 'empty', auth_index: '  ', quota_observation_version: 'ignored' },
  { name: 'invalid', auth_index: 'a', quota_observation_version: 'bad version' },
];

afterEach(() => {
  vi.useRealTimers();
});

it('deduplicates traffic while preserving fallback reads and dropping ambiguous quota versions', () => {
  const page = collectPageIndexes(files);
  expect(page.indexes).toEqual(['b', '10', 'a']);
  expect(page.quotaVersions).toEqual({ 10: 'a/1' });
  expect(page.fallbackIds).toEqual(['b', 'a']);
  expect(collectPageIndexes([...files].reverse()).pageIndexesKey).toBe(page.pageIndexesKey);
  expect(collectPageIndexes(files.slice(2)).quotaVersions).toBeUndefined();
});

it('watches each index set once and retires the subscription on cost, layer and connection changes', () => {
  const release = vi.fn();
  const watchPage = vi.fn(() => release);
  const stats = {
    usageAuths: [],
    usageDetails: [],
    keyStats: { bySource: {}, byAuthIndex: {} },
    usageLoading: false,
    refreshKeyStats: vi.fn(),
    watchPage,
  };
  const initialProps = { session, files, cost: false };
  const { rerender, unmount } = renderHook(
    (props) => useVisibleMetrics(props.session, props.files, stats, props.cost),
    { initialProps }
  );
  expect(watchPage).toHaveBeenCalledWith(['10', 'a', 'b'], false);
  rerender({ ...initialProps, files: [...files].reverse() });
  expect(watchPage).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
  rerender({ ...initialProps, cost: true });
  expect(release).toHaveBeenCalledTimes(1);
  expect(watchPage).toHaveBeenLastCalledWith(['10', 'a', 'b'], true);
  rerender({
    ...initialProps,
    cost: true,
    session: { ...session, connectionGenerationKey: 'two' },
  });
  expect(release).toHaveBeenCalledTimes(2);
  rerender({ ...initialProps, session: { ...session, isCurrentLayer: false } });
  expect(release).toHaveBeenCalledTimes(3);
  expect(watchPage).toHaveBeenCalledTimes(3);
  rerender(initialProps);
  unmount();
  expect(release).toHaveBeenCalledTimes(4);
});

it('keeps OAuth independent from pending search and releases both timer and header refresh on unmount', async () => {
  vi.useFakeTimers();
  const data = {
    loadFiles: vi.fn(async () => {}),
    refreshCodexPlanTypeRefreshStatus: vi.fn(async () => {}),
  };
  const oauth = { loadExcluded: vi.fn(async () => {}), loadModelAlias: vi.fn(async () => {}) };
  const refreshKeyStats = vi.fn(async () => {});
  const initialProps = {
    session,
    data,
    oauth,
    refreshKeyStats,
    showCost: true,
    queryPending: true,
  };
  const { rerender, unmount } = renderHook(useDeskRefresh, { initialProps });
  expect(data.loadFiles).not.toHaveBeenCalled();
  expect(oauth.loadExcluded).toHaveBeenCalledTimes(1);
  rerender({ ...initialProps, queryPending: false });
  expect(data.loadFiles).toHaveBeenCalledTimes(1);
  expect(oauth.loadModelAlias).toHaveBeenCalledTimes(1);
  await act(() => triggerHeaderRefresh());
  expect(data.loadFiles).toHaveBeenCalledTimes(2);
  expect(data.refreshCodexPlanTypeRefreshStatus).toHaveBeenCalledTimes(1);
  expect(oauth.loadExcluded).toHaveBeenCalledTimes(2);
  expect(oauth.loadModelAlias).toHaveBeenCalledTimes(2);
  expect(refreshKeyStats).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(CREDENTIAL_COST_REFRESH_MS);
  expect(refreshKeyStats).toHaveBeenCalledTimes(2);
  unmount();
  await triggerHeaderRefresh();
  await vi.advanceTimersByTimeAsync(240_000);
  expect(refreshKeyStats).toHaveBeenCalledTimes(2);
  expect(data.loadFiles).toHaveBeenCalledTimes(2);
});
