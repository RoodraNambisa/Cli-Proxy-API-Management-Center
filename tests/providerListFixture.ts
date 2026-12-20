import { expect, vi } from 'vitest';
import { apiClient } from '@/services/api/client';

type ProviderRow = Record<string, unknown>;

// Model a JSON round trip so editing the form cannot mutate the stored fixture.
export function mockListPut(section: string, persist: (rows: ProviderRow[]) => void) {
  const put = vi.fn(async (path: string, payload: unknown) => {
    expect(path).toBe('/' + section);
    expect(Array.isArray(payload)).toBe(true);
    persist(JSON.parse(JSON.stringify(payload)));
    return {};
  });
  if (section === 'openai-compatibility' || section === 'codex-api-key') {
    vi.spyOn(apiClient, 'put').mockImplementation(put);
  } else {
    vi.spyOn(apiClient, 'putAtConnection').mockImplementation((_, url, data, options) => {
      expect(options?.signal?.aborted).toBe(false);
      return put(url, data);
    });
  }
  return put;
}
