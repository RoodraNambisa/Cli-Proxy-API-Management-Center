import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { configApi } from './config';
import { ConfigWriteVersion } from './configVersion';

const release = { enable: true, logOnly: false, afterSeconds: 12, minBodyBytes: 1024 };
const audit = {
  enable: false,
  keywords: ['example'],
  keywordsBase64: [],
  maxBodyBytes: 40,
  rejectOversize: false,
  caseSensitive: false,
  error: { statusCode: 400, message: '', type: '', code: '' },
};

afterEach(() => vi.restoreAllMocks());

function transport() {
  const original = { ...apiClient.captureConnection(), generation: 11 };
  const capture = vi.spyOn(apiClient, 'captureConnection').mockReturnValue(original);
  const replace = () => {
    capture.mockReturnValue({ ...original, generation: 13 });
  };
  const read = vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(release);
  const write = vi.spyOn(apiClient, 'putAtConnection').mockResolvedValue({});
  const unscopedRead = vi.spyOn(apiClient, 'get').mockResolvedValue(release);
  vi.spyOn(apiClient, 'put').mockResolvedValue({});
  return { original, replace, read, write, unscopedRead };
}

it('keeps the legacy PUT and its readback on the original login', async () => {
  const { original, read, write, unscopedRead } = transport();
  const { signal } = new AbortController();
  await expect(configApi.updateRequestBodyRelease(release, undefined, signal)).resolves.toEqual(
    release
  );
  expect(write).toHaveBeenCalledWith(
    original,
    '/request-body-release',
    {
      value: { enable: true, 'log-only': false, 'after-seconds': 12, 'min-body-bytes': 1024 },
    },
    { signal }
  );
  expect(read).toHaveBeenCalledWith(original, '/request-body-release', { signal });
  expect(unscopedRead).not.toHaveBeenCalled();
});

it('stops between a write and a read when the same server has a new login', async () => {
  const { replace, read, write, unscopedRead } = transport();
  const acknowledge = async () => {
    replace();
    return {};
  };
  write.mockImplementation(acknowledge);
  vi.mocked(apiClient.put).mockImplementation(acknowledge);
  await expect(configApi.updateRequestBodyRelease(release)).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(read).not.toHaveBeenCalled();
  expect(unscopedRead).not.toHaveBeenCalled();
});

it('forwards panel cancellation to the versioned write and skips its readback', async () => {
  const { original, read } = transport();
  const version = new ConfigWriteVersion(original, '"abc"', new AbortController().signal);
  const abort = new AbortController();
  const write = vi.spyOn(version, 'write').mockImplementation(async () => {
    abort.abort();
  });
  await expect(
    configApi.updateRequestBodyAudit(audit, version, abort.signal)
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(write).toHaveBeenCalledWith(
    'PUT',
    '/request-body-audit',
    expect.objectContaining({
      value: expect.objectContaining({ 'max-body-bytes': 40 }),
    }),
    { signal: abort.signal }
  );
  expect(read).not.toHaveBeenCalled();
});

it('distinguishes an acknowledged write with a failed readback from a rejected write', async () => {
  const { read, write } = transport();
  read.mockRejectedValueOnce(new Error('offline'));
  await expect(configApi.updateRequestBodyAudit(audit)).resolves.toBeNull();
  write.mockRejectedValueOnce(new Error('refused'));
  await expect(configApi.updateRequestBodyAudit(audit)).rejects.toThrow('refused');
  expect(write).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledOnce();
});

it('ignores a readback if the session ended during the GET', async () => {
  const { replace, read } = transport();
  read.mockImplementation(async () => {
    replace();
    return release;
  });
  await expect(configApi.updateRequestBodyRelease(release)).rejects.toMatchObject({
    name: 'AbortError',
  });
});

it.each([null, 'login page', [], {}, { error: 'unavailable' }, { 'request-body-release': null }])(
  'does not adopt defaults from a successful HTTP response without configuration (%j)',
  async (response) => {
    const { read, unscopedRead } = transport();
    read.mockResolvedValue(response);
    unscopedRead.mockResolvedValue(response);
    await expect(configApi.getRequestBodyRelease()).rejects.toMatchObject({
      code: 'invalid_config_response',
    });
    await expect(configApi.updateRequestBodyRelease(release)).resolves.toBeNull();
  }
);

it('uses the same conversion for old flat values and wrapped configuration', async () => {
  const { read, unscopedRead } = transport();
  unscopedRead.mockResolvedValueOnce({
    requestBodyAudit: { 'max-body-bytes': '40', 'reject-oversize': 'off', keywords: [' example '] },
  });
  read.mockResolvedValueOnce({
    'max-body-bytes': '40',
    rejectOversize: false,
    keywords: ['example'],
  });
  const before = await configApi.getRequestBodyAudit();
  expect(before).toMatchObject({ maxBodyBytes: 40, rejectOversize: false, keywords: ['example'] });
  expect(await configApi.updateRequestBodyAudit(audit)).toEqual(before);
});
