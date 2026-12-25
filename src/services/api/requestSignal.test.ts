import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { configApi } from './config';
import { configResponse } from '../../../tests/fixtures/configResponse';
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
  const read = vi
    .spyOn(apiClient, 'requestRawAtConnection')
    .mockResolvedValueOnce(configResponse({}, 'W/"weak"'));
  const get = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockResolvedValueOnce('management-ui:\n  credential-traffic: true\n');
  const config = await configApi.getConfig(owner.signal);
  expect(config.raw?.['management-ui']).toMatchObject({ 'credential-traffic': true });
  expect(read.mock.calls[0][1].url).toBe('/config');
  expect(config.sourceETag).toBeUndefined();
  expect(get.mock.calls.map((c) => c[1])).toEqual(['/config.yaml']);
});

it('stops before the fallback read and keeps the original cancellation reason', async () => {
  const owner = legacyController();
  const get = vi.spyOn(apiClient, 'requestRawAtConnection').mockResolvedValue(configResponse({}));
  const yaml = vi.spyOn(apiClient, 'getAtConnection');
  const pending = configApi.getConfig(owner.signal);
  const reason = new Error('request replaced');
  owner.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(get).toHaveBeenCalledOnce();
  expect(yaml).not.toHaveBeenCalled();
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
