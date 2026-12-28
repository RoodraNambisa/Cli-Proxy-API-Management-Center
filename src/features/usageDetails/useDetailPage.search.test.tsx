import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { useUsageStatsStore } from '@/stores/useUsageStatsStore';
import type { UsageDetailsQuery, UsageDetailsResponse } from '@/types';
import { useDetailPage } from './useDetailPage';

vi.mock('@/stores', () => import('@/stores/useUsageStatsStore'));
vi.mock('@/services/api', () => import('@/services/api/usage'));
vi.mock('@/stores/connectionLifecycle', () => ({ onConnectionChange: vi.fn() }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const caller = '0123456789abcdef0123456789abcdef';
const snapshot = '18446744073709551614.0.200';
const query = { search: 'fixture-search', caller_id: caller, request_id: 'Legacy.ID', limit: 2 };
const capabilities = {
  search_supported: true,
  caller_filter_supported: true,
  request_id_supported: true,
};
const verified = { ...capabilities, search_applied: true, caller_filter_applied: true };
const first = {
  ...verified,
  items: [{ model: 'first', request_id: query.request_id }],
  attempt_auth_labels: { '1': 'first label' },
  snapshot,
  next_offset: 1,
  has_more: true,
};

const state = useUsageStatsStore.getState;
const get = () => vi.mocked(apiClient.get);
const flush = () => act(async () => {});
const options = (query: UsageDetailsQuery) => ({ active: true, pending: false, query });
function mount(initial: UsageDetailsQuery) {
  return renderHook(useDetailPage, { initialProps: options(initial), wrapper: StrictMode });
}
function defer() {
  let resolve!: (response: UsageDetailsResponse) => void;
  let reject!: (error: Error) => void;
  get().mockReturnValueOnce(
    new Promise<UsageDetailsResponse>((done, fail) => {
      resolve = done;
      reject = fail;
    })
  );
  return { resolve, reject };
}

beforeEach(() => {
  state().clearUsageStats();
  vi.spyOn(apiClient, 'get').mockRejectedValue(new Error('Unexpected read'));
});

describe('detail filter evidence', () => {
  it('uses each capability independently, including exact ID support without full-text search', async () => {
    get()
      .mockResolvedValueOnce({ request_id_supported: true, items: [{ model: 'original' }] })
      .mockResolvedValueOnce({
        request_id_supported: true,
        items: [{ model: 'exact', request_id: query.request_id }],
      });
    const { result, rerender } = mount({});
    await flush();
    expect(result.current).toMatchObject({
      searchSupported: false,
      callerFilterSupported: false,
      requestIdSupported: true,
      filtersUnavailable: false,
      missingSearchFilter: false,
    });
    rerender(options({ request_id: query.request_id }));
    expect(result.current.page).toBeNull();
    await flush();
    expect(result.current.page?.details[0].__modelName).toBe('exact');
    expect(get().mock.calls[1][1]?.params.request_id).toBe(query.request_id);
    rerender(options({ search: query.search }));
    await flush();
    expect(result.current).toMatchObject({
      missingSearchFilter: true,
      filtersUnavailable: true,
      page: null,
    });
    expect(get()).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ search: query.search }, {}],
    [{ search: query.search }, { search_applied: true }],
    [{ search: query.search }, { search_supported: true }],
    [{ caller_id: caller }, { caller_filter_applied: true }],
    [{ caller_id: caller }, { caller_filter_supported: true, caller_filter_applied: false }],
    [{ request_id: query.request_id }, {}],
    [query, { ...verified, request_id_supported: false }],
    [query, { ...verified, search_applied: false }],
    [query, { ...verified, caller_filter_applied: undefined }],
  ] as const)('discards unverified rows and metadata, case %#', async (filters, flags) => {
    get()
      .mockResolvedValueOnce({
        ...flags,
        details: [{ model: 'ignored' }],
        attempt_auth_labels: { '1': 'ignored' },
        snapshot,
        has_more: true,
        next_offset: 1,
        total: 10,
      })
      .mockResolvedValueOnce({ items: [{ model: 'restored' }] });
    const { result, rerender } = mount(filters);
    await flush();
    expect(result.current).toMatchObject({
      page: null,
      loading: false,
      filtersUnavailable: true,
      missingSearchFilter: true,
      unsupported: false,
      offset: 0,
    });
    expect(state().detailsPage).toMatchObject({
      details: [],
      nextOffset: null,
      totalMatched: null,
    });
    expect(state().detailsPage?.snapshot).toBeUndefined();
    expect(state().detailsPage?.attemptAuthLabels).toBeUndefined();
    expect(state().usageDetails).toEqual([]);
    act(result.current.refresh);
    act(result.current.next);
    act(result.current.previous);
    rerender(options({ ...filters }));
    await flush();
    expect(get()).toHaveBeenCalledTimes(1);
    rerender(options({}));
    await flush();
    expect(result.current).toMatchObject({
      missingSearchFilter: false,
      filtersUnavailable: false,
      page: { details: [{ __modelName: 'restored' }] },
    });
    expect(get().mock.calls[1][1]?.headers).toBeUndefined();
  });

  it('requires fresh evidence on every fragment and recovers on a different search', async () => {
    get()
      .mockResolvedValueOnce({ ...capabilities, items: [] })
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({
        ...verified,
        items: [{ model: 'second', request_id: query.request_id }],
        has_more: true,
        next_offset: 2,
      })
      .mockResolvedValueOnce({
        ...verified,
        search_applied: false,
        items: [{ model: 'ignored', request_id: query.request_id }],
      })
      .mockResolvedValueOnce({ ...verified, items: [] });
    const { result, rerender } = mount({});
    await flush();
    expect(result.current).toMatchObject({
      searchSupported: true,
      callerFilterSupported: true,
      requestIdSupported: true,
      missingSearchFilter: false,
    });
    rerender(options(query));
    await flush();
    await act(async () => result.current.next());
    expect(result.current.page).toMatchObject({
      offset: 0,
      snapshot,
      details: [{ __modelName: 'first' }, { __modelName: 'second' }],
      attemptAuthLabels: first.attempt_auth_labels,
    });
    expect(get().mock.calls[2][1]?.params).toMatchObject({ offset: 1, limit: 1, snapshot });
    expect(get().mock.calls[2][1]?.headers).toEqual(get().mock.calls[1][1]?.headers);
    await act(async () => result.current.next());
    expect(result.current).toMatchObject({
      page: null,
      filtersUnavailable: true,
      missingSearchFilter: true,
      searchSupported: true,
    });
    expect(state().usageDetails).toEqual([]);
    rerender(options({ ...query, search: 'another' }));
    await flush();
    expect(result.current).toMatchObject({
      page: { details: [] },
      missingSearchFilter: false,
      error: null,
    });
    expect(get().mock.calls[4][1]?.params).not.toHaveProperty('snapshot');
  });

  it.each([
    { request_id: 'legacy.id' },
    { request_id: query.request_id + '-suffix' },
    { client_request_id: query.request_id, upstream_request_id: query.request_id },
  ])('rejects an inexact ID in the second fragment, case %#', async (row) => {
    get()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ ...verified, details: [row] });
    const { result } = mount(query);
    await flush();
    expect(result.current.page?.details).toHaveLength(1);
    await act(async () => result.current.next());
    expect(result.current).toMatchObject({ page: null, missingSearchFilter: true });
    expect(state().usageDetails).toEqual([]);
    expect(state().detailsPage?.attemptAuthLabels).toBeUndefined();
  });

  it('drops a previously accepted short page when a continuation loses caller confirmation', async () => {
    get()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ ...verified, caller_filter_applied: false, items: [{}] });
    const { result } = mount(query);
    await flush();
    await act(async () => result.current.next());
    expect(result.current).toMatchObject({
      page: null,
      missingSearchFilter: true,
      filtersUnavailable: true,
    });
    expect(state().usageDetails).toEqual([]);
    expect(state().detailsPage?.attemptAuthLabels).toBeUndefined();
  });

  it('keeps blocking other unverified filters after the search is removed', async () => {
    get()
      .mockResolvedValueOnce({ ...capabilities, items: [{ model: 'ignored' }] })
      .mockResolvedValueOnce({ ...capabilities, items: [{ model: 'restored' }] });
    const { result, rerender } = mount({ search: query.search, session_id: 'fixture-session' });
    await flush();
    expect(result.current.missingSearchFilter).toBe(true);
    rerender(options({ session_id: 'fixture-session' }));
    await flush();
    expect(result.current).toMatchObject({
      page: null,
      filtersUnavailable: true,
      missingSearchFilter: false,
    });
    expect(get()).toHaveBeenCalledTimes(1);
    rerender(options({}));
    await flush();
    expect(result.current.page?.details[0].__modelName).toBe('restored');
  });

  it.each([null, '<html>sign in</html>', {}, { items: 'unexpected' }])(
    'does not enable URL searches from a malformed success response, case %#',
    async (body) => {
      get().mockResolvedValueOnce(body);
      const { result } = mount({});
      await flush();
      expect(result.current.sourceHeaderSupported).toBeUndefined();
      expect(result.current.page).toBeNull();
      expect(result.current.error).toBeTruthy();
    }
  );

  it('does not downgrade private picker text after a malformed or older response', async () => {
    get()
      .mockResolvedValueOnce({ ...capabilities, source_header_supported: true, items: [] })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ details: [] });
    const { result, rerender } = mount({});
    await flush();
    expect(result.current.sourceHeaderSupported).toBe(true);
    rerender(options({ model: 'malformed' }));
    await flush();
    expect(result.current.error).toBeTruthy();
    expect(result.current.sourceHeaderSupported).toBe(true);
    rerender(options({ model: 'mixed' }));
    await flush();
    expect(result.current.sourceHeaderSupported).toBe(true);
    expect(get()).toHaveBeenCalledTimes(3);
  });

  it('requires IP header evidence on every page and never retries a removed header as a URL parameter', async () => {
    const ip = '192.0.2.4';
    const flags = { client_ip_header_supported: true, client_ip_header_applied: true };
    get()
      .mockResolvedValueOnce({ items: [], client_ip_header_supported: true })
      .mockResolvedValueOnce({ ...first, ...flags, items: [{ client_ip: ip }] })
      .mockResolvedValueOnce({ items: [{ client_ip: ip }] })
      .mockResolvedValueOnce({ ...flags, items: [] });
    const { result, rerender } = mount({});
    await flush();
    rerender(options({ client_ip: ip, limit: 2 }));
    await flush();
    expect(result.current.page?.details[0].client_ip).toBe(ip);
    await act(async () => result.current.next());
    expect(result.current).toMatchObject({ page: null, missingSearchFilter: true });
    rerender(options({ client_ip: '192.0.2.5' }));
    await flush();
    expect(result.current.page?.details).toEqual([]);
    expect(get()).toHaveBeenCalledTimes(4);
    for (const [, req] of get().mock.calls.slice(1)) {
      expect(req?.params).not.toHaveProperty('client_ip');
      expect(req?.headers).toHaveProperty('X-CPA-Usage-Client-IP');
    }
  });

  it('does not show the last verified page after an empty response or a missing endpoint', async () => {
    get()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(Object.assign(new Error('missing'), { status: 404 }));
    const initial = mount(query);
    await flush();
    await act(async () => initial.result.current.next());
    expect(initial.result.current).toMatchObject({ page: null, missingSearchFilter: true });
    initial.unmount();
    const { result } = mount(query);
    await flush();
    await act(async () => result.current.next());
    expect(result.current).toMatchObject({ page: null, unsupported: true });
    expect(state().usageDetails).toEqual([]);
  });
});

describe('detail search request ownership', () => {
  it('aborts replaced reads and ignores their late success and 404 through unmount', async () => {
    const slow = defer();
    const missing = defer();
    get().mockResolvedValueOnce(first);
    const { result, rerender, unmount } = mount({ search: 'previous' });
    await flush();
    rerender(options({ search: 'next' }));
    await flush();
    rerender(options(query));
    await flush();
    expect(get().mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(get().mock.calls[1][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      slow.resolve({ items: [{ model: 'late' }] });
      missing.reject(Object.assign(new Error('missing'), { status: 404 }));
    });
    expect(result.current).toMatchObject({
      missingSearchFilter: false,
      unsupported: false,
      page: { snapshot },
    });
    expect(state().usageDetails[0].__modelName).toBe('first');
    const last = defer();
    act(result.current.next);
    unmount();
    expect(get().mock.calls[3][1]?.signal?.aborted).toBe(true);
    await act(async () => last.resolve({ items: [{}] }));
    expect(state().detailsLoading).toBe(false);
  });

  it('restarts an expired snapshot with the same filters, without appending old rows', async () => {
    get()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(
        Object.assign(new Error('usage_detail_snapshot_expired'), { status: 409 })
      )
      .mockResolvedValueOnce({
        ...verified,
        items: [{ model: 'restarted', request_id: query.request_id }],
      });
    const { result } = mount(query);
    await flush();
    await act(async () => result.current.next());
    const calls = get().mock.calls.map(([, config]) => config);
    expect(calls.map((config) => config?.params.offset)).toEqual([0, 1, 0]);
    expect(calls[1]?.params.snapshot).toBe(snapshot);
    expect(calls[2]).toMatchObject({ params: calls[0]?.params, headers: calls[0]?.headers });
    expect(calls[2]?.params).not.toHaveProperty('snapshot');
    expect(result.current).toMatchObject({
      error: null,
      page: { details: [{ __modelName: 'restarted' }] },
    });
  });

  it('transports the exact ID by header on every page and requires confirmation', async () => {
    const flags = { ...capabilities, request_id_header_supported: true };
    get()
      .mockResolvedValueOnce({ ...flags, items: [] })
      .mockResolvedValueOnce({ ...first, ...flags, request_id_header_applied: true })
      .mockResolvedValueOnce({ ...flags, items: first.items });
    const { result, rerender } = mount({});
    await flush();
    rerender(options({ request_id: query.request_id }));
    await flush();
    expect(result.current.page?.details).toHaveLength(1);
    await act(async () => result.current.next());
    for (const [, request] of get().mock.calls.slice(1)) {
      expect(request?.params).not.toHaveProperty('private_request_id');
      expect(request?.params).not.toHaveProperty('request_id');
      expect(request?.headers?.['X-CPA-Usage-Request-ID']).toBe(
        btoa(query.request_id).replace(/=+$/, '')
      );
    }
    expect(result.current).toMatchObject({ page: null, missingSearchFilter: true });
    expect(state().usageDetails).toEqual([]);
  });

  it('keeps a short first fragment when the exact ID moves from the URL to a header', async () => {
    const id = query.request_id;
    const flags = { request_id_supported: true, request_id_header_supported: true };
    get()
      .mockResolvedValueOnce({ request_id_supported: true, items: [] })
      .mockResolvedValueOnce({
        ...flags,
        items: first.items,
        attempt_auth_labels: first.attempt_auth_labels,
        snapshot,
        next_offset: 1,
        has_more: true,
      })
      .mockResolvedValueOnce({
        ...flags,
        request_id_header_applied: true,
        items: [{ model: 'second', request_id: id }],
        attempt_auth_labels: { '2': 'second label' },
        offset: 1,
        total: 2,
        has_more: false,
      });
    const { result, rerender } = mount({});
    await flush();
    rerender(options({ request_id: id, limit: 2 }));
    await flush();
    expect(get().mock.calls[1][1]?.params).toMatchObject({ request_id: id, offset: 0 });
    await act(async () => result.current.next());
    expect(get()).toHaveBeenCalledTimes(3);
    const continuation = get().mock.calls[2][1];
    expect(continuation?.params).toMatchObject({ offset: 1, limit: 1, snapshot });
    expect(continuation?.params).not.toHaveProperty('request_id');
    expect(continuation?.headers?.['X-CPA-Usage-Request-ID']).toBe(btoa(id).replace(/=+$/, ''));
    expect(result.current.page).toMatchObject({
      offset: 0,
      snapshot,
      hasMore: false,
      details: [{ __modelName: 'first' }, { __modelName: 'second' }],
      attemptAuthLabels: { '1': 'first label', '2': 'second label' },
    });
    expect(state().usageDetails).toBe(result.current.page?.details);
  });

  it.each([
    { request_id: 'Replacement.ID' },
    { source_header: 'other@example.invalid' },
    { snapshot: '2.0.200' },
  ])('isolates changed queries during an ID transport upgrade, case %#', async (change) => {
    const origin = { request_id: query.request_id, source_header: 'first@example.invalid' };
    const next = { ...origin, offset: 1, snapshot, private_request_id: true, ...change };
    const flags = {
      request_id_supported: true,
      request_id_header_supported: true,
      source_header_supported: true,
      source_header_applied: true,
    };
    get()
      .mockResolvedValueOnce({ ...flags, items: first.items, snapshot, has_more: true })
      .mockResolvedValueOnce({
        ...flags,
        request_id_header_applied: true,
        items: [{ model: 'replacement', request_id: next.request_id }],
      });
    const previous = await state().loadUsageDetails({ query: origin });
    expect(previous.details).toHaveLength(1);
    const result = await state().loadUsageDetails({ query: next, appendTo: previous });
    expect(result.details.map((row) => row.__modelName)).toEqual(['replacement']);
  });

  it('does not append a verified result to rows from another filter or snapshot', async () => {
    get()
      .mockResolvedValueOnce(first)
      .mockResolvedValue({ ...verified, items: [{ model: 'new', request_id: query.request_id }] });
    const old = await state().loadUsageDetails({ query });
    const changed = await state().loadUsageDetails({
      append: true,
      query: { ...query, offset: 1, snapshot, search: 'replacement' },
    });
    const different = await state().loadUsageDetails({
      appendTo: old,
      query: { ...query, offset: 1, snapshot: '2.0.200' },
    });
    for (const page of [changed, different]) {
      expect(page.details.map((row) => row.__modelName)).toEqual(['new']);
      expect(page.attemptAuthLabels).toBeUndefined();
    }
  });

  it('ignores pre-canceled replacements and never revives a cleared shared page', async () => {
    get()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({
        ...verified,
        items: [{ model: 'current', request_id: query.request_id }],
      });
    const page = await state().loadUsageDetails({ query });
    const canceled = new AbortController();
    canceled.abort();
    await expect(
      state().loadUsageDetails({ query: { search: 'new' }, signal: canceled.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(state().detailsPage).toBe(page);
    // Summary refreshes can clear the shared rows while the hook still owns its page.
    useUsageStatsStore.setState({ usageDetails: [] });
    const result = await state().loadUsageDetails({
      append: true,
      query: { ...query, offset: 1, snapshot },
    });
    expect(get()).toHaveBeenCalledTimes(2);
    expect(result.details.map((row) => row.__modelName)).toEqual(['current']);
  });

  it('keeps a late 404 from disabling a newer consumer or leaking input into errors or storage', async () => {
    const save = vi.spyOn(Storage.prototype, 'setItem');
    const slow = defer();
    get().mockResolvedValue(first);
    const late = state().loadUsageDetails({ query: { search: 'earlier' } });
    await state().loadUsageDetails({ query });
    slow.reject(Object.assign(new Error('earlier'), { status: 404 }));
    await expect(late).rejects.toMatchObject({ status: 404 });
    await state().loadUsageDetails({ query });
    expect(get()).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(state().detailsPage)).not.toContain(query.search);
    expect(save).not.toHaveBeenCalled();
  });

  it('redacts transient failures, allows retry and distinguishes rejected filters from empty results', async () => {
    get()
      .mockRejectedValueOnce(new Error('reflected ' + query.search))
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(Object.assign(new Error(query.search), { status: 400 }));
    const { result } = mount(query);
    await flush();
    expect(result.current).toMatchObject({
      error: 'usage_stats.loading_error',
      missingSearchFilter: false,
    });
    expect(state().detailsError).toBe('usage_stats.loading_error');
    await act(async () => result.current.refresh());
    expect(result.current.page?.details).toHaveLength(1);
    await act(async () => result.current.next());
    expect(result.current).toMatchObject({
      page: null,
      missingSearchFilter: true,
      filtersUnavailable: true,
    });
    expect(result.current.error).not.toContain(query.search);
    expect(state().usageDetails).toEqual([]);
    expect(state().detailsError).not.toContain(query.search);
  });
});
