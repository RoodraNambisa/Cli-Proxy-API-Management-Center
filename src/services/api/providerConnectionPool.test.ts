import { beforeEach, describe, expect, it, vi } from 'vitest';
import { providersApi } from './providers';
import { normalizeConfigResponse } from './transformers';

const transport = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
}));

vi.mock('./client', () => ({
  apiClient: {
    ...transport,
    captureConnection: () => ({}),
    getAtConnection: (_connection: unknown, ...args: unknown[]) => transport.get(...args),
    putAtConnection: (_connection: unknown, ...args: unknown[]) => transport.put(...args),
    patchAtConnection: (_connection: unknown, ...args: unknown[]) => transport.patch(...args),
  },
}));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));

const customPool = {
  enabled: false,
  'max-idle-conns-per-host': 0,
  'idle-conn-timeout': '0s',
  'future-option': { mode: 'adaptive', limits: [0, false, null] },
};
const parentPool = { enabled: true, 'max-idle-conns-per-host': 8, 'idle-conn-timeout': '30s' };
const channel = {
  name: 'channel',
  'base-url': 'https://example.invalid',
  'credential-id': 'parent',
  revision: 'rev-1',
  'connection-pool': parentPool,
  'api-key-entries': [
    {
      'api-key': 'fixture-a',
      'credential-id': 'child-a',
      'connection-pool': customPool,
      priority: 0,
      models: [{ name: 'upstream', alias: 'public' }],
      'service-tier-policy': 'force-standard',
      'service-tier-models': { upstream: 'allow-client' },
    },
    { 'api-key': 'fixture-b', 'credential-id': 'child-b' },
  ],
};

describe('provider connection pool round trips', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['gemini-api-key', 'geminiApiKeys', providersApi.getGeminiKeys, providersApi.saveGeminiKeys],
    [
      'interactions-api-key',
      'interactionsApiKeys',
      providersApi.getInteractionsKeys,
      providersApi.saveInteractionsKeys,
    ],
    ['codex-api-key', 'codexApiKeys', providersApi.getCodexConfigs, providersApi.saveCodexConfigs],
    ['xai-api-key', 'xaiApiKeys', providersApi.getXaiConfigs, providersApi.saveXaiConfigs],
    [
      'claude-api-key',
      'claudeApiKeys',
      providersApi.getClaudeConfigs,
      providersApi.saveClaudeConfigs,
    ],
    [
      'vertex-api-key',
      'vertexApiKeys',
      providersApi.getVertexConfigs,
      providersApi.saveVertexConfigs,
    ],
  ] as const)('keeps each pool when toggling a %s list', async (key, field, load, save) => {
    const raw = {
      [key]: [
        {
          'api-key': 'fixture-a',
          'credential-id': 'a',
          disabled: true,
          'excluded-models': ['*'],
          'connection-pool': customPool,
        },
        { 'api-key': 'fixture-b', 'connection-pool': parentPool },
        { 'api-key': 'fixture-c' },
      ],
    };
    transport.get.mockResolvedValueOnce(structuredClone(raw));
    const rows = await load();
    expect(normalizeConfigResponse(raw)[field]).toEqual(rows);
    await save(
      rows.map((row, index) =>
        index === 0 ? { ...row, disabled: false, excludedModels: [] } : row
      )
    );

    const [path, body] = transport.put.mock.calls[0];
    expect(path).toBe('/' + key);
    const saved = JSON.parse(JSON.stringify(body));
    expect(saved[0]).toMatchObject({ 'credential-id': 'a', disabled: false });
    expect(saved[0]['connection-pool']).toStrictEqual(customPool);
    expect(saved[1]['connection-pool']).toStrictEqual(parentPool);
    expect(saved[2]).not.toHaveProperty('connection-pool');
  });

  it.each([
    ['managed', 'rev-1', '/provider-credentials/parent'],
    ['legacy', undefined, '/openai-compatibility'],
  ] as const)(
    'keeps independent child settings on a %s parent tier patch',
    async (_, revision, endpoint) => {
      const source = { ...structuredClone(channel), revision };
      transport.get.mockResolvedValueOnce({ 'openai-compatibility': [source] });
      const [parent] = await providersApi.getOpenAIProviders();
      expect(parent.management?.['connection-pool']).toStrictEqual(parentPool);
      expect(parent.apiKeyEntries[0].management?.['connection-pool']).toStrictEqual(customPool);
      await providersApi.updateOpenAIProvider(0, {
        ...parent,
        serviceTiers: { 'service-tier-policy': 'force-fast' },
      });

      const [path, body] = transport.patch.mock.calls[0];
      expect(path).toBe(endpoint);
      expect(body).toMatchObject(revision ? { revision } : { index: 0 });
      const patch = JSON.parse(JSON.stringify(revision ? body.values : body.value));
      expect(patch['service-tier-policy']).toBe('force-fast');
      // PATCH leaves omitted fields untouched but replaces the entire child list if supplied.
      const saved = { ...channel, ...patch };
      expect(saved['connection-pool']).toStrictEqual(parentPool);
      expect(saved['api-key-entries']).toMatchObject(channel['api-key-entries']);
      expect(saved['api-key-entries'][1]).not.toHaveProperty('connection-pool');
    }
  );

  it('preserves empty, null and absent overrides on a full channel write', async () => {
    const raw = {
      ...channel,
      'api-key-entries': [
        ...channel['api-key-entries'],
        { 'api-key': 'fixture-c', 'connection-pool': {} },
        { 'api-key': 'fixture-d', 'connection-pool': null },
      ],
    };
    const [parent] = normalizeConfigResponse({
      'openai-compatibility': [structuredClone(raw)],
    }).openaiCompatibility!;
    await providersApi.saveOpenAIProviders([{ ...parent, disabled: true }]);
    const [saved] = JSON.parse(JSON.stringify(transport.put.mock.calls[0][1]));
    expect(saved.disabled).toBe(true);
    expect(saved['connection-pool']).toStrictEqual(parentPool);
    expect(
      saved['api-key-entries'].map((entry: Record<string, unknown>) => entry['connection-pool'])
    ).toStrictEqual([customPool, undefined, {}, null]);
  });
});
