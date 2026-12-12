import { afterEach, describe, expect, it, vi } from 'vitest';
import { authFilesApi } from './authFiles';
import { apiClient } from './client';
import { normalizeConfigResponse } from './transformers';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OAuth model configuration envelopes', () => {
  const excluded = {
    ' Codex ': ['gpt-A', ' GPT-a ', 'gpt-B'],
    claude: 'one, two\nthree',
    gemini: [],
  };
  const expected = { codex: ['gpt-A', 'gpt-B'], claude: ['one', 'two', 'three'], gemini: [] };
  const aliases = { codex: [{ name: 'upstream', alias: 'local', fork: true }] };

  it.each([null, undefined, [], {}, false, ''])(
    'does not turn empty wrapper %j into a provider or use an unrelated sibling',
    async (value) => {
      const get = vi.spyOn(apiClient, 'get');
      for (const payload of [
        { 'oauth-excluded-models': value, items: excluded },
        { 'oauth-excluded-models': value },
        { oauthExcludedModels: value },
        { items: value, ...excluded },
        value,
      ]) {
        get.mockResolvedValueOnce(payload);
        expect(await authFilesApi.getOauthExcludedModels()).toEqual({});
        expect(
          normalizeConfigResponse({ 'oauth-excluded-models': payload }).oauthExcludedModels ?? {}
        ).toEqual({});
      }
      for (const payload of [
        { 'oauth-model-alias': value, items: aliases },
        { 'oauth-model-alias': value },
        { oauthModelAlias: value },
        { items: value, ...aliases },
        value,
      ]) {
        get.mockResolvedValueOnce(payload);
        expect(await authFilesApi.getOauthModelAlias()).toEqual({});
      }
    }
  );

  it('keeps absent config optional and gives the explicit canonical field precedence', () => {
    expect(normalizeConfigResponse({}).oauthExcludedModels).toBeUndefined();
    expect(
      normalizeConfigResponse({ 'oauth-excluded-models': null, oauthExcludedModels: excluded })
        .oauthExcludedModels
    ).toBeUndefined();
    expect(normalizeConfigResponse({ oauthExcludedModels: excluded }).oauthExcludedModels).toEqual(
      expected
    );
  });

  it('keeps real providers, empty provider lists and legacy map representations', async () => {
    const get = vi.spyOn(apiClient, 'get');
    for (const payload of [
      excluded,
      { items: excluded },
      { 'oauth-excluded-models': excluded },
      { oauthExcludedModels: excluded },
    ]) {
      get.mockResolvedValueOnce(payload);
      expect(await authFilesApi.getOauthExcludedModels()).toEqual(expected);
      expect(
        normalizeConfigResponse({ 'oauth-excluded-models': payload }).oauthExcludedModels
      ).toEqual(expected);
    }
    for (const payload of [
      aliases,
      { items: aliases },
      { 'oauth-model-alias': aliases },
      { oauthModelAlias: aliases },
    ]) {
      get.mockResolvedValueOnce(payload);
      expect(await authFilesApi.getOauthModelAlias()).toEqual(aliases);
    }
  });
});
