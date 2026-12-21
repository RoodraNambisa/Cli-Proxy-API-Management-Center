import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { configApi } from './config';
import { providerWriteOptions } from './providerSnapshot';
import { assertNotAborted } from './requestSignal';

afterEach(() => vi.restoreAllMocks());

function legacyController() {
  const owner = new AbortController();
  Object.defineProperty(owner.signal, 'throwIfAborted', { value: undefined });
  return owner;
}

it('loads the display preferences on browsers with a basic AbortSignal', async () => {
  const owner = legacyController();
  const get = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce('management-ui:\n  credential-traffic: true\n');
  const config = await configApi.getConfig(owner.signal);
  expect(config.raw?.['management-ui']).toMatchObject({ 'credential-traffic': true });
  expect(get.mock.calls.map((c) => c[1])).toEqual(['/config', '/config.yaml']);
});

it('stops before the fallback read and keeps the original cancellation reason', async () => {
  const owner = legacyController();
  const get = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
  const pending = configApi.getConfig(owner.signal);
  const reason = new Error('request replaced');
  owner.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(get).toHaveBeenCalledOnce();
});

it('checks legacy provider writes without requiring a native helper', () => {
  const owner = legacyController();
  const request = { connection: apiClient.captureConnection(), signal: owner.signal };
  expect(providerWriteOptions(request, '/codex-api-key').signal).toBe(owner.signal);
  owner.abort();
  expect(() => providerWriteOptions(request, '/codex-api-key')).toThrow(
    expect.objectContaining({ name: 'AbortError' })
  );
  Object.defineProperty(owner.signal, 'reason', { value: undefined });
  expect(() => assertNotAborted(owner.signal)).toThrow(
    expect.objectContaining({ name: 'AbortError' })
  );
});
