import type { ProviderKeyConfig } from '@/types';
import { beforeEach, expect, test, vi } from 'vitest';
import { providerResponse } from '../../../tests/providerListFixture';
import { apiClient } from '@/services/api/client';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { providerWriteOptions, readProviderSnapshot } from '@/services/api/providerSnapshot';
import { useConfigStore } from '@/stores';
import { ProviderSubmission } from '@/features/providerCredentials/submission';
import { legacyWrite, saveLegacyDraft } from './legacyWrite';
import { sources } from './providerSources';
import { prepareToggle, saveToggle } from './providerLists';
import { openAIChanges } from './editorChanges';

const connection = { apiBase: 'https://example.invalid', managementKey: '', timeout: 5000 };
const request = () => ({
  connection,
  signal: new AbortController().signal,
  current: () => true,
  submission: new ProviderSubmission(),
});
const a = {
  'api-key': 'fixture-a',
  'base-url': 'https://example.invalid',
  priority: 3,
  'future-option': { version: 1 },
};
const b = { 'api-key': 'fixture-b', 'base-url': 'https://example.invalid', priority: 1 };
const list = [a, b];
const config = () => normalizeConfigResponse({ 'codex-api-key': list });

beforeEach(() => {
  useConfigStore.setState({ config: config(), loading: false, cache: new Map() });
  vi.spyOn(apiClient, 'putAtConnection').mockResolvedValue({});
  vi.spyOn(apiClient, 'requestRawAtConnection').mockRejectedValue(new Error('unexpected read'));
});

test('a whole-list edit joins the latest sibling data and guards exactly the version it read', async () => {
  const second = { ...b, priority: 4, 'future-sibling': { metadata: false } };
  const original = config().codexApiKeys![0];
  const response = providerResponse({ 'codex-api-key': [a, second] }, { etag: '"preflight"' });
  vi.mocked(apiClient.requestRawAtConnection).mockResolvedValueOnce(response);
  const editor = request();
  await saveLegacyDraft(
    'codex',
    { original, list: config().codexApiKeys!, managed: false },
    0,
    { ...original, priority: 0 },
    editor
  );
  expect(apiClient.putAtConnection).toHaveBeenCalledWith(
    connection,
    '/codex-api-key',
    [{ ...a, priority: 0 }, second],
    { signal: editor.signal, headers: { 'If-Match': '"preflight"' } }
  );
  expect(a.priority).toBe(3);
  expect(useConfigStore.getState().config?.codexApiKeys?.[1].priority).toBe(4);
});

test('two tabs reading the same version cannot both replace it', async () => {
  let current = '"before"';
  const frames: unknown[] = [];
  vi.mocked(apiClient.requestRawAtConnection).mockImplementation(async () =>
    providerResponse(list, { etag: current })
  );
  vi.mocked(apiClient.putAtConnection).mockImplementation(async (_, __, body, options) => {
    if (options?.headers?.['If-Match'] !== current) throw { status: 412 };
    frames.push(body);
    current = '"after"';
    return {};
  });
  const rows = config().codexApiKeys!;
  const results = await Promise.allSettled(
    rows.map((row, i) =>
      saveLegacyDraft(
        'codex',
        { original: row, list: rows, managed: false },
        i,
        { ...row, priority: i + 8 },
        request()
      )
    )
  );
  expect(results.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((v) => v.status === 'rejected')).toMatchObject({ reason: { status: 412 } });
  expect(frames).toHaveLength(1);
  expect(apiClient.putAtConnection).toHaveBeenCalledTimes(2);
});

test('an older server without a list reader or version uses a fresh scoped config before a toggle', async () => {
  const rows = useConfigStore.getState().config!.codexApiKeys!;
  const editor = request();
  const change = prepareToggle('codex', rows, 0, false)!;
  const latest = { ...b, priority: 20 };
  vi.mocked(apiClient.requestRawAtConnection)
    .mockRejectedValueOnce({ status: 405 })
    .mockResolvedValueOnce(providerResponse({ 'codex-api-key': [a, latest] }));
  expect(await saveToggle(change, editor)).toBe('saved');
  expect(apiClient.requestRawAtConnection).toHaveBeenLastCalledWith(connection, {
    method: 'GET',
    url: '/config',
    signal: editor.signal,
  });
  expect(apiClient.putAtConnection).toHaveBeenCalledWith(
    connection,
    '/codex-api-key',
    [{ ...a, 'excluded-models': ['*'] }, latest],
    { signal: editor.signal }
  );
});

test.each([
  ['changed target', [{ ...a, priority: 99 }, b], {}],
  ['missing list', { error: 'not a collection' }, {}],
  ['invalid member', [a, {}], {}],
  ['managed sibling', [a, { ...b, 'credential-id': 'test', revision: 'r' }], {}],
  ['weak tag', list, { etag: 'W/"tag"' }],
  ['tag list', list, { etag: '"a", "b"' }],
] as const)('refuses an unsafe legacy preflight: %s', async (_, data, headers) => {
  vi.mocked(apiClient.requestRawAtConnection).mockResolvedValueOnce(
    providerResponse(data, headers)
  );
  const rows = config().codexApiKeys!;
  await expect(
    saveLegacyDraft(
      'codex',
      { original: rows[0], list: rows, managed: false },
      0,
      { ...rows[0], priority: 5 },
      request()
    )
  ).rejects.toMatchObject({ status: 412 });
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
});

test('a snapshot cannot authorize another server or section and cancellation blocks writes', async () => {
  vi.mocked(apiClient.requestRawAtConnection).mockResolvedValueOnce(
    providerResponse(list, { etag: '"a"' })
  );
  const { write } = await legacyWrite('codex', 0, config().codexApiKeys![0], request());
  expect(() => providerWriteOptions(write, '/xai-api-key')).toThrow();
  expect(() =>
    providerWriteOptions({ ...write, connection: { ...connection } }, '/codex-api-key')
  ).toThrow();
  const editor = request();
  const abort = new AbortController();
  vi.mocked(apiClient.requestRawAtConnection).mockImplementationOnce(async () => {
    abort.abort();
    return providerResponse(list);
  });
  await expect(
    readProviderSnapshot(sources.codex, { ...editor, signal: abort.signal })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
});

test('reordering and clearing sent values is distinct from omitting unedited options', () => {
  const first = { credentialId: 'a', apiKey: 'a', weight: 4, proxyUrl: 'http://example.invalid' };
  const second = { credentialId: 'b', apiKey: 'b' };
  const parent = {
    name: 'sample',
    baseUrl: 'https://example.invalid',
    apiKeyEntries: [first, second],
  };
  const patch = openAIChanges(
    parent,
    { ...parent, apiKeyEntries: [second, { ...first, weight: undefined, proxyUrl: undefined }] },
    false,
    false,
    true
  );
  expect(patch.values['api-key-entries']).toEqual([
    { 'credential-id': 'b', 'api-key': 'b' },
    { 'credential-id': 'a', 'api-key': 'a', weight: null, 'proxy-url': '' },
  ]);
});

test('an explicit empty legacy collection can receive its first key without treating a missing list as empty', async () => {
  vi.mocked(apiClient.requestRawAtConnection).mockResolvedValueOnce(
    providerResponse({ 'codex-api-key': null })
  );
  const draft = request();
  await saveLegacyDraft(
    'codex',
    { managed: false, list: [] },
    null,
    { apiKey: 'fixture', baseUrl: 'https://example.invalid' },
    draft
  );
  expect(apiClient.putAtConnection).toHaveBeenCalledWith(
    connection,
    '/codex-api-key',
    [expect.objectContaining({ 'api-key': 'fixture', 'base-url': 'https://example.invalid' })],
    { signal: draft.signal }
  );
});
test('editing a legacy camel-case key cannot send the old value alongside the new key', async () => {
  const row: ProviderKeyConfig = {
    apiKey: 'old',
    baseUrl: 'https://example.invalid',
    proxyUrl: 'http://example.invalid',
  };
  vi.mocked(apiClient.requestRawAtConnection).mockResolvedValueOnce(providerResponse([row]));
  await saveLegacyDraft(
    'codex',
    { original: row, list: [row], managed: false },
    0,
    { ...row, apiKey: 'new', proxyUrl: undefined },
    request()
  );
  expect(vi.mocked(apiClient.putAtConnection).mock.calls[0][2]).toEqual([
    { 'api-key': 'new', baseUrl: row.baseUrl },
  ]);
});
