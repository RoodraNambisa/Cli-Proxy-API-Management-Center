import { expect, vi } from 'vitest';
import { AxiosHeaders, type AxiosResponse } from 'axios';
import { apiClient } from '@/services/api/client';

type ProviderRow = Record<string, unknown>;

export function providerResponse(
  data: unknown,
  headers: Record<string, string> = {}
): AxiosResponse {
  return { data, headers, status: 200, statusText: 'OK', config: { headers: new AxiosHeaders() } };
}

export function rejectedWrite(message: string) {
  return Object.assign(new Error(message), { status: 400 });
}

// Model both reads and writes across the JSON boundary and verify that
// a pending editor never falls back to the current global connection.
export function mockListPut(
  section: string,
  read: () => unknown[],
  persist: (rows: ProviderRow[]) => void
) {
  vi.spyOn(apiClient, 'requestRawAtConnection').mockImplementation(async (_, config) => {
    expect(config.url).toBe('/' + section);
    expect(config.method).toBe('GET');
    expect(config.signal?.aborted).toBe(false);
    return providerResponse({ [section]: JSON.parse(JSON.stringify(read())) });
  });
  const put = vi.fn(async (path: string, payload: unknown) => {
    expect(path).toBe('/' + section);
    expect(Array.isArray(payload)).toBe(true);
    persist(JSON.parse(JSON.stringify(payload)));
    return {};
  });
  vi.spyOn(apiClient, 'putAtConnection').mockImplementation((_, url, data, options) => {
    expect(options?.signal?.aborted).toBe(false);
    return put(url, data);
  });
  return put;
}
