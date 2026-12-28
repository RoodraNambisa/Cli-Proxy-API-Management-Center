import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CONFIG_PAGE_DEFINITIONS } from '@/components/config/configCatalog';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import {
  settingsSearch,
  prioritySection,
  tierSection,
  type SettingsCapabilities,
} from '@/features/config/findSettings';
import { projectMediaSupport } from '@/domain/config/projectMedia';
import { readVisualDocument } from '@/features/config/document/read';
import { useConfigStore } from '@/stores/useConfigStore';
import cn from '@/i18n/locales/zh-CN.json';

const i18n = createInstance();
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: cn } } });
vi.mock('@/hooks/useTierSupport', () => ({ useTierSupport: () => true }));
vi.mock('@/features/traffic/useTraffic', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/traffic/useTraffic')>()),
  useAdmissionOptions: () => ({ admission: true }),
}));
const pages = CONFIG_PAGE_DEFINITIONS.map((p) => ({
  ...p,
  title: i18n.t(p.titleKey),
  description: i18n.t(p.descriptionKey),
}));
const caps = { tierSupported: true, admissionSupported: true } as SettingsCapabilities;
const values = readVisualDocument(`routing:
  service-tier-policy: allow-client
  priority-overrides:
    - priority: 5
      service-tier-policy: force-fast
      per-auth-concurrency: 8
    - priority: -5
      service-tier-policy: force-standard
    - priority: 0
      per-auth-request-limit: 40
`);
function find(query: string, options = caps, input = values) {
  return settingsSearch(query, pages, options, input, i18n.t.bind(i18n));
}
const path = 'routing.priority-overrides[].service-tier-policy';

test('ranks request tier and configured overrides ahead of other Fast matches', () => {
  expect(find('Fast')[0]).toMatchObject({ targetId: tierSection, context: '允许客户端选择' });
  expect(find('Fast').every((hit) => !hit.key.includes('chatgpt'))).toBe(true);
  expect(find('强制 Fast').slice(0, 2)).toMatchObject([
    { targetId: prioritySection, priority: '5', field: 'tier', context: '强制 Fast' },
    { targetId: tierSection },
  ]);
  expect(find('force-fast')[0]).toMatchObject({ priority: '5', field: 'tier' });
  expect(
    find('强制 Fast', caps, { ...values, routingServiceTierPolicy: 'force-fast' })[0]
  ).toMatchObject({ targetId: tierSection });
  expect(find(path)[0]).toMatchObject({ targetId: prioritySection, yamlKey: path });
  expect(find(path.replace('[]', '[1]'))[0]).toMatchObject({ priority: '-5', field: 'tier' });
  expect(
    find(path, caps, {
      ...values,
      routingPriorityOverrides: values.routingPriorityOverrides.slice(0, 1),
    })[0]
  ).toMatchObject({ priority: '5', field: 'tier' });
});

test.each([
  ['优先级 5', '5', 'priority'],
  ['priority -5 Fast', '-5', 'tier'],
  ['优先级 0 请求上限', '0', 'limit'],
  ['優先級 5 並發', '5', 'concurrency'],
])('recognizes the number and field in %s', (text, priority, field) => {
  expect(find(text)[0]).toMatchObject({ targetId: prioritySection, priority, field });
});
test('distinguishes credential limits, key limits and priority limits; checks server support', () => {
  const hits = find('并发上限');
  expect(hits[0].targetId).toBe('config-routing-concurrency');
  expect(hits.map((h) => h.label)).toEqual(
    expect.arrayContaining(['客户端密钥限额', '按优先级限额'])
  );
  const legacy = { ...caps, tierSupported: false, admissionSupported: false };
  expect(find(path, legacy).some((h) => h.yamlKey === path)).toBe(false);
  expect(
    find('强制 Fast', legacy).some((h) => h.targetId === tierSection || h.field === 'tier')
  ).toBe(false);
  expect(find('并发上限', legacy).some((h) => h.targetId === 'config-routing-concurrency')).toBe(
    false
  );
});
function Location() {
  const { search } = useLocation();
  return <output data-testid="location">{search}</output>;
}
function renderSettings(page = '/config?section=global-basics') {
  const change = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[page]}>
        <VisualConfigEditor values={values} baselineValues={values} onChange={change} />
        <Location />
      </MemoryRouter>
    </I18nextProvider>
  );
  return change;
}
beforeEach(() => {
  localStorage.clear();
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
test('keyboard selection opens the right priority and focuses the selector without editing', async () => {
  const change = renderSettings();
  fireEvent.keyDown(window, { ctrlKey: true, key: 'k' });
  const box = screen.getByRole('combobox');
  expect(document.activeElement).toBe(box);
  fireEvent.change(box, { target: { value: '强制 Fast' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(document.activeElement?.id).toBe('rule-5-tier'));
  expect(screen.getByTestId('location').textContent).toBe(
    '?section=' + prioritySection + '&priority=5&field=tier'
  );
  expect(change).not.toHaveBeenCalled();
});
test('a deep link opens the concurrency field even on a negative priority', async () => {
  const change = renderSettings(
    '/config?section=' + prioritySection + '&priority=-5&field=concurrency'
  );
  await waitFor(() => expect(document.activeElement?.id).toBe('rule--5-concurrency'));
  expect(change).not.toHaveBeenCalled();
});
test('an unknown priority is only added when explicitly requested', async () => {
  const change = renderSettings();
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: '优先级 19' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  const add = await screen.findByRole('button', { name: '新增优先级 19' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(add);
  expect(change.mock.calls[0][0].routingPriorityOverrides.at(-1).priority).toBe('19');
});

test('the tier overview links to the original editors and separates client choices from request settings', async () => {
  const previous = useConfigStore.getState().config;
  useConfigStore.setState({ config: { raw: { 'api-credential-management-supported': true } } });
  const change = renderSettings('/config?section=' + tierSection);
  expect(screen.getByRole('link', { name: 'API 渠道' }).getAttribute('href')).toBe(
    '/auth-files?source=api'
  );
  expect(screen.getByRole('link', { name: 'Codex 凭证' }).getAttribute('href')).toBe(
    '/auth-files?provider=codex'
  );
  expect(document.getElementById('routing-service-tier-select')?.textContent).toContain(
    '允许客户端选择'
  );
  act(() => useConfigStore.setState({ config: previous }));
  await waitFor(() => expect(screen.queryByRole('link', { name: 'API 渠道' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /优先级 5\s*强制 Fast/ }));
  await waitFor(() => expect(document.activeElement?.id).toBe('rule-5-tier'));
  expect(change).not.toHaveBeenCalled();
});
test('Codex client choices lead to the separate catalog settings', async () => {
  const change = renderSettings('/config?section=' + tierSection);
  fireEvent.click(screen.getByRole('button', { name: /模型规则（0）/ }));
  expect(screen.getByTestId('location').textContent).toBe(
    '?section=config-codex-service-tier-rules'
  );
  expect(document.getElementById('config-codex-service-tier-rules-content')?.hidden).toBe(false);
  expect(change).not.toHaveBeenCalled();
});

test('filters unsupported settings in named, indexed and add-priority searches', () => {
  const legacy = { ...caps, tierSupported: false, admissionSupported: false };
  for (const key of [
    'priority 5 spillover',
    'priority -5 concurrency',
    'priority 8 queue',
    '优先级 5 档位',
    '优先级 5 临时借号',
    '优先级排队',
    'priority tier',
    '優先級 5 並發',
    'routing.priority-overrides[0].subscription-overrides[0].per-auth-concurrency',
    'routing.priority-overrides[0].queue.max-waiting',
    'transient-error-cooldown-seconds',
  ]) {
    expect(find(key, legacy), key).toEqual([]);
  }
  expect(find('priority -5 per-auth-request-limit', legacy)[0]).toMatchObject({ field: 'limit' });
  expect(
    find('transient-error-cooldown-seconds', { ...caps, cooldownSupported: true })[0]
  ).toMatchObject({ targetId: 'cooldown-seconds' });
});

test('media settings are searchable only when the server advertises support', () => {
  for (const [path, targetId] of [
    ['multimedia.codex-video', 'config-codex-video'],
    ['multimedia.live-sessions', 'config-live-sessions'],
    ['codex.live-media-relay.max-video-kbps', 'config-max-video-kbps'],
    ['routing.cooldown.status-code', 'config-cooldown-status-code'],
  ]) {
    expect(find(path)).toEqual([]);
    expect(find(path, { ...caps, mediaSettingsSupported: true })[0]).toMatchObject({
      yamlKey: path,
      targetId,
    });
  }
});

test('shows the WebRTC mode search target only on compatible servers', () => {
  const path = 'codex.live-media-relay.mode';
  expect(find(path)).toEqual([]);
  expect(find(path, { ...caps, webRTCModesSupported: true })[0]).toMatchObject({
    yamlKey: path,
    targetId: 'config-webrtc-mode',
  });
});

test('finds both WebRTC paths by model and distinguishes them by credential and endpoint', () => {
  const media = { ...caps, mediaSettingsSupported: true };
  const live = cn.config_management.visual.sections.codex_live;
  const oauth = { targetId: 'config-codex-live', label: live.enabled };
  const project = { targetId: 'config-live-sessions', label: live.sessions };
  for (const term of ['GPT-Live-1.2', 'Live 1.2']) {
    expect(find(term, media)).toMatchObject([oauth, project]);
    expect(find(term)).toMatchObject([oauth]);
  }
  for (const term of ['Codex OAuth', 'Realtime WebSocket', '/v1/realtime', 'gpt-live-1-codex']) {
    expect(find(term, media)[0], term).toMatchObject(oauth);
  }
  for (const term of [
    '项目 API Key',
    'Project API key',
    'POST /v1/live/sessions',
    'OpenAI 兼容',
    'OpenAI-compatible',
  ]) {
    expect(find(term, media)[0], term).toMatchObject(project);
    expect(find(term)).toEqual([]);
  }
  const codexApi = { ...media, codexApiLiveSessionsSupported: true };
  for (const term of [
    'Codex API',
    'Codex API Key',
    'Codex API 渠道',
    'Codex API Live',
    'Codex API WebRTC',
    'codex-api-key live',
  ]) {
    expect(
      find(term, media).some((hit) => hit.targetId === project.targetId),
      term
    ).toBe(false);
    expect(find(term, codexApi)[0], term).toMatchObject({
      ...project,
      yamlKey: 'multimedia.live-sessions',
      context: live.sessions_api_channels,
    });
  }
  const primary = { ...codexApi, projectLiveWebsocketSupported: true };
  for (const term of ['GET /v1/live/sessions', 'GPT-Live WebSocket', 'session.start']) {
    expect(find(term, primary)[0], term).toMatchObject({
      ...project,
      yamlKey: 'multimedia.live-sessions',
      context: live.sessions_ws_channels,
    });
    expect(
      find(term, codexApi).some((hit) => hit.targetId === project.targetId),
      term
    ).toBe(false);
  }
  expect(find('gpt-live-1.2', codexApi)).toMatchObject([oauth, project]);
  expect(find('OpenAI 兼容', codexApi)[0]).toMatchObject(project);
  expect(find('Codex API Live', { ...caps, codexApiLiveSessionsSupported: true })).toEqual([]);
  expect(find('WebRTC', media).map((result) => result.targetId)).toEqual([
    oauth.targetId,
    project.targetId,
    'config-codex-live-media',
  ]);
});

test('only literal server support adds Codex API to the existing project switch and help', async () => {
  const previous = useConfigStore.getState().config;
  const live = cn.config_management.visual.sections.codex_live;
  const setSupport = (flag: unknown, websocket: unknown = 'true') => {
    const raw = {
      'media-settings-supported': true,
      'codex-api-live-sessions-supported': flag,
      'project-live-websocket-supported': websocket,
    };
    act(() => useConfigStore.setState({ config: { raw } }));
  };
  try {
    setSupport('true');
    const change = renderSettings('/config?section=config-codex-live');
    const project = within(document.getElementById('config-live-sessions')!);
    const toggle = project.getByRole('checkbox', { name: live.sessions });
    expect(project.getByText(live.sessions_channel)).toBeTruthy();
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'Codex API Live' } });
    expect(screen.queryByRole('option')).toBeNull();
    setSupport(true);
    expect(screen.getByRole('option').textContent).toContain(live.sessions_api_channels);
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    expect(screen.getByTestId('location').textContent).toBe('?section=config-live-sessions');
    expect(project.getByText(live.sessions_api_channels)).toBeTruthy();
    expect(screen.queryByText(live.sessions_api_desc)).toBeNull();
    fireEvent.click(project.getByRole('button'));
    expect((await screen.findByRole('dialog')).textContent).toContain(live.sessions_api_desc);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(change).toHaveBeenCalledExactlyOnceWith({ multimediaLiveSessions: true });
    setSupport(true, true);
    expect(project.getByText(live.sessions_ws_channels)).toBeTruthy();
    fireEvent.click(project.getByRole('button'));
    const help = (await screen.findByRole('dialog')).textContent;
    expect(help).toContain(live.api_channels);
    expect(help).toContain('GET /v1/live/sessions');
    expect(help).toContain('session.start');
    expect(help).not.toContain('{{channels}}');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(project.getByRole('checkbox', { name: live.sessions })).toBe(toggle);
    setSupport(false);
    expect(project.getByText(live.sessions_channel)).toBeTruthy();
  } finally {
    act(() => useConfigStore.setState({ config: previous }));
  }
});

test('shows only server-reported OAuth protocols and mappings on demand without editing', async () => {
  const previous = useConfigStore.getState().config;
  const live = cn.config_management.visual.sections.codex_live;
  const setModels = (models: unknown) =>
    act(() => useConfigStore.setState({ config: { raw: { 'codex-realtime-models': models } } }));
  try {
    setModels(undefined);
    const change = renderSettings('/config?section=config-codex-live');
    const section = within(document.getElementById('config-codex-live')!);
    expect(section.queryByText(live.models_title)).toBeNull();
    setModels([null, { id: 'invalid', webrtc: 'false', websocket: true }]);
    expect(section.queryByText(live.models_title)).toBeNull();
    setModels([
      { id: '  ', webrtc: true, websocket: true },
      { id: 'gpt-live-transcribe', webrtc: false, websocket: true, protocol: 'transcription' },
      { id: 'gpt-realtime-translate', webrtc: false, websocket: true, protocol: 'translation' },
      { id: 'future-rtc', webrtc: true, websocket: false, websocket_model: 'ignored' },
      { id: 'future-ws', webrtc: false, websocket: true, websocket_model: 3 },
      { id: 'future-ws', webrtc: false, websocket: true },
      { id: 'gpt-live-1-codex', webrtc: true, websocket: true, websocket_model: 'gpt-realtime' },
      { id: 'gpt-realtime', webrtc: true, websocket: true, webrtc_model: 'gpt-live-1-codex' },
    ]);
    expect(section.queryByRole('checkbox', { name: live.sessions })).toBeNull();
    const toggle = section.getByRole('button', { name: live.models_title });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(section.queryByRole('table')).toBeNull();

    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'gpt-realtime-unlisted' } });
    expect(screen.queryByRole('option')).toBeNull();
    fireEvent.change(box, { target: { value: 'future-rtc' } });
    expect(screen.getByRole('option').textContent).toContain(live.enabled);
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(document.activeElement).toBe(section.getByRole('checkbox')));
    fireEvent.click(toggle);
    expect(section.getByText(live.models_hint)).toBeTruthy();
    const table = section.getByRole('table', { name: live.models_title });
    expect(
      Array.from(table.querySelectorAll('tr'), (row) =>
        Array.from(row.cells, (cell) => cell.textContent)
      )
    ).toEqual([
      [live.model, 'WebRTC', live.direct_websocket],
      ['gpt-live-transcribe', '否', '/v1/realtime?intent=transcription'],
      ['gpt-realtime-translate', '否', '/v1/realtime/translations'],
      ['future-rtc', '是', '否'],
      ['future-ws', '否', '是'],
      ['gpt-live-1-codex', '是', '映射到 gpt-realtime'],
      ['gpt-realtime', '映射到 gpt-live-1-codex', '是'],
    ]);
    fireEvent.click(toggle);
    expect(section.queryByRole('table')).toBeNull();
    setModels([]);
    expect(section.queryByText(live.models_title)).toBeNull();
    expect(change).not.toHaveBeenCalled();
  } finally {
    act(() => useConfigStore.setState({ config: previous }));
  }
});

test('keeps legacy controls and focuses independent media settings without editing them', async () => {
  const previous = useConfigStore.getState().config;
  useConfigStore.setState({ config: { raw: { multimedia: { 'live-sessions': false } } } });
  try {
    const change = renderSettings('/config?section=config-codex-live');
    const { codex_live: live, codex_media: relay, network } = cn.config_management.visual.sections;
    expect(screen.getByRole('checkbox', { name: live.enabled })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: live.video })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: live.sessions })).toBeNull();

    act(() => useConfigStore.setState({ config: { raw: { 'media-settings-supported': true } } }));
    const jump = async (query: string, target: HTMLElement | (() => HTMLElement)) => {
      fireEvent.keyDown(window, { ctrlKey: true, key: 'k' });
      const box = screen.getByRole('combobox');
      fireEvent.change(box, { target: { value: query } });
      fireEvent.keyDown(box, { key: 'Enter' });
      await waitFor(() =>
        expect(document.activeElement).toBe(typeof target === 'function' ? target() : target)
      );
    };
    const video = screen.getByRole('checkbox', { name: live.video });
    const sessions = screen.getByRole('checkbox', { name: live.sessions });
    const oauth = screen.getByRole('checkbox', { name: live.enabled });
    expect(screen.getByText(live.oauth_channels)).toBeTruthy();
    expect(screen.getByText(live.sessions_channel)).toBeTruthy();
    expect(screen.queryByText(live.models_title)).toBeNull();
    expect(screen.getByText(live.video_upload)).toBeTruthy();
    await jump('multimedia.codex-video', video);
    for (const [title, description] of [
      [live.video, live.video_desc],
      [live.enabled, live.enabled_desc],
      [live.sessions, live.sessions_desc],
    ]) {
      const name = i18n.t('config_management.visual.common.read_details', { title });
      const help = screen.getByRole('button', { name });
      act(() => help.focus());
      fireEvent.click(help);
      expect((await screen.findByRole('dialog')).textContent).toContain(description);
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(document.activeElement).toBe(help));
    }
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(video);
    expect(change).toHaveBeenLastCalledWith({ multimediaCodexVideo: true });
    await jump('POST /v1/live/sessions', sessions);
    fireEvent.click(sessions);
    expect(change).toHaveBeenLastCalledWith({ multimediaLiveSessions: true });
    await jump('GPT-Live-1.2', oauth);
    fireEvent.click(oauth);
    expect(change).toHaveBeenLastCalledWith({ codexLiveEnabled: true });

    const bitrate = () => screen.getByRole('spinbutton', { name: relay.max_video_kbps });
    await jump('max-video-kbps', bitrate);
    expect(screen.getByText(relay.shared_description)).toBeTruthy();
    expect(bitrate()).toMatchObject({ min: '0', max: '100000', value: '0' });
    fireEvent.change(bitrate(), { target: { value: '1200' } });
    expect(change).toHaveBeenLastCalledWith({
      codexLiveMediaRelay: { ...values.codexLiveMediaRelay, maxVideoKbps: '1200' },
    });
    const status = () => screen.getByRole('spinbutton', { name: network.cooldown_status_code });
    await jump('routing.cooldown.status-code', status);
    expect(status()).toMatchObject({
      min: '400',
      max: '599',
      value: '',
      placeholder: '跟随原有状态码',
    });
    expect(network.cooldown_status_code_hint).toBe(
      '仅覆盖所有可用凭证都在冷却时的返回码。留空保留原状态码，通常为 429 或 503。'
    );
    fireEvent.change(status(), { target: { value: '429' } });
    expect(change).toHaveBeenLastCalledWith({ routingCooldownStatusCode: '429' });
    expect(change).toHaveBeenCalledTimes(5);
    act(() => useConfigStore.setState({ config: { raw: {} } }));
    expect(screen.queryByRole('spinbutton', { name: network.cooldown_status_code })).toBeNull();
    expect(screen.getByRole('spinbutton', { name: network.max_retry_interval })).toBeTruthy();
  } finally {
    act(() => useConfigStore.setState({ config: previous }));
  }
});

test('shows only advertised project protocols and separates them from subscriptions', async () => {
  const previous = useConfigStore.getState().config;
  const raw = {
    'media-settings-supported': true,
    'project-live-models': ['gpt-live-1.1', 'gpt-live-1.2'],
    'project-live-extensions': ['tools', 'attach', 'connections', 'storage'],
    'project-media-models': [
      { id: 'gpt-transcribe', realtime: 'transcription', transcription: true },
      { id: 'gpt-realtime-translate', realtime: 'translation' },
      { id: 'tts-1', speech: true },
    ],
    multimedia: { 'realtime-client-secrets': false },
  };
  const labels = cn.config_management.visual.sections.project_media;
  const supported = {
    ...caps,
    mediaSettingsSupported: true,
    projectMedia: projectMediaSupport(raw),
  };
  expect(find('multimedia.live-storage', supported)[0].targetId).toBe(
    'config-project-live-storage'
  );
  expect(
    find('gpt-transcribe', supported)
      .map((hit) => hit.targetId)
      .sort()
  ).toEqual(['config-project-audio', 'config-project-realtime']);
  expect(find('/v1/audio/speech', supported)[0].label).toBe(labels.audio);
  expect(find('multimedia.live-tools', { ...caps, mediaSettingsSupported: true })).toEqual([]);
  try {
    useConfigStore.setState({ config: { raw } });
    const change = renderSettings('/config?section=config-project-audio');
    const section = within(document.getElementById('config-project-media')!);
    const box = (name: string) => section.getByRole<HTMLInputElement>('checkbox', { name });
    expect(box(labels['realtime-client-secrets']).disabled).toBe(true);
    expect(box(labels['live-storage']).disabled).toBe(true);
    fireEvent.click(box(labels.audio));
    expect(change).toHaveBeenCalledWith({ multimediaAudio: true });
    fireEvent.click(section.getByText(labels.catalog));
    expect(section.getByText('gpt-live-1.1')).toBeTruthy();
    expect(section.getByText('/v1/realtime/translations/calls')).toBeTruthy();
    expect(section.getByText('/v1/audio/speech')).toBeTruthy();
    act(() => useConfigStore.setState({ config: { raw: { 'media-settings-supported': true } } }));
    expect(document.getElementById('config-project-media')).toBeNull();
    fireEvent.click(screen.getByText(cn.config_management.visual.sections.codex_live.media_title));
    expect(document.getElementById('config-live-sessions')).toBeTruthy();
  } finally {
    useConfigStore.setState({ config: previous });
  }
});
