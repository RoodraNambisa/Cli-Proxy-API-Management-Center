import axios from 'axios';
import { expect, test, vi } from 'vitest';
import { apiClient } from './client';
import { modelsApi } from './models';

const base = 'https://models.test';

test('uses only the management client for the directory and exposes only distinct model IDs', async () => {
  const signal = new AbortController().signal;
  const client = vi.spyOn(apiClient, 'get').mockResolvedValue({
    object: 'list',
    data: [{ id: 'm-one', description: 'ignored' }, { id: 'm-two' }, { id: 'm-one' }],
  });
  const legacy = vi.spyOn(axios, 'get').mockRejectedValue(new Error('unexpected request'));
  await expect(modelsApi.fetchAvailableModels(signal)).resolves.toEqual([
    { name: 'm-one' },
    { name: 'm-two' },
  ]);
  expect(client).toHaveBeenCalledWith('/available-models', { signal });
  expect(legacy).not.toHaveBeenCalled();
});

test('rejects invalid lists instead of normalizing them to zero or a partial count', async () => {
  const client = vi.spyOn(apiClient, 'get');
  const legacy = vi.spyOn(axios, 'get');
  for (const data of [
    '<!DOCTYPE html>',
    null,
    {},
    { object: 'error', data: [] },
    { object: 'list', error: 'unavailable', data: [] },
    { object: 'list', success: false, data: [] },
    { object: 'list', status: 'error', data: [] },
    { object: 'list', code: 403, data: [] },
    { object: 'list', data: {} },
    { object: 'list', data: [null] },
    { object: 'list', data: [{ id: '  ' }] },
    { object: 'list', data: [{ id: 'valid' }, { id: 1 }] },
    { object: 'list', data: [{ id: {} }] },
    { object: 'list', data: ['<html>'] },
  ]) {
    client.mockResolvedValueOnce(data);
    legacy.mockResolvedValueOnce({ data });
    await expect(modelsApi.fetchAvailableModels()).rejects.toThrow();
    await expect(modelsApi.fetchModels(base)).rejects.toThrow();
  }
});

test('accepts compatible legacy lists without treating them as management responses', async () => {
  const client = vi.spyOn(apiClient, 'get');
  const legacy = vi.spyOn(axios, 'get');
  const signal = new AbortController().signal;
  for (const [data, expected] of [
    [[], []],
    [{ data: [] }, []],
    [{ models: ['m', 'M'] }, [{ name: 'm' }]],
    [{ data: { models: [{ model: 'm' }] } }, [{ name: 'm' }]],
    [{ object: 'list', data: [{ name: 'm', display_name: 'M' }] }, [{ name: 'm', alias: 'M' }]],
    [{ object: 'list', data: ['m'] }, [{ name: 'm' }]],
  ]) {
    client.mockResolvedValueOnce(data);
    legacy.mockResolvedValueOnce({ data });
    await expect(modelsApi.fetchAvailableModels()).rejects.toThrow();
    await expect(modelsApi.fetchModels(base, 'fixture', {}, signal)).resolves.toEqual(expected);
  }
  expect(legacy).toHaveBeenCalledWith(
    `${base}/v1/models`,
    expect.objectContaining({ headers: { Authorization: 'Bearer fixture' }, signal })
  );
});

test('Gemini pagination uses the original management connection and stops on a cyclic cursor', async () => {
  const connection = apiClient.captureConnection();
  const signal = new AbortController().signal;
  const post = vi
    .spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({
      status_code: 200,
      body: { models: [{ name: 'models/first' }], nextPageToken: 'loop' },
    })
    .mockResolvedValue({
      status_code: 200,
      body: {
        models: [{ name: 'models/First' }, { name: 'models/second' }],
        nextPageToken: 'loop',
      },
    });
  const models = await modelsApi.fetchGeminiModelsViaApiCall(
    base,
    'unused',
    { 'X-Goog-Api-Key': 'custom' },
    { connection, signal }
  );
  expect(models.map((model) => model.name)).toEqual(['first', 'second']);
  expect(post).toHaveBeenCalledTimes(2);
  post.mock.calls.forEach(([owner, path, payload, options], i) => {
    expect(owner).toBe(connection);
    expect(path).toBe('/api-call');
    expect(payload).toEqual({
      method: 'GET',
      url: base + '/v1beta/models' + (i ? '?pageToken=loop' : ''),
      header: { 'X-Goog-Api-Key': 'custom' },
    });
    expect(options?.signal).toBe(signal);
  });
});

test('cancelling a Gemini lookup drops the page and any next request', async () => {
  const controller = new AbortController();
  const options = { connection: apiClient.captureConnection(), signal: controller.signal };
  const post = vi.spyOn(apiClient, 'postAtConnection').mockImplementation(async () => {
    controller.abort();
    return { status_code: 200, body: { models: [{ name: 'models/old' }], nextPageToken: 'next' } };
  });
  await expect(
    modelsApi.fetchGeminiModelsViaApiCall(base, undefined, {}, options)
  ).rejects.toMatchObject({ name: 'AbortError' });
  await expect(
    modelsApi.fetchGeminiModelsViaApiCall(base, undefined, {}, options)
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(post).toHaveBeenCalledOnce();
});
