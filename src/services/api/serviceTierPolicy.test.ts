import { describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'test', managementKey: 'test', timeout: 1000 }),
  patch: vi.fn(),
  getAtConnection: vi.fn(),
  putAtConnection: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: mocks }));
vi.mock('@/i18n', () => ({ default: { t: (k: string) => k } }));
import { providersApi } from './providers';
import { normalizeOpenAIProvider, normalizeProviderKeyConfig } from './transformers';
import { configFileApi } from './configFile';
describe('service tier management transport', () => {
  it('round trips multi-key scopes and clears channel defaults', async () => {
    const data = {
      name: 'test',
      'base-url': 'https://example.invalid',
      'service-tier-policy': 'force-fast',
      'api-key-entries': [
        { 'api-key': 'f1', 'service-tier-policy': 'force-standard' },
        { 'api-key': 'f2', 'service-tier-models': { m: 'allow-client' } },
      ],
    };
    const normalized = normalizeOpenAIProvider(data)!;
    expect(normalized.serviceTiers).toEqual({ 'service-tier-policy': 'force-fast' });
    await providersApi.updateOpenAIProvider(0, {
      ...normalized,
      serviceTiers: { 'service-tier-policy': null },
    });
    expect(mocks.patch).toHaveBeenCalledWith(
      '/openai-compatibility',
      expect.objectContaining({
        value: expect.objectContaining({
          'service-tier-policy': null,
          'api-key-entries': data['api-key-entries'].map((v) => expect.objectContaining(v)),
        }),
      })
    );
    const key = normalizeProviderKeyConfig({
      'api-key': 'f1',
      'base-url': 'https://example.invalid',
      'service-tier-models': { x: 'force-standard' },
    })!;
    await providersApi.updateCodexConfig(1, key);
    expect(mocks.patch).toHaveBeenCalledWith(
      '/codex-api-key',
      expect.objectContaining({
        value: expect.objectContaining({ 'service-tier-models': { x: 'force-standard' } }),
      })
    );
  });
  it('protects YAML for every scope on older servers', async () => {
    mocks.getAtConnection.mockResolvedValue({});
    for (const content of [
      'routing: {service-tier-policy: force-fast}',
      'routing: {priority-overrides: [{priority: 0, service-tier-policy: allow-client}]}',
      'codex-api-key: [{service-tier-models: {m: force-standard}}]',
      'openai-compatibility: [{api-key-entries: [{service-tier-policy: default-fast}]}]',
    ]) {
      await expect(configFileApi.saveConfigYaml(content)).rejects.toThrow('tier_policy.upgrade');
    }
    expect(mocks.putAtConnection).not.toHaveBeenCalled();
  });
});
