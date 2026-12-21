import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useContext } from 'react';
import { KeyGroupSession, KeyUpdateInterrupted } from '@/components/config/KeyGroupSession';
import { MemoryRouter } from 'react-router-dom';
import { AxiosHeaders } from 'axios';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConfigPage } from '@/pages/ConfigPage';
import * as privacy from '@/components/config/configDiffPrivacy';
import { apiClient } from '@/services/api/client';
import { proxyIPApi } from '@/services/api/proxyIp';
import i18n from '@/i18n';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import type { VisualConfigValues } from '@/types/visualConfig';

const extra = vi.hoisted(() => ({
  panelDirty: false,
  panelSave: vi.fn(),
  keyFailure: vi.fn(),
  truncate: false,
}));

vi.mock('@/features/config/useConfigPanels', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/config/useConfigPanels')>();
  return {
    ...actual,
    useConfigPanels() {
      const panels = actual.useConfigPanels();
      if (extra.panelDirty)
        panels.changed.push({
          id: 'request-body-release',
          ref: {
            current: {
              validate: () => true,
              save: extra.panelSave,
              reload: vi.fn(),
              reset: vi.fn(),
            },
          },
        });
      return panels;
    },
  };
});

// Keep the real draft, form reducer, source workspace, diff privacy, version
// handling and YAML transport. Replace only the two large input surfaces.
vi.mock('@/components/config/VisualConfigEditor', () => ({
  VisualConfigEditor: function VisualConfigEditor({
    values,
    onChange,
    sourceYaml,
    disabled,
  }: {
    values: VisualConfigValues;
    onChange: (patch: Partial<VisualConfigValues>) => void;
    sourceYaml: string;
    disabled: boolean;
  }) {
    const session = useContext(KeyGroupSession);
    return (
      <>
        <button
          disabled={disabled}
          onClick={() =>
            void session.updates.updateGroup('fixture-key', ['fixture']).catch(extra.keyFailure)
          }
        >
          Apply key
        </button>
        <input
          aria-label="port"
          value={values.port}
          disabled={disabled}
          onChange={(event) => onChange({ port: event.target.value })}
        />
        <output data-testid="settings-source">{sourceYaml}</output>
      </>
    );
  },
}));
vi.mock('@/components/config/ConfigSourceEditor', () => ({
  default: ({
    value,
    onChange,
    editable,
  }: {
    value: string;
    onChange: (value: string) => void;
    editable: boolean;
  }) => (
    <textarea
      aria-label="source"
      value={value}
      readOnly={!editable}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));

const head = 'port: 8123\r\ncommercial-mode: false\r\napi-keys: [fixture-first]\r\n';
const tail =
  '... # first end\r\n%YAML 1.1\r\n--- # notes\nport: 9123\nsecret-key: fixture-later\r\ncommercial-mode: true\r\ncodex: {time-context: {enabled: true}}\r\n---\r\n- item';
const connection = { apiBase: 'https://fixture.invalid', managementKey: 'fixture', timeout: 1000 };
let remote: string;
let tag: string | undefined;
let writes: string[];
let supported: boolean;
const button = (key: string) =>
  screen.getByRole('button', { name: i18n.t(key) }) as HTMLButtonElement;
const save = () => fireEvent.click(button('config_management.save'));
const confirm = () => fireEvent.click(button('config_management.diff.confirm'));
const tab = (name: string) => fireEvent.click(button('config_management.tabs.' + name));
const source = () => screen.getByLabelText('source') as HTMLTextAreaElement;
const edit = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const messages = () => useNotificationStore.getState().notifications.map((item) => item.message);
const dialog = () => screen.findByRole('dialog');

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('en');
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: connection.apiBase });
  useConfigStore.setState({ config: { raw: {} } });
  useNotificationStore.getState().clearAll();
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({ raw: {} });
  remote = head + tail;
  tag = '"first"';
  writes = [];
  supported = true;
  extra.truncate = false;
  extra.panelDirty = false;
  extra.panelSave.mockReset().mockResolvedValue(true);
  extra.keyFailure.mockReset();
  vi.spyOn(apiClient, 'captureConnection').mockReturnValue(connection);
  vi.spyOn(apiClient, 'getAtConnection').mockImplementation(async (_connection, path) => {
    if (path !== '/config') throw new Error('unexpected capability probe');
    return { 'yaml-multi-document-supported': supported };
  });
  vi.spyOn(proxyIPApi, 'timeContext').mockRejectedValue(
    new Error('unexpected time context request')
  );
  vi.spyOn(apiClient, 'putAtConnection').mockImplementation(async (_connection, _path, data) => {
    writes.push(String(data));
    remote = String(data);
    return {};
  });
  vi.spyOn(apiClient, 'requestRawAtConnection').mockImplementation(async (_connection, request) => {
    if (request.method === 'PUT') {
      if (request.headers?.['If-Match'] !== tag) throw { status: 412 };
      writes.push(request.data);
      remote = extra.truncate ? request.data.split('...')[0] : request.data;
      tag = '"written"';
    }
    return {
      data: remote,
      headers: { etag: tag },
      config: { ...request, headers: new AxiosHeaders() },
      status: 200,
      statusText: 'OK',
    };
  });
});

async function mount(mode: 'visual' | 'source') {
  localStorage.setItem('config-management:tab', mode);
  render(
    <MemoryRouter>
      <ConfigPage />
    </MemoryRouter>
  );
  await waitFor(() => expect(button('config_management.tabs.source').disabled).toBe(false));
  if (mode === 'source') await screen.findByLabelText('source');
}

it('limits all form consumers to the head and preserves an untouched mixed-CRLF tail through preview and confirmation', async () => {
  await mount('visual');
  expect(screen.getByTestId('settings-source').textContent).toBe(head);
  expect(screen.getByRole('note').textContent).toBe(i18n.t('yaml_documents.scope'));
  expect((screen.getByLabelText('port') as HTMLInputElement).value).toBe('8123');
  edit(screen.getByLabelText('port'), '8124');
  tab('source');
  await screen.findByLabelText('source');
  expect(source().value).toContain('port: 9123');
  tab('visual');
  save();
  const diff = await dialog();
  expect(diff.textContent).toContain('port: 8124');
  expect(diff.textContent).not.toContain('port: 9123');
  expect(diff.innerHTML).not.toContain('fixture-');
  confirm();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].endsWith(tail)).toBe(true);
  expect(writes[0]).toContain('port: 8124\r\n');
  expect(apiClient.getAtConnection).toHaveBeenCalledExactlyOnceWith(connection, '/config', {
    signal: expect.anything(),
  });
  expect(proxyIPApi.timeContext).not.toHaveBeenCalled();
});

it('keeps a BOM before a new first line through source, form, preview and save', async () => {
  remote = '\uFEFF' + head + tail;
  await mount('source');
  expect(source().value.startsWith('port: 8123')).toBe(true);
  edit(source(), 'host: "127.0.0.1"\n' + source().value);
  tab('visual');
  const port = screen.getByLabelText<HTMLInputElement>('port');
  expect(port.value).toBe('8123');
  edit(port, '8124');
  tab('source');
  await screen.findByLabelText('source');
  expect(source().value).not.toContain('\uFEFF');
  expect(source().value.match(/^port: .*$/gm)).toEqual(['port: 8124', 'port: 9123']);
  save();
  await dialog();
  confirm();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].match(/\uFEFF/g)).toHaveLength(1);
  expect(writes[0]).toMatch(/^\uFEFFhost:/);
  expect(writes[0].endsWith(tail)).toBe(true);
  await waitFor(() => expect(button('config_management.save').disabled).toBe(true));
  expect(source().value.startsWith('host:')).toBe(true);
});

it('persists raw tail-only edits without changing commercial mode or probing tail settings', async () => {
  await mount('source');
  const change = (text: string) =>
    text
      .replace('fixture-later', 'fixture-rotated')
      .replace('mode: true', 'mode: false')
      .replace('enabled: true', 'enabled: false');
  const expected = change(remote);
  edit(source(), change(source().value));
  save();
  const diff = await dialog();
  expect(diff.textContent).toContain('commercial-mode: false');
  expect(diff.innerHTML).not.toContain('fixture-');
  confirm();
  await waitFor(() => expect(messages()).toContain(i18n.t('config_management.save_success')));
  expect(messages()).not.toContain(i18n.t('notification.commercial_mode_restart_required'));
  expect(proxyIPApi.timeContext).not.toHaveBeenCalled();
  expect(writes).toEqual([expected]);
});

it('retains source-only comments and settings when a subsequent form edit changes the first document', async () => {
  await mount('source');
  edit(
    source(),
    source().value.replace('mode: false', 'mode: true').replace('first end', 'edited end')
  );
  tab('visual');
  edit(screen.getByLabelText('port'), '8125');
  save();
  await dialog();
  confirm();
  await waitFor(() =>
    expect(messages()).toContain(i18n.t('notification.commercial_mode_restart_required'))
  );
  expect(writes[0]).toContain('port: 8125');
  expect(writes[0].endsWith(tail.replace('first end', 'edited end'))).toBe(true);
});

it('rejects broken later documents before preview, keeps the draft and allows repair', async () => {
  await mount('source');
  const before = source().value;
  edit(source(), before + '\n---\nbad: [fixture-never-print');
  save();
  await waitFor(() => expect(messages().join(' ')).toMatch(/document 4/));
  expect(messages().join(' ')).not.toContain('fixture-');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(apiClient.getAtConnection).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
  tab('visual');
  expect(source().value).toContain('fixture-never-print');
  edit(source(), before + '\n---\nfixed: true');
  save();
  await dialog();
  confirm();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toContain('fixed: true');
});

it('allows source recovery of an invalid server tail and masks the broken side', async () => {
  remote += '\n---\nsecret: [fixture-broken';
  await mount('visual');
  await screen.findByLabelText('source');
  expect(messages().join(' ')).toMatch(/document 4/);
  edit(source(), source().value + ']');
  save();
  expect((await dialog()).innerHTML).not.toContain('fixture-');
  confirm();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].endsWith('secret: [fixture-broken]')).toBe(true);
});

it('compares against the actual YAML 1.1 server bytes and sends untouched string rows and inactive aliases', async () => {
  const compare = vi.spyOn(privacy, 'configDiffPrivacy');
  const suffix =
    '...\r\n---\r\nlabel: &item test\r\nrows: [' + Array(250).fill('*item').join(', ') + ']\r\n';
  const initial =
    '\uFEFF%YAML 1.1\r\n---\r\nport:    8123\r\napi-keys:\r\n' +
    '  - 2026-12-13T11:15:07.123456Z\r\n  - 12:34.050\r\n' +
    suffix;
  remote = initial;
  await mount('visual');
  edit(screen.getByLabelText('port'), '8124');
  save();
  const diff = await dialog();
  const expected = initial.replace('port:    8123', 'port: 8124');
  expect(compare).toHaveBeenCalledWith(initial, expected);
  expect(diff.innerHTML).not.toContain('2026-12-13');
  expect(diff.innerHTML).not.toContain('12:34.050');
  confirm();
  await waitFor(() => expect(writes).toEqual([expected]));
  await waitFor(() => expect(button('config_management.save').disabled).toBe(true));
});

it('keeps a conflicting remote document verbatim and builds the local preview on the loaded copy', async () => {
  const compare = vi.spyOn(privacy, 'configDiffPrivacy');
  const initial = '%YAML 1.1\n---\nport: 8123\nlabel: 1:20:30\n' + tail;
  remote = initial;
  await mount('visual');
  edit(screen.getByLabelText('port'), '8124');
  tag = '"concurrent"';
  remote = initial.replace('label: 1:20:30', 'label:    12:34.050');
  save();
  await screen.findByRole('alert');
  fireEvent.click(button('config_diff_privacy.compare'));
  await dialog();
  expect(compare).toHaveBeenCalledWith(remote, initial.replace('8123', '8124'));
  expect(
    screen.queryByRole('button', { name: i18n.t('config_management.diff.confirm') })
  ).toBeNull();
  expect(writes).toEqual([]);
});

it('retains a rejected draft until explicit confirmation on a capable server', async () => {
  supported = false;
  await mount('visual');
  edit(screen.getByLabelText('port'), '8126');
  save();
  await dialog();
  confirm();
  await waitFor(() => expect(messages().join(' ')).toContain(i18n.t('yaml_documents.upgrade')));
  expect(writes).toEqual([]);
  expect(screen.getByRole('dialog').innerHTML).not.toContain('fixture-');
  supported = true;
  confirm();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].endsWith(tail)).toBe(true);
});

it.each([true, false])(
  'reviews a tail-only race read-only with sensitive lines masked, versioned=%s',
  async (versioned) => {
    if (!versioned) tag = undefined;
    await mount('source');
    edit(source(), source().value.replace('9123', '9124'));
    save();
    await dialog();
    remote = remote.replace('9123', '9125').replace('fixture-later', 'fixture-concurrent');
    if (versioned) tag = '"second"';
    confirm();
    await screen.findByRole('alert');
    expect(writes).toEqual([]);
    fireEvent.click(button('config_diff_privacy.compare'));
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('port: 9125'));
    const diff = screen.getByRole('dialog');
    expect(diff.textContent).toContain('port: 9124');
    expect(diff.innerHTML).not.toContain('fixture-');
    expect(
      screen.queryByRole('button', { name: i18n.t('config_management.diff.confirm') })
    ).toBeNull();
    expect(writes).toEqual([]);
  }
);

it('rebases an independent visual edit on the latest unversioned tail, then checks it again at confirmation', async () => {
  tag = undefined;
  await mount('visual');
  edit(screen.getByLabelText('port'), '8127');
  remote = remote.replace('9123', '9129');
  save();
  await dialog();
  confirm();
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].endsWith(tail.replace('9123', '9129'))).toBe(true);
  expect(writes[0]).toContain('port: 8127');
});

it('does not write after a connection switch while a capability check is pending', async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(apiClient.getAtConnection).mockImplementationOnce(async () => {
    await pending;
    return { 'yaml-multi-document-supported': true };
  });
  await mount('source');
  edit(source(), source().value.replace('9123', '9124'));
  save();
  await dialog();
  confirm();
  await waitFor(() => expect(apiClient.getAtConnection).toHaveBeenCalledOnce());
  await act(async () => {
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }));
  });
  await act(async () => finish());
  expect(writes).toEqual([]);
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
});

it('preserves the local source for conflict review after a silently truncated server readback', async () => {
  extra.truncate = true;
  await mount('source');
  const attempted = source().value.replace('9123', '9129');
  edit(source(), attempted);
  save();
  await dialog();
  confirm();
  await screen.findByRole('alert');
  expect(messages()).toContain(i18n.t('yaml_documents.changed'));
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
  expect(source().value).toBe(attempted);
  expect(button('config_management.save').disabled).toBe(true);
  fireEvent.click(button('config_diff_privacy.compare'));
  await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('port: 9129'));
  expect(screen.getByRole('dialog').innerHTML).not.toContain('fixture-');
  expect(writes).toHaveLength(1);
});

it('blocks standalone panel and immediate key writes on an unsupported backend', async () => {
  extra.panelDirty = true;
  supported = false;
  await mount('visual');
  save();
  await waitFor(() => expect(messages()).toContain(i18n.t('yaml_documents.upgrade')));
  expect(extra.panelSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply key' }));
  await waitFor(() =>
    expect(extra.keyFailure).toHaveBeenCalledWith(
      expect.objectContaining({ message: i18n.t('yaml_documents.upgrade') })
    )
  );
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
  expect(writes).toEqual([]);
});

it('rejects an invalid later document for a panel-only save, even in source mode', async () => {
  extra.panelDirty = true;
  remote += '\n---\nsecret: [fixture-bad';
  await mount('source');
  save();
  await waitFor(() => expect(messages().join(' ')).toMatch(/document 4/));
  expect(extra.panelSave).not.toHaveBeenCalled();
  expect(apiClient.getAtConnection).not.toHaveBeenCalled();
});

it('holds the draft through a lost readback and retries only the read', async () => {
  await mount('source');
  const attempted = source().value.replace('9123', '9210');
  edit(source(), attempted);
  save();
  await dialog();
  const request = vi.mocked(apiClient.requestRawAtConnection);
  const original = request.getMockImplementation()!;
  let fail = true;
  request.mockImplementation(async (connection, options) => {
    if (options.method === 'GET' && fail) throw new Error('fixture-private');
    return original(connection, options);
  });
  confirm();
  const warning = await screen.findByRole('alert');
  expect(warning.textContent).not.toContain('fixture-private');
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
  expect(source().value).toBe(attempted);
  expect(button('config_management.save').disabled).toBe(true);
  fail = false;
  const retry = screen.getByRole('button', {
    name: i18n.t('yaml_documents.recheck', { defaultValue: 'Check again' }),
  });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(writes).toHaveLength(1);
  expect(source().value).toBe(attempted);
  expect(source().readOnly).toBe(false);
  expect(button('config_management.save').disabled).toBe(true);
});

it('does not discard a draft when a legacy proxy returns a sign-in page instead of saving', async () => {
  remote = 'port: 8123\n';
  tag = undefined;
  vi.mocked(apiClient.putAtConnection).mockResolvedValue('<html>fixture-private</html>');
  await mount('source');
  edit(source(), 'port: 8124\n');
  save();
  await dialog();
  confirm();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(apiClient.putAtConnection).toHaveBeenCalledOnce();
  expect(messages().join(' ')).not.toContain('fixture-private');
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
  expect(source().value).toBe('port: 8124\n');
  expect(button('config_management.save').disabled).toBe(false);
});

it('refuses to adopt a legacy readback that exactly matches the old, unchanged file', async () => {
  remote = 'port: 8123\n';
  tag = undefined;
  vi.mocked(apiClient.putAtConnection).mockResolvedValue({ ok: true });
  await mount('source');
  edit(source(), 'port: 8124\n');
  save();
  await dialog();
  confirm();
  await screen.findByRole('alert');
  expect(apiClient.putAtConnection).toHaveBeenCalledOnce();
  expect(source().value).toBe('port: 8124\n');
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
  fireEvent.click(button('config_diff_privacy.compare'));
  const diff = await dialog();
  expect(diff.textContent).toContain('8124');
  expect(diff.textContent).toContain('8123');
});

it('checks intended removal of the entire suffix, even with a matching response ETag', async () => {
  remote = 'port: 8123\n---\nnotes: external\n';
  await mount('source');
  edit(source(), 'port: 8123\n');
  save();
  await dialog();
  const request = vi.mocked(apiClient.requestRawAtConnection);
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (connection, options) => {
    const response = await original(connection, options);
    if (options.method === 'PUT') remote += '---\nnotes: external\n';
    return response;
  });
  confirm();
  await screen.findByRole('alert');
  expect(messages()).toContain(i18n.t('yaml_documents.changed'));
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
  expect(source().value).toBe('port: 8123\n');
  expect(writes).toEqual(['port: 8123\n']);
});

it('reports a required restart for startup-only fields without echoing unknown response text', async () => {
  remote = 'port: 8123\n';
  await mount('visual');
  edit(screen.getByLabelText('port'), '8444');
  save();
  await dialog();
  const request = vi.mocked(apiClient.requestRawAtConnection);
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (connection, options) => {
    const response = await original(connection, options);
    return options.method === 'PUT'
      ? {
          ...response,
          data: {
            status: 'ok',
            applied: true,
            restart_required: true,
            restart_fields: ['port', 'fixture-private'],
          },
        }
      : response;
  });
  confirm();
  await waitFor(() => expect(messages().join(' ')).toMatch(/restart.*port/i));
  expect(messages().join(' ')).not.toContain('fixture-private');
});

it('masks protected solver paths and ICE usernames in both sides of a multi-document diff', async () => {
  remote =
    'port: 8123\nsentinel-solver:\n  access-path: /fixture-old\n---\ncodex:\n  live-media-relay:\n    ice-servers:\n      - urls: [turn:service.invalid:3478]\n        username: fixture-user-old\n        credential: fixture-password-old\n';
  await mount('source');
  edit(source(), source().value.replace(/old/g, 'new'));
  save();
  const diff = await dialog();
  expect(diff.innerHTML).not.toContain('fixture-');
  expect(diff.textContent).toContain('username');
  expect(diff.textContent).toContain('access-path');
});

it('keeps the draft if a proxy serves an HTML page on the final read', async () => {
  remote = 'port: 8123\n';
  tag = undefined;
  await mount('source');
  edit(source(), 'port: 8666\n');
  save();
  await dialog();
  const request = vi.mocked(apiClient.requestRawAtConnection);
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (connection, options) => {
    const response = await original(connection, options);
    return writes.length > 0 ? { ...response, data: '<html>fixture-private</html>' } : response;
  });
  confirm();
  await screen.findByRole('alert');
  expect(source().value).toBe('port: 8666\n');
  expect(document.body.innerHTML).not.toContain('fixture-private');
  expect(messages()).not.toContain(i18n.t('config_management.save_success'));
  expect(writes).toHaveLength(1);
});

it('reports a superseded group write once and does not tell rows to publish it', async () => {
  await mount('visual');
  const raw = vi.mocked(apiClient.requestRawAtConnection);
  raw.mockImplementationOnce(async (_connection, request) => ({
    data: {},
    headers: { etag: '"accepted"' },
    config: { ...request, headers: new AxiosHeaders() },
    status: 200,
    statusText: 'OK',
  }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Apply key' }));
  });
  expect(raw.mock.calls.filter(([, config]) => config.method === 'PATCH')).toHaveLength(1);
  expect(extra.keyFailure).toHaveBeenCalledWith(expect.any(KeyUpdateInterrupted));
  expect(useNotificationStore.getState().notifications.some((x) => x.type === 'success')).toBe(
    false
  );
});
