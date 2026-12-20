import { describe, expect, it } from 'vitest';
import { normalizeConfigResponse } from './transformers';

describe('config response compatibility', () => {
  it('distinguishes absent sections, empty lists and explicit resets without modifying raw', () => {
    expect(normalizeConfigResponse([])).toStrictEqual({ raw: {} });
    const raw = Object.freeze({
      'routing-strategy': 'random',
      'oauth-excluded-models': null,
      oauthExcludedModels: { ignored: ['model'] },
      'non-retryable-errors': [],
      routing: {
        'session-affinity-use-history': null,
        sessionAffinityUseHistory: false,
        'fill-first-range': 0,
        'per-auth-request-limit': '0',
        'priority-overrides': [
          { priority: 1.5 },
          {
            priority: '-2',
            'fill-first-range': null,
            fillFirstRange: 3,
            maxRetryCredentials: 0,
            perAuthRequestWindowMinutes: 0,
            'subscription-overrides': [
              { providers: [' '] },
              { credentials: [' sample '], 'per-auth-request-limit': null, perAuthRequestLimit: 5 },
              { planTypes: ['free'], perAuthRequestWindowMinutes: '7', perAuthRequestLimit: -1 },
            ],
          },
        ],
      },
    });
    const config = normalizeConfigResponse(raw);
    expect(config.raw).toBe(raw);
    expect(config).not.toHaveProperty('routingStrategy');
    expect(config).not.toHaveProperty('oauthExcludedModels');
    expect(config).not.toHaveProperty('routingFillFirstRange');
    expect(config.routingPerAuthRequestLimit).toBe(0);
    expect(config.routingSessionAffinityUseHistory).toBe(true);
    expect(config.nonRetryableErrors).toStrictEqual([]);
    expect(config.routingPriorityOverrides).toStrictEqual([
      {
        priority: -2,
        fillFirstRange: null,
        maxRetryCredentials: 0,
        subscriptionOverrides: [
          { credentials: ['sample'], planTypes: [], perAuthRequestLimit: null },
          { planTypes: ['free'], perAuthRequestWindowMinutes: 7 },
        ],
      },
    ]);
  });

  it('uses policy defaults only for supported fields and respects canonical overrides', () => {
    const legacy = {
      logsMaxTotalSizeMb: '9',
      requestLog: 'yes',
      usageStatisticsMemoryMaxDetails: 200,
    };
    const before = normalizeConfigResponse(legacy);
    expect(before).toMatchObject({ logsMaxTotalSizeMb: 9, requestLog: true });
    expect(before).not.toHaveProperty('usageStatisticsMemoryMaxDetails');
    const current = normalizeConfigResponse({
      ...legacy,
      'observability-defaults': { 'logs-max-total-size-mb': 77, 'request-log': true },
      'request-log': false,
      'usage-memory-retention-supported': true,
      'request-body-audit': { maxBodyBytes: '3.5', error: { statusCode: 600 } },
    });
    expect(current).toMatchObject({
      logsMaxTotalSizeMb: 77,
      requestLog: false,
      usageStatisticsMemoryMaxDetails: 200,
      requestBodyAudit: { maxBodyBytes: 3, rejectOversize: true, error: { statusCode: 400 } },
    });
  });

  it('preserves provider-specific alias handling and key entry metadata', () => {
    const entry = { apiKey: ' fixture ', models: [{ name: 'same', alias: 'same' }] };
    const config = normalizeConfigResponse({
      vertexApiKeys: [null, entry],
      claudeApiKeys: [entry],
      openAICompatibility: [
        {
          name: 'sample',
          baseUrl: 'https://example.invalid',
          'api-key-entries': [{ ...entry, priority: 0, 'connection-pool': { enabled: true } }],
        },
      ],
    });
    expect(config.vertexApiKeys?.[0].models).toStrictEqual([{ name: 'same', alias: 'same' }]);
    expect(config.claudeApiKeys?.[0].models).toStrictEqual([{ name: 'same' }]);
    expect(config.openaiCompatibility?.[0].apiKeyEntries[0]).toMatchObject({
      apiKey: 'fixture',
      management: { models: entry.models, priority: 0, 'connection-pool': { enabled: true } },
    });
    expect(entry.models[0].alias).toBe('same');
  });
});
