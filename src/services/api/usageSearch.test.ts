import { describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { usageApi } from './usage';
import type { UsageCallerFacetsResponse } from '@/types';

const caller = '0123456789abcdef0123456789abcdef';
const range = { from: '2026-10-01T00:00:00Z', to: '2026-10-02T00:00:00Z' };
const facets: UsageCallerFacetsResponse = {
  kind: 'caller',
  items: [{ value: caller, label: 'fixture…01', total_requests: 3 }],
  total: 1,
};

it('keeps exact IDs in a separate header and rejects invalid lengths', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ items: [] });
  try {
    const query = { request_id: 'Old.1:4', private_request_id: true, search: 'case' };
    await usageApi.getUsageDetails(query);
    const options = get.mock.lastCall?.[1];
    expect(options?.params).not.toHaveProperty('request_id');
    expect(options?.params).not.toHaveProperty('private_request_id');
    expect(options?.headers).toMatchObject({
      'X-CPA-Usage-Request-ID': btoa(query.request_id).replace(/=+$/, ''),
      'X-CPA-Usage-Search': btoa(query.search).replace(/=+$/, ''),
    });
    expect(query.request_id).toBe('Old.1:4');
    for (const request_id of ['', 'x y', 'x'.repeat(129)]) {
      expect(() => usageApi.getUsageDetails({ ...query, request_id })).toThrow();
    }
    expect(get).toHaveBeenCalledTimes(1);
  } finally {
    get.mockRestore();
  }
});

it('keeps a private source and picker searches out of URLs on upgraded servers', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ items: [] });
  const email = 'case@example.invalid';
  const encoded = btoa(email).replace(/=+$/, '');
  await usageApi.getUsageDetails({ source_header: email, search: 'trace' });
  await usageApi.getUsageAuths({ q: email, paged: true }, { privateSearch: true });
  await usageApi.getUsageFacets({ kind: 'source', q: email }, { privateSearch: true });
  expect(get).toHaveBeenCalledTimes(3);
  for (const [path, request] of get.mock.calls) {
    expect(JSON.stringify(request?.params)).not.toContain(email);
    expect(request?.params).not.toHaveProperty('source_header');
    expect(request?.params).not.toHaveProperty('q');
    expect(request?.headers).toHaveProperty(
      path === '/usage/details' ? 'X-CPA-Usage-Source' : 'X-CPA-Usage-Search',
      encoded
    );
  }
  expect(() => usageApi.getUsageDetails({ source_header: email, source: 'other' })).toThrow();
  expect(() => usageApi.getUsageDetails({ source_header: 'x'.repeat(2049) })).toThrow();
});

describe('usage detail search transport', () => {
  it('sends only the opaque caller and exact request ID in params alongside two independent UTF-8 headers', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    const signal = new AbortController().signal;
    const query = {
      ...range,
      search: '  用量☃🔎?  ',
      session_id: '合成会话',
      caller_id: caller,
      request_id: 'Legacy-ID.42',
      snapshot: '1.0.100',
      execution_filter: 'retried' as const,
    };
    await usageApi.getUsageDetails(query, { signal });
    expect(get).toHaveBeenCalledWith('/usage/details', {
      timeout: 60_000,
      signal,
      params: {
        ...range,
        caller_id: caller,
        request_id: 'Legacy-ID.42',
        snapshot: query.snapshot,
        execution_filter: 'retried',
        image_aggregation_role: 'delivery',
        offset: 0,
        limit: 200,
        sort_by: 'created_at',
        sort_order: 'desc',
      },
      headers: {
        'X-CPA-Usage-Search': '55So6YeP4piD8J-Ujj8',
        'X-CPA-Usage-Session': '5ZCI5oiQ5Lya6K-d',
      },
    });
    expect(query.search).toBe('  用量☃🔎?  ');
  });

  it('counts bytes after trimming and drops the header on the next unfiltered request', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    await usageApi.getUsageDetails({ search: '  ' + '測'.repeat(85) + 'x  ' });
    const encoded = get.mock.calls[0][1]?.headers?.['X-CPA-Usage-Search'];
    expect(encoded).toMatch(/^[\w-]{342}$/);
    await usageApi.getUsageDetails();
    expect(get.mock.calls[1][1]?.headers).toBeUndefined();
  });

  it.each([
    '',
    '  ',
    'x\ninjected',
    '\u0000',
    'a\u007fb',
    'a\u0085b',
    '\ud800',
    '測'.repeat(85) + 'xy',
  ])('rejects invalid search inputs before dispatch, case %#', (search) => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    expect(() => usageApi.getUsageDetails({ search })).toThrow(/^Invalid usage search/);
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['', caller.slice(1), caller + '0', caller.toUpperCase(), 'g'.repeat(32), 'masked…01'])(
    'never sends an invalid caller or display label, case %#',
    (caller_id) => {
      const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
      expect(() => usageApi.getUsageDetails({ caller_id })).toThrow(
        'Invalid usage caller reference'
      );
      expect(get).not.toHaveBeenCalled();
    }
  );

  it('sends the IP filter only in the advertised header and never mutates the original query', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ items: [] });
    const query = { client_ip: '192.0.2.9', private_client_ip: true, search: 'sample' };
    await usageApi.getUsageDetails(query);
    const options = get.mock.lastCall?.[1];
    expect(options?.params).not.toHaveProperty('client_ip');
    expect(options?.params).not.toHaveProperty('private_client_ip');
    expect(options?.headers).toMatchObject({
      'X-CPA-Usage-Client-IP': btoa(query.client_ip).replace(/=+$/, ''),
      'X-CPA-Usage-Search': btoa(query.search).replace(/=+$/, ''),
    });
    expect(query.client_ip).toBe('192.0.2.9');
    expect(() => usageApi.getUsageDetails({ private_client_ip: true })).toThrow(RangeError);
  });

  it('sends an exact address alongside a private keyword without putting the keyword in the URL', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ items: [] });
    await usageApi.getUsageDetails({ client_ip: '2001:db8::f', search: 'private' });
    const options = get.mock.lastCall?.[1];
    expect(options?.params).toMatchObject({ client_ip: '2001:db8::f' });
    expect(options?.params).not.toHaveProperty('search');
    expect(options?.headers).toHaveProperty('X-CPA-Usage-Search');
    expect(() => usageApi.getUsageDetails({ client_ip: 'not an address' })).toThrow(RangeError);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('drops echoed headers and error bodies but preserves the response status', async () => {
    const error = Object.assign(new Error('reflected 用量☃🔎?'), {
      status: 400,
      data: { header: '55So6YeP4piD8J-Ujj8' },
    });
    vi.spyOn(apiClient, 'get').mockRejectedValue(error);
    const search = '用量☃🔎?';
    for (const request of [
      usageApi.getUsageDetails({ search }),
      usageApi.getUsageDetails({ client_ip: '192.0.2.9' }),
      usageApi.getUsageFacets({ kind: 'caller', q: search }),
    ]) {
      const failure = await request.catch((cause: unknown) => cause);
      expect(failure).toMatchObject({ status: 400, message: 'Usage request failed' });
      expect(failure).not.toHaveProperty('data');
    }
  });
});

describe('caller facet transport', () => {
  it('loads the default caller options and uses the header for q while source stays in params', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue(facets);
    const signal = new AbortController().signal;
    const result: UsageCallerFacetsResponse = await usageApi.getUsageFacets(
      { ...range, kind: 'caller', q: '' },
      { signal }
    );
    expect(result.items[0]).toEqual(facets.items[0]);
    expect(get).toHaveBeenNthCalledWith(1, '/usage/facets', {
      signal,
      timeout: 60_000,
      params: { ...range, kind: 'caller', limit: 100 },
    });
    const q = '  搜索/选项  ';
    await usageApi.getUsageFacets({ ...range, kind: 'caller', q, limit: 30 }, { signal });
    expect(get).toHaveBeenNthCalledWith(2, '/usage/facets', {
      signal,
      timeout: 60_000,
      params: { ...range, kind: 'caller', limit: 30 },
      headers: { 'X-CPA-Usage-Search': '5pCc57SiL-mAiemhuQ' },
    });
    await usageApi.getUsageFacets({ ...range, kind: 'source', q, limit: 100 }, { signal });
    expect(get).toHaveBeenNthCalledWith(3, '/usage/facets', {
      signal,
      timeout: 60_000,
      params: { ...range, kind: 'source', q: '搜索/选项', limit: 100 },
    });
  });

  it('never exposes legacy source values or malformed caller choices', async () => {
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ kind: 'source', items: [{ value: 'fixture' }] })
      .mockResolvedValueOnce({ ...facets, items: [{ value: 'other', label: 'fixture' }] })
      .mockResolvedValueOnce({ ...facets, items: [{ value: caller }] });
    for (let i = 0; i < 3; i++) {
      await expect(usageApi.getUsageFacets({ kind: 'caller' })).rejects.toThrow(
        'Invalid usage caller facets'
      );
    }
    for (const q of ['a\rb', '测'.repeat(86)]) {
      await expect(usageApi.getUsageFacets({ kind: 'caller', q })).rejects.toThrow(
        /^Invalid usage search/
      );
    }
    expect(get).toHaveBeenCalledTimes(3);
  });
});
