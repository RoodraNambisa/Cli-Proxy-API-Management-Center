import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usageApi } from '@/services/api';
import type { LoadUsageDetailsOptions, UsageDetailsPage } from '@/stores';
import { normalizeUsageDetail, useUsageStatsStore } from '@/stores/useUsageStatsStore';
import { useDetailPage } from './useDetailPage';

const store = vi.hoisted(() => ({
  loadUsageDetails: vi.fn<(options: LoadUsageDetailsOptions) => Promise<UsageDetailsPage>>(),
}));
vi.mock('@/stores', () => ({
  useUsageStatsStore: (selector: (state: typeof store) => unknown) => selector(store),
}));
vi.mock('@/services/api', () => ({ usageApi: { getUsageDetails: vi.fn() } }));
vi.mock('@/stores/useAuthStore', () => ({
  useAuthStore: { getState: () => ({ apiBase: 'fixture' }) },
}));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const load = store.loadUsageDetails;
const snapshot = '18446744073709551614.0.1200';
const expired = Object.assign(new Error('usage_detail_snapshot_expired'), { status: 409 });
const missing = Object.assign(new Error('missing'), { status: 404 });
const options: Parameters<typeof useDetailPage>[0] = {
  active: true,
  pending: false,
  query: { limit: 200, execution_filter: 'retried', model: 'sample' },
};

function fragment(
  offset: number,
  count: number,
  extra: Partial<UsageDetailsPage> = {}
): UsageDetailsPage {
  return {
    offset,
    limit: count,
    nextOffset: null,
    hasMore: false,
    // The default query includes the retried filter.
    executionFiltersSupported: true,
    totalMatched: null,
    details: Array.from({ length: count }, (_, index) => ({
      timestamp: '2026-12-01T00:00:00Z',
      __modelName: 'sample-' + (offset + index),
      source: 'fixture',
      auth_index: null,
      failed: false,
      tokens: {
        input_tokens: 1,
        output_tokens: 1,
        cached_tokens: 0,
        cache_creation_tokens: 0,
        reasoning_tokens: 0,
        total_tokens: 2,
      },
    })),
    ...extra,
  };
}

function defer() {
  let resolve!: (page: UsageDetailsPage) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<UsageDetailsPage>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  load.mockReturnValueOnce(promise);
  return { resolve, reject };
}

function mount(initialProps = options) {
  return renderHook(useDetailPage, { initialProps, wrapper: StrictMode });
}

const flush = () => act(async () => {});
const queries = () => load.mock.calls.map(([request]) => request.query);
const lastRequest = () => load.mock.calls[load.mock.calls.length - 1][0];

beforeEach(() => {
  load.mockReset();
});

describe('legacy detail responses', () => {
  const legacy = { ...options, query: { limit: 200, model: 'sample' } };
  const api = vi.mocked(usageApi.getUsageDetails);

  beforeEach(() => {
    api.mockReset();
    useUsageStatsStore.getState().clearUsageStats();
    load.mockImplementation(useUsageStatsStore.getState().loadUsageDetails);
  });

  it('uses a legacy cursor, preserves the requested offset on an empty tail and goes back once', async () => {
    api
      .mockResolvedValueOnce({
        items: Array.from({ length: 200 }, () => ({ model: 'first' })),
        next_offset: 200,
        total: 230,
      })
      .mockResolvedValueOnce({ items: [], total: 23 })
      .mockResolvedValueOnce({ items: [{ model: 'remaining' }], total: 1 });
    const { result, rerender } = mount(legacy);
    await flush();
    expect(result.current.page).toMatchObject({ hasMore: true, nextOffset: 200 });
    await act(async () => result.current.next());
    expect(result.current.offset).toBe(200);
    expect(result.current.page).toMatchObject({
      offset: 200,
      details: [],
      totalMatched: 23,
      hasMore: false,
      nextOffset: null,
    });
    expect(useUsageStatsStore.getState().detailsPage?.offset).toBe(200);
    rerender({ ...legacy, active: false });
    rerender(legacy);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => result.current.previous());
    expect(result.current.page?.details[0].__modelName).toBe('remaining');
    expect(queries().map((query) => query?.offset)).toEqual([0, 200, 0]);
  });

  it.each([
    [{ total_matched: 4 }, 2],
    [{ next_offset: 2 }, 2],
    [{ next_offset: 3, total: 4 }, 3],
    [{ next_offset: 2, total: 2 }, null],
    [{ next_offset: 1, total: 4 }, null],
    [{ next_offset: 2.5, total: 4 }, null],
    [{ total: 2.5 }, null],
    [{ total: Number.MAX_SAFE_INTEGER + 1 }, null],
    [{ has_more: false, total: 4 }, null],
    [{ has_more: false, next_offset: 2, total: 4 }, null],
    [{}, null],
  ] as const)('checks pagination metadata %j', async (metadata, expected) => {
    api.mockResolvedValueOnce({ items: [{}, {}], ...metadata });
    const { result } = mount(legacy);
    await flush();
    expect(result.current.page).toMatchObject({ hasMore: expected !== null, nextOffset: expected });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('treats all as unfiltered when an older server omits capability flags', async () => {
    api.mockResolvedValueOnce({ details: [{ model: 'legacy' }] });
    const { result } = mount({ ...legacy, query: { ...legacy.query, execution_filter: 'all' } });
    await flush();
    expect(result.current).toMatchObject({
      filtersSupported: false,
      filtersUnavailable: false,
      error: null,
      page: { details: [{ __modelName: 'legacy' }] },
    });
  });

  it('returns to the actual previous page after a non-contiguous legacy cursor', async () => {
    api
      .mockResolvedValueOnce({ items: [{}], next_offset: 250, total: 300 })
      .mockResolvedValueOnce({ items: [{}], next_offset: 251, total: 300 })
      .mockResolvedValueOnce({ items: [{}], total: 252 })
      .mockResolvedValueOnce({ items: [{}], total: 1 });
    const { result } = mount(legacy);
    await flush();
    await act(async () => result.current.next());
    await act(async () => result.current.next());
    expect(result.current.offset).toBe(250);
    expect(result.current.page?.details).toHaveLength(2);
    await act(async () => result.current.previous());
    expect(queries().map((query) => query?.offset)).toEqual([0, 250, 251, 0]);
  });

  it('drops an unverified continuation without caching or retrying the rejected rows', async () => {
    api
      .mockResolvedValueOnce({
        execution_filters_supported: true,
        items: [{ model: 'verified' }],
        next_offset: 1,
        has_more: true,
        snapshot,
      })
      .mockResolvedValueOnce({ items: [{ model: 'unverified' }], has_more: true, next_offset: 2 })
      .mockResolvedValueOnce({ items: [{ model: 'restored' }] });
    const { result, rerender } = mount(options);
    await flush();
    expect(result.current.page?.details[0].__modelName).toBe('verified');
    await act(async () => result.current.next());
    expect(lastRequest().query).toEqual({ ...options.query, limit: 199, offset: 1, snapshot });
    expect(result.current).toMatchObject({
      filtersSupported: false,
      filtersUnavailable: true,
      error: 'detail_desk.filters_unavailable',
      page: null,
      loading: false,
    });
    expect(useUsageStatsStore.getState().usageDetails).toEqual([]);
    expect(useUsageStatsStore.getState().detailsPage?.details).toEqual([]);
    act(result.current.next);
    act(result.current.previous);
    act(result.current.refresh);
    rerender({ ...options, active: false });
    rerender({ ...options, query: { ...options.query } });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    rerender(legacy);
    await flush();
    expect(result.current.page?.details[0].__modelName).toBe('restored');
    expect(result.current.error).toBeNull();
    expect(lastRequest().query).toEqual({ ...legacy.query, offset: 0 });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('retains partial token counts, cache aliases and reported zeros without inventing totals', () => {
    const partial = normalizeUsageDetail({ tokens: { input_tokens: 10, output_tokens: 4 } }, 0);
    expect(partial.tokens).toMatchObject({ input_tokens: 10, output_tokens: 4 });
    expect(partial.tokens).not.toHaveProperty('total_tokens');
    const cached = normalizeUsageDetail({ tokens: { cache_tokens: 8, total_tokens: null } }, 0);
    expect(cached.tokens.cached_tokens).toBe(8);
    expect(cached.tokens).not.toHaveProperty('total_tokens');
    const zero = normalizeUsageDetail({ tokens: { input_tokens: 2, total_tokens: 0 } }, 0);
    expect(zero.tokens).toMatchObject({ input_tokens: 2, total_tokens: 0 });
  });
});

describe('useDetailPage', () => {
  it('defers first access, skips discarded mounts and retains only the same query on reactivation', async () => {
    mount().unmount();
    const { result, rerender } = mount({ ...options, active: false });
    await flush();
    rerender({ ...options, pending: true });
    await flush();
    expect(load).not.toHaveBeenCalled();

    const first = defer();
    rerender(options);
    await flush();
    rerender({ ...options, onRefresh: vi.fn() });
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve(fragment(0, 1)));
    const page = result.current.page;
    rerender({ ...options, active: false });
    rerender(options);
    await flush();
    expect(result.current.page).toBe(page);
    expect(load).toHaveBeenCalledTimes(1);

    const changed = { ...options, query: { ...options.query } };
    rerender({ ...changed, active: false });
    expect(result.current.page).toBeNull();
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    const late = defer();
    rerender(changed);
    await flush();
    const { signal } = lastRequest();
    rerender({ ...changed, active: false });
    expect(signal?.aborted).toBe(true);
    await act(async () => late.reject(missing));
    expect(result.current).toMatchObject({ unsupported: false, loading: false, error: null });
  });

  it('replaces full pages, keeps the initial snapshot on the final page and reads backwards', async () => {
    load.mockImplementation(async ({ query }) => {
      const offset = query!.offset!;
      return fragment(offset, offset === 400 ? 3 : 200, {
        snapshot: offset === 0 ? snapshot : undefined,
        hasMore: offset < 400,
        nextOffset: offset < 400 ? offset + 200 : null,
      });
    });
    const { result } = mount();
    await flush();
    expect(lastRequest().query).toEqual({ ...options.query, offset: 0 });
    await act(async () => {
      result.current.previous();
      result.current.next();
      result.current.next();
    });
    expect(result.current.offset).toBe(200);
    expect(result.current.page?.details).toHaveLength(200);
    expect(result.current.page?.details[0].__modelName).toBe('sample-200');
    await act(async () => result.current.next());
    expect(result.current.page).toMatchObject({ offset: 400, snapshot, hasMore: false });
    expect(result.current.page?.details).toHaveLength(3);
    await act(async () => result.current.next());
    await act(async () => result.current.previous());
    await act(async () => result.current.previous());
    expect(queries().map((q) => q?.offset)).toEqual([0, 200, 400, 200, 0]);
    for (const [request] of load.mock.calls.slice(1)) {
      expect(request.query).toMatchObject({ ...options.query, snapshot });
      expect(request.appendTo).toBeUndefined();
    }
  });

  it('fills a short page one fragment per click and never appends across a page boundary', async () => {
    const { clearUsageStats, loadUsageDetails } = useUsageStatsStore.getState();
    clearUsageStats();
    load.mockImplementation(loadUsageDetails);
    vi.mocked(usageApi.getUsageDetails).mockImplementation(
      async ({ offset: start = 0, model } = {}) => {
        if (model === 'other') return { items: [{ model }] };
        const count = start === 1 ? 198 : 1;
        return {
          items: Array.from({ length: count }, (_, index) => ({
            model: 'sample-' + (start + index),
          })),
          offset: start,
          has_more: start < 200,
          next_offset: start < 200 ? start + count : null,
          request_path_supported: true,
          execution_filters_supported: true,
        };
      }
    );
    const { result } = mount();
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ pathSupported: true, filtersSupported: true });
    const first = result.current.page;
    await loadUsageDetails({ query: { model: 'other' } });
    expect(useUsageStatsStore.getState().usageDetails[0].__modelName).toBe('other');
    await act(async () => result.current.next());
    expect(lastRequest().appendTo).toBe(first);
    expect(result.current.page).toMatchObject({ offset: 0, nextOffset: 199, hasMore: true });
    expect(result.current.page?.details).toHaveLength(199);
    expect(result.current.page?.details[0].__modelName).toBe('sample-0');
    await act(async () => result.current.next());
    expect(result.current.offset).toBe(0);
    expect(result.current.page?.details).toHaveLength(200);
    await act(async () => result.current.next());
    expect(lastRequest().appendTo).toBeUndefined();
    expect(result.current.page).toMatchObject({ offset: 200, nextOffset: null, hasMore: false });
    expect(result.current.page?.details).toHaveLength(1);
    expect(useUsageStatsStore.getState().usageDetails).toHaveLength(1);
    expect(queries().map((q) => [q?.offset, q?.limit])).toEqual([
      [0, 200],
      [1, 199],
      [199, 1],
      [200, 200],
    ]);
  });

  it('uses requested offsets for legacy responses without a cursor, snapshot or echoed offset', async () => {
    load
      .mockResolvedValueOnce(fragment(0, 200, { hasMore: undefined, totalMatched: 401 }))
      .mockResolvedValueOnce(fragment(200, 200, { offset: 0, hasMore: true }))
      .mockResolvedValueOnce(fragment(400, 1, { offset: 0 }))
      .mockResolvedValueOnce(fragment(200, 200, { offset: 0, hasMore: true }));
    const { result } = mount();
    await flush();
    await act(async () => result.current.next());
    expect(result.current.page).toMatchObject({ offset: 200, nextOffset: 400, hasMore: true });
    await act(async () => result.current.next());
    expect(result.current.offset).toBe(400);
    expect(result.current.page?.hasMore).toBe(false);
    await act(async () => result.current.previous());
    expect(queries().map((q) => q?.offset)).toEqual([0, 200, 400, 200]);
    expect(queries().every((q) => !q?.snapshot)).toBe(true);
  });

  it('starts a new visible page when a short result points to the next page boundary', async () => {
    load
      .mockResolvedValueOnce(fragment(0, 1, { snapshot, hasMore: true, nextOffset: 200 }))
      .mockResolvedValueOnce(fragment(200, 3));
    const { result } = mount();
    await flush();
    await act(async () => result.current.next());
    expect(lastRequest().appendTo).toBeUndefined();
    expect(lastRequest().query).toMatchObject({ offset: 200, limit: 200, snapshot });
    expect(result.current.offset).toBe(200);
  });

  it('bounds an oversized continuation and resumes at the first row not displayed', async () => {
    const combined = fragment(0, 201);
    load
      .mockResolvedValueOnce(fragment(0, 199, { nextOffset: 199, hasMore: true }))
      .mockResolvedValueOnce(combined)
      .mockResolvedValueOnce(fragment(200, 1));
    const { result } = mount();
    await flush();
    await act(async () => result.current.next());
    expect(lastRequest().query).toMatchObject({ offset: 199, limit: 1 });
    expect(result.current.page?.details).toHaveLength(200);
    expect(combined.details).toHaveLength(201);
    await act(async () => result.current.next());
    expect(lastRequest().query).toMatchObject({ offset: 200, limit: 200 });
    expect(result.current.page?.details[0].__modelName).toBe('sample-200');
  });

  it('restarts local refresh at zero and cannot be reset by an expired superseded request', async () => {
    load.mockResolvedValueOnce(fragment(0, 200, { snapshot, hasMore: true, nextOffset: 200 }));
    const { result } = mount();
    await flush();
    const slow = defer();
    act(result.current.next);
    const old = lastRequest();
    load.mockResolvedValueOnce(fragment(0, 2));
    await act(async () => result.current.refresh());
    expect(old.signal?.aborted).toBe(true);
    await act(async () => slow.reject(expired));
    expect(load).toHaveBeenCalledTimes(3);
    expect(lastRequest().query).toEqual({ ...options.query, offset: 0 });
    expect(lastRequest().appendTo).toBeUndefined();
    expect(result.current.page?.details).toHaveLength(2);
    expect(result.current.page?.snapshot).toBeUndefined();
  });

  it('aborts hidden and debounced reads, ignores late completion, and retains a retryable page', async () => {
    load.mockResolvedValueOnce(fragment(0, 200, { hasMore: true, nextOffset: 200, snapshot }));
    const { result, rerender, unmount } = mount();
    await flush();
    const page = result.current.page;
    const late = defer();
    act(result.current.next);
    const signal = lastRequest().signal;
    rerender({ ...options, pending: true });
    expect(signal?.aborted).toBe(true);
    act(result.current.next);
    act(result.current.refresh);
    rerender(options);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    const retry = defer();
    act(result.current.next);
    await act(async () => late.resolve(fragment(200, 1)));
    expect(result.current.loading).toBe(true);
    expect(result.current.page).toBe(page);
    await act(async () => retry.reject(new Error('offline')));
    expect(result.current.error).toBe('offline');
    expect(result.current.page).toBe(page);
    const last = defer();
    act(result.current.next);
    expect(result.current.error).toBeNull();
    expect(queries().map((q) => q?.offset)).toEqual([0, 200, 200, 200]);
    unmount();
    expect(lastRequest().signal?.aborted).toBe(true);
    await act(async () => last.reject(expired));
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('keeps capabilities through replacement and failure, blocking only on a confirmed downgrade', async () => {
    load.mockResolvedValueOnce(
      fragment(0, 1, { requestPathSupported: true, executionFiltersSupported: true })
    );
    const { result, rerender } = mount();
    await flush();
    const slow = defer();
    rerender({ ...options, query: { ...options.query, request_path: '/old' } });
    expect(result.current.page).toBeNull();
    await flush();
    const old = lastRequest();
    const changed = { ...options, query: { ...options.query, request_path: '/new' } };
    rerender({ ...changed, pending: true });
    expect(old.signal?.aborted).toBe(true);
    load.mockRejectedValueOnce(new Error('failed'));
    rerender(changed);
    await flush();
    await act(async () => slow.reject(missing));
    expect(result.current).toMatchObject({
      page: null,
      offset: 0,
      loading: false,
      unsupported: false,
      error: 'failed',
      pathSupported: true,
      filtersSupported: true,
    });
    load.mockResolvedValueOnce(fragment(0, 1, { executionFiltersSupported: undefined }));
    await act(async () => result.current.refresh());
    expect(lastRequest().query).toEqual({ ...changed.query, offset: 0 });
    expect(result.current).toMatchObject({
      page: null,
      error: 'detail_desk.filters_unavailable',
      pathSupported: false,
      filtersSupported: false,
    });
  });

  it('exposes a current 404 without retries or an ordinary error', async () => {
    load.mockRejectedValueOnce(missing);
    const { result, rerender } = mount();
    await flush();
    expect(result.current).toMatchObject({ unsupported: true, loading: false, error: null });
    rerender({ ...options, active: false });
    rerender(options);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('delegates refresh and explicit expiration to the parent without an extra local read', async () => {
    const onRefresh = vi.fn();
    load.mockResolvedValueOnce(fragment(0, 1, { hasMore: true, nextOffset: 1, snapshot }));
    const { result, rerender } = mount({ ...options, onRefresh });
    await flush();
    load.mockRejectedValueOnce(expired);
    await act(async () => result.current.next());
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
    const changed = { ...options, query: { ...options.query }, onRefresh };
    load.mockResolvedValueOnce(fragment(0, 2));
    rerender(changed);
    await flush();
    expect(lastRequest().query).toEqual({ ...options.query, offset: 0 });
    rerender({ ...changed, pending: true });
    act(result.current.refresh);
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('only retries a snapshot expiration once, without appending or replaying the snapshot', async () => {
    load
      .mockResolvedValueOnce(fragment(0, 1, { hasMore: true, nextOffset: 1, snapshot }))
      .mockRejectedValueOnce(Object.assign(new Error('other conflict'), { status: 409 }))
      .mockRejectedValueOnce(expired)
      .mockRejectedValueOnce(expired);
    const { result } = mount();
    await flush();
    await act(async () => result.current.next());
    expect(result.current.error).toBe('other conflict');
    await act(async () => result.current.next());
    expect(queries().map((q) => [q?.offset, q?.snapshot])).toEqual([
      [0, undefined],
      [1, snapshot],
      [1, snapshot],
      [0, undefined],
    ]);
    expect(lastRequest().appendTo).toBeUndefined();
    expect(result.current.error).toBe(expired.message);
    expect(result.current.loading).toBe(false);
  });

  it.each([0, 1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'stops an invalid or repeated cursor %s',
    async (nextOffset) => {
      load
        .mockResolvedValueOnce(fragment(0, 1, { hasMore: true, nextOffset: 1 }))
        .mockResolvedValueOnce(fragment(1, 1, { hasMore: true, nextOffset }));
      const { result } = mount();
      await flush();
      await act(async () => result.current.next());
      expect(result.current.page).toMatchObject({ nextOffset: null, hasMore: false });
      act(result.current.next);
      expect(load).toHaveBeenCalledTimes(2);
    }
  );
});
