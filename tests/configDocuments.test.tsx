import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useContext } from 'react';
import { KeyGroupSession } from '@/features/config/keyGroupSession';
import { MemoryRouter } from 'react-router-dom';
import { AxiosHeaders } from 'axios';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConfigPage } from '@/pages/ConfigPage';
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
  '... # first end\r\n%YAML 1.2\r\n--- # notes\nport: 9123\nsecret-key: fixture-later\r\ncommercial-mode: true\r\ncodex: {time-context: {enabled: true}}\r\n---\r\n- item';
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
