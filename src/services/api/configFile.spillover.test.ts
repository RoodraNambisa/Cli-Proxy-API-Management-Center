import { beforeEach, expect, it, vi } from 'vitest';
import { readVisualDocument } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  captureConnection: () => ({ apiBase: 'fixture', managementKey: 'fixture', timeout: 1000 }),
}));
vi.mock('./client', () => ({
  apiClient: {
    ...mocks,
    getAtConnection: (_: unknown, path: string) => mocks.get(path),
    putAtConnection: (_: unknown, path: string, data: unknown) => mocks.put(path, data),
  },
}));
vi.mock('./routingCredentials', () => ({ requireRoutingCredentialSupport: vi.fn() }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));
import { configFileApi } from './configFile';
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({});
});
it('requires an explicit WebRTC mode capability only for mode edits', async () => {
  const source = 'base: &base {mode: auto}\ncodex: {live-media-relay: {<<: *base}}\n';
  mocks.get.mockResolvedValue({ 'media-settings-supported': true });
  await expect(configFileApi.saveConfigYaml(source)).rejects.toThrow('codex_live.upgrade');
  await expect(configFileApi.saveConfigYaml('{}', { previousContent: source })).rejects.toThrow(
    'codex_live.upgrade'
  );
  await expect(configFileApi.saveConfigYaml(source.replace('auto', 'invalid'))).rejects.toThrow(
    'mode'
  );
  expect(mocks.put).not.toHaveBeenCalled();
  await configFileApi.saveConfigYaml(source + 'debug: true\n', { previousContent: source });
  mocks.get.mockResolvedValue({ 'webrtc-modes-supported': true });
  await configFileApi.saveConfigYaml(source);
  expect(mocks.put).toHaveBeenCalledTimes(2);
});

it('requires support for explicit global or priority spillover values', async () => {
  for (const yaml of [
    'routing:\n  session-affinity-capacity-spillover: true\n',
    'routing:\n  priority-overrides:\n    - priority: 5\n      session-affinity-capacity-spillover: false\n',
  ]) {
    await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow();
    expect(mocks.put).not.toHaveBeenCalled();
  }
});
it('saves exact YAML on a supporting backend and keeps legacy configurations compatible', async () => {
  mocks.get.mockResolvedValue({ 'session-affinity-capacity-spillover-supported': true });
  const yaml = 'routing:\n  session-affinity-capacity-spillover: false # explicit\n';
  await configFileApi.saveConfigYaml(yaml);
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', yaml);
  vi.clearAllMocks();
  await configFileApi.saveConfigYaml('routing: {strategy: fill-first}\n');
  expect(mocks.get).not.toHaveBeenCalled();
});
it('checks both routing policy capabilities before saving explicit defaults', async () => {
  const yaml = 'routing: {session-affinity-rebind-on: any}\nmodel-level-cooling: {codex: false}\nsave-cooldown-status: false\n';
  for (const capability of ['session-affinity-rebind-supported', 'cooldown-policy-supported']) {
    mocks.get.mockResolvedValue({ [capability]: true });
    await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow();
    expect(mocks.put).not.toHaveBeenCalled();
  }
  mocks.get.mockResolvedValue({ 'session-affinity-rebind-supported': true, 'cooldown-policy-supported': true });
  await configFileApi.saveConfigYaml(yaml);
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml',yaml);
});

it('checks changed media and client cooldown settings against the read-only capability', async () => {
  for (const yaml of [
    'multimedia: {codex-video: true}\n',
    'media: &m {live-sessions: false}\nmultimedia: {<<: *m}\n',
    'codex: {live-media-relay: {max-video-kbps: 0}}\n',
    'routing: {cooldown: {status-code: 503}}\n',
  ]) {
    await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow('codex_live.upgrade');
    expect(mocks.get).toHaveBeenCalledWith('/config');
    expect(mocks.put).not.toHaveBeenCalled();
  }
  mocks.get.mockResolvedValue({ 'media-settings-supported': true });
  const source = 'multimedia: {live-sessions: true}\nrouting: {cooldown: {status-code: 599}}\n';
  await configFileApi.saveConfigYaml(source, { previousContent: '{}\n' });
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', source);
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({});
  const legacyEdit = source + 'codex: {live-enabled: true, live-media-relay: {enabled: true}}\n';
  await configFileApi.saveConfigYaml(legacyEdit, { previousContent: source });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', legacyEdit, expect.any(Object));
});

it('rejects invalid raw YAML media edits locally even if the numeric value looks unchanged', async () => {
  for (const [yaml, path] of [
    ['multimedia: {codex-video: "true"}', 'multimedia.codex-video'],
    ['multimedia: {live-sessions: 0}', 'multimedia.live-sessions'],
    ['codex: {live-media-relay: {max-video-kbps: 63}}', 'max-video-kbps'],
    ['routing: {cooldown: {status-code: 429.0}}', 'routing.cooldown.status-code'],
    ['routing: {cooldown: {status-code: 600}}', 'routing.cooldown.status-code'],
  ]) {
    await expect(
      configFileApi.saveConfigYaml(yaml, {
        previousContent: 'routing: {cooldown: {status-code: 429}}',
      })
    ).rejects.toThrow(path);
  }
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).not.toHaveBeenCalled();
});

it.each([
  'multimedia: {codex-video: true}',
  'multimedia: {live-sessions: false}',
  'codex: {live-media-relay: {max-video-kbps: 0}}',
  'routing: {cooldown: {status-code: 0}}',
  'routing: {cooldown: {status-code: 429}}',
  'defaults: &c {status-code: 503}\nrouting: {cooldown: {<<: *c}}',
])('requires support even when an edit removes a setting or its parent (%s)', async (setting) => {
  const next = 'port: 8317\n';
  const previousContent = next + setting + '\n';
  await expect(configFileApi.saveConfigYaml(next, { previousContent })).rejects.toThrow(
    'codex_live.upgrade'
  );
  expect(mocks.get).toHaveBeenCalledWith('/config');
  expect(mocks.put).not.toHaveBeenCalled();
  mocks.get.mockResolvedValue({ 'media-settings-supported': true });
  await configFileApi.saveConfigYaml(next, { previousContent });
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', next);
});

it('guards explicit overrides and preserves unrelated nested cooldown edits on older servers', async () => {
  const previousContent =
    'defaults: &c {status-code: 429}\nrouting: {cooldown: {<<: *c, future: 5}}\n';
  const same = previousContent.replace('future: 5', 'status-code: 429, future: 5');
  await expect(configFileApi.saveConfigYaml(same, { previousContent })).rejects.toThrow(
    'codex_live.upgrade'
  );
  await expect(
    configFileApi.saveConfigYaml(previousContent, { previousContent: same })
  ).rejects.toThrow('codex_live.upgrade');
  expect(mocks.put).not.toHaveBeenCalled();
  vi.clearAllMocks();
  const other = previousContent.replace('future: 5', 'future: 7');
  await configFileApi.saveConfigYaml(other, { previousContent });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', other, expect.anything());
});

it('checks raw status and bitrate integers against the same capability exactly once', async () => {
  mocks.get.mockResolvedValue({ 'media-settings-supported': true });
  for (const code of ['0', '429', '503', '5_01', '0765', 'null']) {
    vi.clearAllMocks();
    const next =
      'routing: {cooldown: {status-code: ' +
      code +
      ', future: keep}}\n' +
      'codex: {live-media-relay: {max-video-kbps: 0100}}\n';
    await configFileApi.saveConfigYaml(next, { previousContent: '{}\n' });
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('/config');
    expect(mocks.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', next);
  }
});

it.each([
  'routing: {cooldown: [503]}',
  'routing: {cooldown: {status-code: "429"}}',
  'base: &c {status-code: 399}\nrouting: {cooldown: *c}',
  'code: &s 0.0\nrouting: {cooldown: {status-code: *s}}',
  'routing: {cooldown: {status-code: 0600}}',
  'codex: {live-media-relay: {max-video-kbps: 077}}',
])('rejects a malformed manual edit before any request (%s)', async (next) => {
  await expect(configFileApi.saveConfigYaml(next)).rejects.toThrow();
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).not.toHaveBeenCalled();
});

it('cancels a cleared override during the capability check without issuing a PUT', async () => {
  const controller = new AbortController();
  mocks.get.mockImplementationOnce(async () => {
    controller.abort();
    return { 'media-settings-supported': true };
  });
  await expect(
    configFileApi.saveConfigYaml('port: 8317\n', {
      previousContent: 'port: 8317\nrouting: {cooldown: {status-code: 503}}\n',
      signal: controller.signal,
    })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(mocks.get).toHaveBeenCalledWith('/config');
  expect(mocks.put).not.toHaveBeenCalled();
});

it('does not block a legacy sibling edit when an aliased parent is detached', async () => {
  const base = 'relay: &r {max-video-kbps: 0100, max-sessions: 32}\n';
  const previousContent = base + 'codex: {live-media-relay: *r}\n';
  const next = base + 'codex: {live-media-relay: {max-video-kbps: 0100, max-sessions: 16}}\n';
  await configFileApi.saveConfigYaml(next, { previousContent });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', next, expect.anything());
});

it('keeps the bitrate inherited when detaching a merged relay on a legacy server', async () => {
  const previousContent =
    'defaults: &base {max-video-kbps: 0100, future: keep}\n' +
    'relay: &relay {<<: *base, max-sessions: 32}\n' +
    'codex: {live-media-relay: *relay}\n';
  const baseline = readVisualDocument(previousContent);
  const values = {
    ...baseline,
    codexLiveMediaRelay: { ...baseline.codexLiveMediaRelay, maxSessions: '16' },
  };
  const next = writeVisualDocument(
    previousContent,
    values,
    baseline,
    new Set(['codexLiveMediaRelay'])
  );
  expect(readVisualDocument(next).codexLiveMediaRelay).toMatchObject({
    maxVideoKbps: '64',
    maxSessions: '16',
  });
  const updated = readVisualDocument(next.replace('0100', '0200'));
  expect(updated.codexLiveMediaRelay.maxVideoKbps).toBe('128');
  await configFileApi.saveConfigYaml(next, { previousContent });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', next, expect.anything());
});

it('allows a legacy relay rename only with an unchanged inactive bitrate', async () => {
  const previousContent = 'codex: {liveMediaRelay: {maxVideoKbps: 8000, maxSessions: 32}}\n';
  const next = 'codex: {live-media-relay: {maxVideoKbps: 8000, max-sessions: 16}}\n';
  await configFileApi.saveConfigYaml(next, { previousContent });
  expect(mocks.get).not.toHaveBeenCalled();
  await expect(
    configFileApi.saveConfigYaml(next.replace('8000', '9000'), { previousContent })
  ).rejects.toThrow('codex.live-media-relay.max-video-kbps');
  expect(mocks.put).toHaveBeenCalledOnce();
});

it.each([
  ['multimedia: {codexVideo: true}', 'multimedia.codex-video'],
  ['multimedia: {liveSessions: true}', 'multimedia.live-sessions'],
  ['codex: {live-media-relay: {maxVideoKbps: 8000}}', 'codex.live-media-relay.max-video-kbps'],
  ['codex: {liveMediaRelay: {maxVideoKbps: 8000}}', 'codex.live-media-relay.max-video-kbps'],
  ['codex: {liveMediaRelay: {max-video-kbps: 8000}}', 'codex.live-media-relay.max-video-kbps'],
])('rejects edited JSON-only media keys but allows unrelated edits (%s)', async (yaml, path) => {
  await expect(configFileApi.saveConfigYaml(yaml, { previousContent: '{}' })).rejects.toThrow(path);
  expect(mocks.put).not.toHaveBeenCalled();
  const next = yaml + '\ndebug: true\n';
  await configFileApi.saveConfigYaml(next, { previousContent: yaml });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.put).toHaveBeenCalledWith('/config.yaml', next, expect.anything());
});

it('validates each project media feature against the same server before saving YAML', async () => {
  const yaml =
    'multimedia: {live-tools: true, audio: true, realtime: true, realtime-client-secrets: true}\n';
  const old = { 'media-settings-supported': true };
  const support = {
    ...old,
    'project-live-extensions': ['tools'],
    'project-live-models': ['gpt-live-1.2'],
    'project-media-models': [{ id: 'voice', realtime: 'transcription', transcription: true }],
  };
  for (const raw of [old, support]) {
    mocks.get.mockResolvedValue(raw);
    await expect(configFileApi.saveConfigYaml(yaml, { previousContent: '{}\n' })).rejects.toThrow(
      'codex_live.upgrade'
    );
    expect(mocks.put).not.toHaveBeenCalled();
  }
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({ ...support, multimedia: { 'realtime-client-secrets': false } });
  await configFileApi.saveConfigYaml(yaml, { previousContent: '{}\n' });
  expect(mocks.get).toHaveBeenCalledExactlyOnceWith('/config');
  expect(mocks.put).toHaveBeenCalledExactlyOnceWith('/config.yaml', yaml);
});
