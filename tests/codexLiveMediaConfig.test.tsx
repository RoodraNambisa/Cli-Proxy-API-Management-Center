import { act, renderHook } from '@testing-library/react';
import { parse } from 'yaml';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { useConfigStore } from '@/stores/useConfigStore';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { normalizeConfigResponse } from '@/services/api/transformers';
import { DEFAULT_CODEX_LIVE_MEDIA } from '@/types/codexLiveMedia';
import { codexLiveMediaErrors, readCodexLiveMediaYaml, validCodexMediaICEURL } from '@/utils/codexLiveMedia';
import { CONFIG_PAGE_DEFINITIONS, configPageHasDirtyFields } from '@/components/config/configCatalog';

describe('Codex Live media configuration data', () => {
  test('defaults off and keeps old YAML untouched when unrelated fields change', () => {
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml('{}\n'));
    expect(result.current.visualValues.codexLiveMediaRelay).toEqual(DEFAULT_CODEX_LIVE_MEDIA);
    act(() => result.current.setVisualValues({ debug: true }));
    expect(parse(result.current.applyVisualChangesToYaml('{}\n')).codex?.['live-media-relay']).toBeUndefined();
    act(() => result.current.setVisualValues({ codexLiveMediaRelay: { ...DEFAULT_CODEX_LIVE_MEDIA, enabled: true } }));
    expect(result.current.visualDirtyFields).toContain('codexLiveMediaRelay');
    expect(configPageHasDirtyFields(CONFIG_PAGE_DEFINITIONS.find((page) => page.id === 'provider-codex')!, result.current.visualDirtyFields)).toBe(true);
    const saved = result.current.applyVisualChangesToYaml('{}\n');
    expect(parse(saved).codex['live-media-relay'].enabled).toBe(true);
    act(() => result.current.loadVisualValuesFromYaml(saved));
    expect(result.current.visualDirty).toBe(false);
    expect(result.current.visualValues.codexLiveMediaRelay.enabled).toBe(true);
  });

  test.each(['merge', 'alias', 'root'])('preserves secrets, aliases, unknown integers and ICE row identity: %s', (shape) => {
    const media = '{enabled: true, max-sessions: 32, future: 9007199254740993123, ice-servers: [{urls: ["turn:fixture.invalid"], username: " user ", credential: " secret ", row-future: retained}, {urls: ["stun:other.invalid"], row-future: second}]}';
    let original = `defaults: &media ${media}\ncodex: {live-media-relay: {<<: *media}}\n`;
    if (shape === 'alias') original = `defaults: &media ${media}\ncodex: {live-media-relay: *media}\n`;
    if (shape === 'root') original = `defaults: &root {codex: {live-media-relay: ${media}}}\n<<: *root\n`;
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(original));
    expect(result.current.visualParseError).toBeNull();
    const current = result.current.visualValues.codexLiveMediaRelay;
    expect(current.iceServers[0].credential).toBe(' secret ');
    const next = { ...current, enabled: false, maxSessions: '0', iceServers: [current.iceServers[1], current.iceServers[0]] };
    act(() => result.current.setVisualValues({ codexLiveMediaRelay: next }));
    const saved = result.current.applyVisualChangesToYaml(original);
    const object = parse(saved, { intAsBigInt: true, merge: true });
    const relay = object.codex['live-media-relay'];
    expect(relay).toMatchObject({ enabled: false, 'max-sessions': 0n, future: 9007199254740993123n });
    expect(relay['ice-servers'][0]['row-future']).toBe('second');
    expect(relay['ice-servers'][1]).toMatchObject({ username: ' user ', credential: ' secret ', 'row-future': 'retained' });
    expect(shape === 'root' ? object.defaults.codex['live-media-relay'].enabled : object.defaults.enabled).toBe(true);
    act(() => result.current.loadVisualValuesFromYaml(saved));
    expect(result.current.visualValues.codexLiveMediaRelay.iceServers[1].credential).toBe(' secret ');
    expect(result.current.visualDirty).toBe(false);
    act(() => result.current.setVisualValues({ codexLiveMediaRelay: { ...result.current.visualValues.codexLiveMediaRelay, iceServers: [] } }));
    const removed = parse(result.current.applyVisualChangesToYaml(saved));
    expect(removed.codex['live-media-relay']['ice-servers']).toEqual([]);
  });

  test('normalizes canonical and camel case API fields without requiring hidden secrets', () => {
    const config = normalizeConfigResponse({ codex: { 'live-media-relay': { enabled: false, maxSessions: 4, udpPortMin: 50000, udpPortMax: 50007, iceServers: [{ urls: ['turn:fixture.invalid'] }] } } });
    expect(config.codex?.liveMediaRelay).toMatchObject({ enabled: false, maxSessions: 4, udpPortMax: 50007 });
    expect(normalizeConfigResponse({ codex: { 'live-media-relay': null, liveMediaRelay: { enabled: true } } }).codex?.liveMediaRelay?.enabled).toBe(false);
    expect(readCodexLiveMediaYaml('codex: {liveMediaRelay: {enabled: true, maxSessions: 4}}\n').maxSessions).toBe('4');
    expect(() => normalizeConfigResponse({ codex: { 'live-media-relay': { 'max-sessions': '4' } } })).toThrow('max-sessions');
    expect(() => normalizeConfigResponse({ codex: { 'live-media-relay': { enabled: 'false' } } })).toThrow('enabled');
  });

  test.each(['enabled: "false"', 'enabled: yes', 'max-sessions: 1.0', 'max-sessions: 2147483648', 'max-sessions: 9007199254740993123', 'max-sessions: "32"', 'udp-port-max: 65536', 'public-ip: 32', 'ice-servers: [{urls: [42]}]', 'ice-servers: [{urls: ["stun:fixture.invalid"], credential: false}]'])(
    'rejects invalid YAML before coercion: %s', (field) => {
      const { result } = renderHook(() => useVisualConfig());
      act(() => result.current.loadVisualValuesFromYaml(`codex: {live-media-relay: {${field}}}\n`));
      expect(result.current.visualParseError).toContain('codex.live-media-relay');
    }
  );

  test('validates all edited values and preserves dirty state when serialization fails', () => {
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml('{}\n'));
    const invalid = { ...DEFAULT_CODEX_LIVE_MEDIA, maxSessions: '2147483648', udpPortMin: '1', udpPortMax: '2', publicIp: 'wrong', iceServers: [{ id: 'new', urls: 'turn:fixture.invalid', username: '', credential: '' }] };
    act(() => result.current.setVisualValues({ codexLiveMediaRelay: invalid }));
    expect(result.current.visualValidationErrors['codexLiveMediaRelay.maxSessions']).toBe('codex_media_capacity');
    expect(Object.keys(codexLiveMediaErrors(invalid))).toHaveLength(5);
    expect(result.current.applyVisualChangesToYaml('{}\n')).toBe('{}\n');
    expect(() => result.current.applyVisualChangesToYaml('{}\n', { strict: true })).toThrow(/live-media/);
    expect(result.current.visualDirty).toBe(true);
    expect(codexLiveMediaErrors({ ...DEFAULT_CODEX_LIVE_MEDIA, udpPortMin: '50000', udpPortMax: '50063' })).toEqual({});
  });

  test('checks STUN/TURN syntax without making network requests', () => {
    for (const url of ['stun:fixture.invalid', 'stuns:fixture.invalid:5349', 'stun:[2001:db8::1]', 'turn:fixture.invalid?transport=tcp']) expect(validCodexMediaICEURL(url)).toBe(true);
    for (const url of ['https://fixture.invalid', 'stun:', 'stun://fixture.invalid', 'stun:fixture.invalid:0', 'stun:fixture.invalid:65536', 'stun:fixture.invalid?transport=tcp', 'turn:fixture.invalid?transport=quic', 'turn:fixture.invalid?transport=tcp&transport=udp', 'stun:fixture.invalid#secret', 'stun:user@fixture.invalid']) expect(validCodexMediaICEURL(url)).toBe(false);
  });
});

describe('Multimedia switches and shared WebRTC relay', () => {
  const previous = useConfigStore.getState().config;
  beforeEach(() => {
    useConfigStore.setState({ config: { raw: { 'media-settings-supported': true } } });
  });
  afterEach(() => {
    useConfigStore.setState({ config: previous });
  });

  test.each([false, true])(
    'preserves the legacy relay setting through mode changes (%s)',
    (enabled) => {
      const supported = { 'media-settings-supported': true, 'webrtc-modes-supported': true };
      useConfigStore.setState({ config: { raw: supported } });
      const source = `relay: &base {enabled: ${enabled}, future: 'kept', max-sessions: 4}
codex:
  live-media-relay: *base
other: *base
`;
      const { result } = renderHook(() => useVisualConfig());
      act(() => result.current.loadVisualValuesFromYaml(source));
      const baseline = result.current.visualValues.codexLiveMediaRelay;
      const setMode = (mode: 'direct' | 'auto' | 'relay') =>
        act(() => result.current.setVisualValues({ codexLiveMediaRelay: { ...baseline, mode } }));
      setMode('auto');
      expect(result.current.visualDirty).toBe(true);
      const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
      const parsed = parse(saved, { merge: true });
      expect(parsed.codex['live-media-relay']).toMatchObject({ mode: 'auto', future: 'kept' });
      expect(parsed.other).toEqual(parsed.relay);
      expect(parsed.relay.mode).toBeUndefined();
      setMode(enabled ? 'relay' : 'direct');
      expect(result.current.visualDirty).toBe(false);
      setMode('auto');
      act(() => useConfigStore.setState({ config: { raw: { 'media-settings-supported': true } } }));
      expect(result.current.visualDirty).toBe(false);
      act(() => useConfigStore.setState({ config: { raw: supported } }));
      expect(result.current.visualDirty).toBe(true);
      act(() => result.current.loadVisualValuesFromYaml(saved));
      expect(result.current.visualDirty).toBe(false);
      expect(result.current.visualValues.codexLiveMediaRelay.mode).toBe('auto');
      setMode('direct');
      expect(readCodexLiveMediaYaml(result.current.applyVisualChangesToYaml(saved)).mode).toBe(
        'direct'
      );
    }
  );

  test('validates relay mode on the JSON and YAML paths', () => {
    expect(
      normalizeConfigResponse({ codex: { 'live-media-relay': { mode: 'relay', enabled: false } } })
        .codex?.liveMediaRelay?.mode
    ).toBe('relay');
    for (const mode of ['other', false, 1]) {
      expect(() => normalizeConfigResponse({ codex: { 'live-media-relay': { mode } } })).toThrow(
        'mode'
      );
      expect(() => readCodexLiveMediaYaml(`codex: {live-media-relay: {mode: ${mode}}}`)).toThrow(
        'mode'
      );
    }
  });

  test('reads new media options only under server YAML keys while retaining JSON aliases', () => {
    const source =
      'multimedia: {codexVideo: true, liveSessions: true}\n' +
      'codex: {live-media-relay: {maxVideoKbps: 8000}}\n';
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(source));
    expect(result.current.visualParseError).toBeNull();
    expect(result.current.visualValues).toMatchObject({
      multimediaCodexVideo: false,
      multimediaLiveSessions: false,
      codexLiveMediaRelay: { maxVideoKbps: '0' },
    });
    const config = normalizeConfigResponse(parse(source));
    expect(config.multimedia).toEqual({ codexVideo: true, liveSessions: true });
    expect(config.codex?.liveMediaRelay?.maxVideoKbps).toBe(8000);
    act(() => result.current.setVisualValues({ multimediaCodexVideo: true }));
    const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
    expect(parse(saved).multimedia).toEqual({ 'codex-video': true, liveSessions: true });
  });

  test('writes the edited decimal bitrate when it matches the digits of an octal scalar', () => {
    const source = 'codex:\n  live-media-relay:\n    max-video-kbps: 0100 # keep\n';
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(source));
    const relay = result.current.visualValues.codexLiveMediaRelay;
    expect(relay.maxVideoKbps).toBe('64');
    act(() =>
      result.current.setVisualValues({ codexLiveMediaRelay: { ...relay, maxVideoKbps: '100' } })
    );
    const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
    expect(saved).toBe(source.replace('0100', '100'));
    expect(readCodexLiveMediaYaml(saved).maxVideoKbps).toBe('100');
  });

  test('edits aliased media keys at each level without duplicates or changes to other consumers', () => {
    const source = [
      'mediaKey: &m multimedia',
      'videoKey: &v codex-video',
      'liveKey: &l live-sessions',
      'providerKey: &c codex',
      'relayKey: &r live-media-relay',
      'rateKey: &b max-video-kbps',
      '*m :',
      '  *v : true',
      '  *l : false',
      '*c :',
      '  *r :',
      '    *b : 8000',
      'copy: [*m, *v, *l, *c, *r, *b]',
      '',
    ].join('\n');
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(source));
    expect(result.current.visualValues.multimediaCodexVideo).toBe(true);
    const relay = result.current.visualValues.codexLiveMediaRelay;
    expect(relay.maxVideoKbps).toBe('8000');
    expect(readCodexLiveMediaYaml(source).maxVideoKbps).toBe('8000');
    act(() =>
      result.current.setVisualValues({
        multimediaCodexVideo: false,
        multimediaLiveSessions: true,
        codexLiveMediaRelay: { ...relay, maxVideoKbps: '1000' },
      })
    );
    const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
    act(() => result.current.loadVisualValuesFromYaml(saved));
    expect(result.current.visualParseError).toBeNull();
    expect(result.current.visualValues).toMatchObject({
      multimediaCodexVideo: false,
      multimediaLiveSessions: true,
      codexLiveMediaRelay: { maxVideoKbps: '1000' },
    });
    expect(parse(saved).copy).toEqual(parse(source).copy);
  });

  test('independent switches only write changed keys and revert to an untouched document', () => {
    const source = '# preserve\ncodex: {live-enabled: true}\n';
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(source));
    expect(result.current.visualValues).toMatchObject({
      multimediaCodexVideo: false,
      multimediaLiveSessions: false,
      codexLiveEnabled: true,
      codexLiveMediaRelay: { maxVideoKbps: '0' },
    });
    act(() => result.current.setVisualValues({ multimediaLiveSessions: true }));
    expect(parse(result.current.applyVisualChangesToYaml(source))).toEqual({
      codex: { 'live-enabled': true },
      multimedia: { 'live-sessions': true },
    });
    act(() => result.current.setVisualValues({ multimediaCodexVideo: true, multimediaLiveSessions: false }));
    expect(result.current.visualDirtyFields).toEqual(['multimediaCodexVideo']);
    expect(parse(result.current.applyVisualChangesToYaml(source)).multimedia).toEqual({ 'codex-video': true });
    act(() => result.current.setVisualValues({ multimediaCodexVideo: false }));
    expect(result.current.visualDirty).toBe(false);
    expect(result.current.applyVisualChangesToYaml(source)).toBe(source);
  });

  test('retains inherited multimedia values, ICE settings and unknown keys on save and reload', () => {
    const source = `media: &media {codex-video: true, extra: 9007199254740993}
multimedia: *media
codex:
  live-media-relay:
    max-sessions: 8 # keep capacity
    ice-servers: [{urls: ["stun:fixture.invalid"]}] # keep ICE
`;
    const { result } = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(source));
    expect(result.current.visualValues.multimediaCodexVideo).toBe(true);
    act(() => result.current.setVisualValues({
      multimediaCodexVideo: false,
      multimediaLiveSessions: true,
      codexLiveMediaRelay: { ...result.current.visualValues.codexLiveMediaRelay, maxVideoKbps: '64' },
    }));
    const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
    expect(saved).toContain('# keep capacity');
    expect(saved).toContain('# keep ICE');
    expect(parse(saved, { intAsBigInt: true })).toEqual({
      media: { 'codex-video': true, extra: 9007199254740993n },
      multimedia: { 'codex-video': false, 'live-sessions': true, extra: 9007199254740993n },
      codex: { 'live-media-relay': {
        'max-sessions': 8n, 'max-video-kbps': 64n, 'ice-servers': [{ urls: ['stun:fixture.invalid'] }],
      } },
    });
    act(() => result.current.loadVisualValuesFromYaml(saved));
    expect(result.current.visualDirty).toBe(false);
    expect(result.current.visualValues).toMatchObject({
      multimediaCodexVideo: false, multimediaLiveSessions: true,
      codexLiveEnabled: false, codexLiveMediaRelay: { maxVideoKbps: '64' },
    });
  });

  test('compares effective bitrate when reverting and when editing other relay fields', () => {
    const { result } = renderHook(() => useVisualConfig());
    const source = '{}\n';
    act(() => result.current.loadVisualValuesFromYaml(source));
    for (const rate of ['64', '100000', '0', '', '4000']) {
      const relay = { ...DEFAULT_CODEX_LIVE_MEDIA, maxVideoKbps: rate };
      act(() => result.current.setVisualValues({ codexLiveMediaRelay: relay }));
      expect(result.current.visualValidationErrors['codexLiveMediaRelay.maxVideoKbps']).toBeUndefined();
      expect(result.current.visualDirty).toBe(['64', '100000'].includes(rate));
    }
    act(() => result.current.setVisualValues({
      codexLiveMediaRelay: { ...result.current.visualValues.codexLiveMediaRelay, enabled: true },
    }));
    expect(parse(result.current.applyVisualChangesToYaml(source))).toEqual({
      codex: { 'live-media-relay': { enabled: true } },
    });
    const limited = 'codex: {live-media-relay: {max-video-kbps: 8000}}\n';
    act(() => result.current.loadVisualValuesFromYaml(limited));
    act(() => result.current.setVisualValues({ codexLiveMediaRelay: DEFAULT_CODEX_LIVE_MEDIA }));
    expect(parse(result.current.applyVisualChangesToYaml(limited)).codex['live-media-relay']).toEqual({
      'max-video-kbps': 0,
    });
  });

  test('rejects invalid scalar types and out-of-range rates before save', () => {
    const { result } = renderHook(() => useVisualConfig());
    for (const field of ['codex-video: "false"', 'live-sessions: 1']) {
      act(() => result.current.loadVisualValuesFromYaml(`multimedia: {${field}}\n`));
      expect(result.current.visualParseError).toContain('multimedia.');
    }
    for (const rate of ['-1', '1', '63', '100001', '64.0', '64.5', '1e3', '"64"']) {
      const source = `codex: {live-media-relay: {max-video-kbps: ${rate}}}\n`;
      expect(() => readCodexLiveMediaYaml(source)).toThrow('max-video-kbps');
      act(() => result.current.loadVisualValuesFromYaml('{}\n'));
      act(() => result.current.setVisualValues({
        codexLiveMediaRelay: { ...DEFAULT_CODEX_LIVE_MEDIA, maxVideoKbps: rate },
      }));
      expect(result.current.visualValidationErrors['codexLiveMediaRelay.maxVideoKbps']).toBe('codex_media_video_kbps');
      expect(() => result.current.applyVisualChangesToYaml('{}\n', { strict: true })).toThrow('live-media-relay');
    }
  });


  test.each([false, 'true', 1, undefined])(
    'protects hidden media edits on capability loss (%s)',
    (flag) => {
      const source = [
        'multimedia: { codex-video: true, live-sessions: true, other: keep }',
        'routing: { cooldown: { status-code: 503, retry: false } }',
        'codex:',
        '  live-media-relay:',
        '    max-video-kbps: 0100 # preserve the octal spelling',
        '    max-sessions: 32',
        '    ice-servers: [ { urls: [ "turn:fixture.invalid" ], username: user, credential: fixture } ]',
        '',
      ].join('\n');
      const { result } = renderHook(() => useVisualConfig());
      act(() => result.current.loadVisualValuesFromYaml(source));
      const originalRelay = result.current.visualValues.codexLiveMediaRelay;
      expect(originalRelay.maxVideoKbps).toBe('64');
      act(() =>
        result.current.setVisualValues({
          multimediaCodexVideo: false,
          multimediaLiveSessions: false,
          routingCooldownStatusCode: '399',
          codexLiveMediaRelay: { ...originalRelay, maxVideoKbps: '63' },
        })
      );
      expect(result.current.visualValidationErrors.routingCooldownStatusCode).toBeTruthy();
      expect(
        result.current.visualValidationErrors['codexLiveMediaRelay.maxVideoKbps']
      ).toBeTruthy();
      act(() => useConfigStore.setState({ config: { raw: { 'media-settings-supported': flag } } }));
      expect(result.current.visualDirtyFields).toEqual([]);
      expect(result.current.visualValidationErrors.routingCooldownStatusCode).toBeUndefined();
      expect(
        result.current.visualValidationErrors['codexLiveMediaRelay.maxVideoKbps']
      ).toBeUndefined();
      expect(result.current.applyVisualChangesToYaml(source, { strict: true })).toBe(source);
      act(() =>
        result.current.setVisualValues({
          codexLiveMediaRelay: { ...originalRelay, maxSessions: '16', maxVideoKbps: '8000' },
        })
      );
      expect(result.current.visualDirtyFields).toEqual(['codexLiveMediaRelay']);
      const next = result.current.applyVisualChangesToYaml(source, { strict: true });
      expect(next).toBe(source.replace('max-sessions: 32', 'max-sessions: 16'));
    }
  );

  test.each(['0100', '0o100', '6_4', '0x40'])(
    'reads YAML bitrate %s consistently through aliases and merges',
    (rate) => {
      const source =
        'rate: &r ' +
        rate +
        '\ndefaults: &media {max-video-kbps: *r}\n' +
        'codex: {live-media-relay: {<<: *media}}\n';
      expect(readCodexLiveMediaYaml(source).maxVideoKbps).toBe('64');
      const { result } = renderHook(() => useVisualConfig());
      act(() => result.current.loadVisualValuesFromYaml(source));
      expect(result.current.visualValues.codexLiveMediaRelay.maxVideoKbps).toBe('64');
      act(() =>
        result.current.setVisualValues({
          codexLiveMediaRelay: {
            ...result.current.visualValues.codexLiveMediaRelay,
            enabled: true,
          },
        })
      );
      const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
      expect(readCodexLiveMediaYaml(saved)).toMatchObject({ maxVideoKbps: '64', enabled: true });
    }
  );

  test('normalizes GET /config without treating values as permission to write', () => {
    const config = normalizeConfigResponse({
      'media-settings-supported': true,
      multimedia: { 'codex-video': false, codexVideo: true, 'live-sessions': true },
      codex: { 'live-media-relay': { 'max-video-kbps': 0, maxVideoKbps: 8888 } },
      routing: { cooldown: { 'status-code': 503 } },
    });
    expect(config.raw?.['media-settings-supported']).toBe(true);
    expect(config.multimedia).toEqual({ codexVideo: false, liveSessions: true });
    expect(config.codex?.liveMediaRelay?.maxVideoKbps).toBe(0);
    expect(config.routingCooldownStatusCode).toBe(503);
    expect(() => normalizeConfigResponse({ multimedia: { 'live-sessions': 'false' } })).toThrow(
      'live-sessions'
    );
    expect(
      normalizeConfigResponse({ routing: { cooldown: { 'status-code': 0 } } })
        .routingCooldownStatusCode
    ).toBe(0);
    expect(
      normalizeConfigResponse({ routing: { cooldown: { 'status-code': 429 } } })
        .routingCooldownStatusCode
    ).toBe(429);
    expect(() =>
      normalizeConfigResponse({ routing: { cooldown: { 'status-code': 399 } } })
    ).toThrow('routing.cooldown.status-code');
    expect(() =>
      normalizeConfigResponse({ codex: { 'live-media-relay': { 'max-video-kbps': 63 } } })
    ).toThrow('max-video-kbps');
  });
});

test.each([
  'relay: &relay {max-video-kbps: 0100, future: keep}\ncodex: {live-media-relay: *relay}\n',
  'base: &base {live-media-relay: {max-video-kbps: 0100, future: keep}}\ncodex: *base\n',
  'base: &base {live-media-relay: {max-video-kbps: 0100, future: keep}}\ncodex: {<<: *base}\n',
])('editing capacity on a legacy server preserves the inherited bitrate (%s)', (source) => {
  const { result } = renderHook(() => useVisualConfig());
  act(() => result.current.loadVisualValuesFromYaml(source));
  const relay = result.current.visualValues.codexLiveMediaRelay;
  expect(relay.maxVideoKbps).toBe('64');
  act(() =>
    result.current.setVisualValues({ codexLiveMediaRelay: { ...relay, maxSessions: '16' } })
  );
  const saved = result.current.applyVisualChangesToYaml(source, { strict: true });
  expect(readCodexLiveMediaYaml(saved)).toMatchObject({ maxVideoKbps: '64', maxSessions: '16' });
  expect(parse(saved, { merge: true }).codex['live-media-relay'].future).toBe('keep');
});

test('keeps unrelated project YAML, aliases and drafts across a capability downgrade', () => {
  const raw = {
    'media-settings-supported': true,
    'project-media-models': [{ id: 'gpt-transcribe', realtime: 'transcription', transcription: true }],
    multimedia: { 'realtime-client-secrets': false },
    'project-live-models': ['gpt-live-1.1'],
    'project-live-extensions': ['tools', 'storage', 'connections'],
  };
  const previous = useConfigStore.getState().config;
  const source = 'defaults: &m {audio: false}\nmultimedia:\n  <<: *m\n  live-sessions: true\n  future: keep # preserve\n  realtime: false # note\n';
  try {
    useConfigStore.setState({config: {raw}});
    const {result} = renderHook(() => useVisualConfig());
    act(() => result.current.loadVisualValuesFromYaml(source));
    act(() => result.current.setVisualValues({
      multimediaLiveTools:true, multimediaLiveStorage:true, multimediaLiveConnections:true,
      multimediaRealtime:true, multimediaRealtimeClientSecrets:true, multimediaAudio:true,
    }));
    const save = () => result.current.applyVisualChangesToYaml(source, {strict:true});
    const yaml = save();
    expect(yaml).toContain('# note');
    expect(yaml).toContain('future: keep # preserve');
    expect(parse(yaml,{merge:true})).toMatchObject({
      defaults:{audio:false},
      multimedia:{ 'live-tools':true,'live-storage':true,'live-connections':true,
       realtime:true,'realtime-client-secrets':true,audio:true,'live-sessions':true },
    });
    act(() => useConfigStore.setState({config:{ raw:{'media-settings-supported':true}}}));
    expect(save()).toBe(source);
    act(() => useConfigStore.setState({config:{raw}}));
    expect(save()).toBe(yaml);
    expect(() => normalizeConfigResponse({multimedia:{'live-storage':'yes'}})).toThrow('live-storage');
  } finally {
    useConfigStore.setState({config:previous});
  }
});
