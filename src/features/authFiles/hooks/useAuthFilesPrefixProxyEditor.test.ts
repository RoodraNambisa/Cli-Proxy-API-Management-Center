import { describe, expect, it } from 'vitest';
import { buildAuthFileFieldsPatch } from './useAuthFilesPrefixProxyEditor';

it('removes legacy credential aliases without rewriting unrelated settings', () => {
  const base = { type: 'codex', extra: 'preserve' };
  const old = { ...base, 'model-aliases': [{ name: 'source', alias: 'public' }] };
  expect(buildAuthFileFieldsPatch(old, base, true, false)).toEqual({ model_aliases: [] });
  expect(buildAuthFileFieldsPatch(old, { ...old, note: 'new' }, true, false)).toEqual({ note: 'new' });
});

describe('Codex credential base URL edits', () => {
  it('patches and clears only the Codex URL, not Grok flags or tokens', () => {
    const before = { access_token: 'fixture', base_url: 'https://old.test/codex' };
    const next = { ...before, base_url: 'https://new.test/codex' };
    expect(buildAuthFileFieldsPatch(before, next, true, false)).toEqual({ base_url: next.base_url });
    expect(buildAuthFileFieldsPatch(next, { access_token: 'fixture' }, true, false)).toEqual({ base_url: '' });
    expect(buildAuthFileFieldsPatch({}, { base_url: next.base_url }, false, false)).toEqual({});
  });
});

describe('buildAuthFileFieldsPatch ChatGPT Web login settings', () => {
  it('preserves the API798 URL exactly when selecting API798', () => {
    const api798Url =
      'https://api798.com/get_code?email=person%40example.com&auth_code=opaque%252Bvalue';

    expect(
      buildAuthFileFieldsPatch(
        { login_method: 'auto' },
        { login_method: 'api798', api798_url: api798Url },
        false,
        true
      )
    ).toEqual({ login_method: 'api798', api798_url: api798Url });
  });

  it('sends an empty API798 URL to remove a previously saved value', () => {
    expect(
      buildAuthFileFieldsPatch(
        { login_method: 'api798', api798_url: 'https://api798.com/get_code?secret' },
        { login_method: 'auto' },
        false,
        true
      )
    ).toEqual({ login_method: 'auto', api798_url: '' });
  });

  it('does not expose ChatGPT Web fields on other providers', () => {
    expect(
      buildAuthFileFieldsPatch(
        {},
        { login_method: 'api798', api798_url: 'https://api798.com/get_code?secret' },
        false,
        false
      )
    ).toEqual({});
  });
});

describe('buildAuthFileFieldsPatch Codex fingerprint settings', () => {
  it('writes the selected mode for Codex auth files', () => {
    expect(buildAuthFileFieldsPatch({}, { codex_fingerprint_mode: 'full' }, true, false)).toEqual({
      codex_fingerprint_mode: 'full',
    });
  });

  it('does not expose the Codex-only field on other providers', () => {
    expect(
      buildAuthFileFieldsPatch({}, { codex_fingerprint_mode: 'session' }, false, false)
    ).toEqual({});
  });
});

it('protects the original cooldown setting on malformed text and respects explicit false', () => {
  const original = {disable_cooling:true};
  expect(buildAuthFileFieldsPatch(original,{disable_cooling:'tru',note:'ok'},true,false)).toEqual({note:'ok'});
  expect(buildAuthFileFieldsPatch(original,{disable_cooling:false},true,false)).toEqual({disable_cooling:false});
  expect(buildAuthFileFieldsPatch(original,{},true,false)).toEqual({disable_cooling:false});
});
