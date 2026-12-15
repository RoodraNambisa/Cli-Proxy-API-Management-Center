import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosHeaders } from 'axios';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import * as guards from '@/hooks/useUnsavedChangesGuard';
import i18n from '@/i18n';
import { apiClient } from '@/services/api/client';
import { configFileApi } from '@/services/api/configFile';
import { historyStorageApi } from '@/services/api/historyStorage';
import { logsApi, type LogStatus } from '@/services/api/logs';
import { useConfigStore, useNotificationStore } from '@/stores';
import { useStartupStatusStore } from '@/stores/useStartupStatusStore';
import LogSettingsDrawer from './LogSettingsDrawer';

const config = useConfigStore.getState();
const notifications = useNotificationStore.getState();
const startup = useStartupStatusStore.getState();
const raw = { 'request-capture-supported': true, 'log-management-v2-supported': true };
const original = [
  'logging-to-file: false # runtime',
  'request-log: false',
  'request-error-log: false # preference',
  'remote-management:',
  '  request-capture: { allowed: false, max-memory-mib: 0, custom: 99 }',
  '  live-logs: { enabled: false, custom: 2 }',
  '',
].join('\n');
const file = 'Write runtime logs to disk';
const live = 'Live management logs';
const policy = 'Request file policy';
const full = 'Full log settings';
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const select = (name: string) => {
  fireEvent.click(field(policy));
  fireEvent.click(screen.getByRole('option', { name }));
};
let yaml: string;
let etag: string | undefined;

function response(data: unknown) {
  return {
    data,
    headers: { etag },
    status: 200,
    statusText: 'OK',
    config: { headers: new AxiosHeaders() },
  };
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  yaml = original;
  etag = '"start"';
  useConfigStore.setState({ config: { raw }, fetchConfig: vi.fn().mockResolvedValue({ raw }) });
  useNotificationStore.setState({ showNotification: vi.fn() });
  vi.spyOn(apiClient, 'requestRawAtConnection').mockImplementation(async (_, request) => {
    if (request.method === 'GET') return response(yaml);
    yaml = request.data;
    etag = '"saved"';
    return response({ status: 'ok' });
  });
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue(raw);
  vi.spyOn(apiClient, 'putAtConnection').mockImplementation(async (_, __, body) => {
    yaml = String(body);
    return undefined as never;
  });
  vi.spyOn(historyStorageApi, 'getStorageHistory').mockRejectedValue(new Error());
  vi.spyOn(logsApi, 'status').mockRejectedValue(new Error());
});

afterEach(() => {
  useConfigStore.setState(config);
  useNotificationStore.setState(notifications);
  useStartupStatusStore.setState(startup);
});

function mount(status?: LogStatus | null, tab: 'files' | 'run' = 'run') {
  const onSaved = vi.fn();
  function Page() {
    const [open, setOpen] = useState(true);
    return open ? (
      <LogSettingsDrawer
        tab={tab}
        status={status}
        onSaved={onSaved}
        onClose={() => setOpen(false)}
      />
    ) : null;
  }
  const router = createMemoryRouter(
    [
      { path: '/logs', element: <Page /> },
      { path: '/config', element: <span>Config panel</span> },
    ],
    { initialEntries: ['/logs?tab=' + tab] }
  );
  const view = render(<RouterProvider router={router} />);
  return { ...view, onSaved, router };
}

it('uses existing runtime status and settings, without a storage scan or capture controls', async () => {
  const status = {
    file_logging_enabled: true,
    live_logs_enabled: false,
    commercial_mode: true,
    mode: 'off',
  } as LogStatus;
  mount(status, 'files');
  await screen.findByLabelText(policy);
  await waitFor(() => expect(document.activeElement).toBe(field(policy)));
  expect(screen.getByText('Server setting · Enabled')).toBeTruthy();
  expect(screen.getByText('Server setting · Disabled')).toBeTruthy();
  expect(screen.getByText(/Commercial mode now · Enabled. After restart · Disabled./)).toBeTruthy();
  expect(screen.getByText(/Commercial mode prevents/)).toBeTruthy();
  expect(field(file).checked).toBe(false);
  expect(field('Request file retention (days)').value).toBe('0');
  expect(screen.queryByText('Server capture limits')).toBeNull();
  expect(logsApi.status).not.toHaveBeenCalled();
  expect(historyStorageApi.getStorageHistory).not.toHaveBeenCalled();
  expect(button('Save').disabled).toBe(true);
});

it('requires the shared unlimited confirmation, then conditionally writes once, verifies and refreshes', async () => {
  const { onSaved, router } = mount();
  await screen.findByLabelText(file);
  await waitFor(() => expect(document.activeElement).toBe(field(file)));
  fireEvent.click(field(file));
  fireEvent.click(field(live));
  select('All requests');
  expect(guards.hasPendingEdits()).toBe(true);
  click('Save');
  expect(button('Confirm Save').disabled).toBe(true);
  expect(screen.getByText(/1,024 requests/)).toBeTruthy();
  fireEvent.click(field('Save all requests without retention limits'));
  click('Confirm Save');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(router.state.location.pathname).toBe('/logs');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(guards.hasPendingEdits()).toBe(false);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledTimes(3);
  expect(apiClient.requestRawAtConnection).toHaveBeenNthCalledWith(
    2,
    expect.anything(),
    expect.objectContaining({
      method: 'PUT',
      url: '/config.yaml',
      headers: expect.objectContaining({ 'If-Match': '"start"' }),
    })
  );
  expect(yaml).toBe(
    original
      .replace('false # runtime', 'true # runtime')
      .replace('request-log: false', 'request-log: true')
      .replace('enabled: false', 'enabled: true')
  );
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
  expect(useConfigStore.getState().fetchConfig).toHaveBeenCalledExactlyOnceWith(undefined, true);
});

it('requires unlimited confirmation when the displayed history limit uses an inactive legacy key', async () => {
  yaml = original + 'logsRetentionDays: 7 # inactive\n';
  const { onSaved } = mount();
  await screen.findByLabelText(policy);
  select('All requests');
  click('Save');
  expect(button('Confirm Save').disabled).toBe(true);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
  fireEvent.click(field('Save all requests without retention limits'));
  click('Confirm Save');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(yaml).toBe(
    original.replace('request-log: false', 'request-log: true') +
      'logsRetentionDays: 7 # inactive\n'
  );
});

it('shows both keys in the diff when an explicit history edit migrates directory retention', async () => {
  yaml = original + 'logsRetentionDays: 7 # history\n';
  mount();
  await screen.findByLabelText(policy);
  select('All requests');
  fireEvent.change(field(i18n.t('config_management.visual.sections.system.logs_retention_days')), {
    target: { value: '9' },
  });
  click('Save');
  const diff = screen.getByRole('region', { name: 'config.yaml' });
  expect(diff.textContent).toContain('-logsRetentionDays: 7 # history');
  expect(diff.textContent).toContain('+logs-retention-days: 9 # history');
  expect(screen.queryByText('Save all requests without retention limits')).toBeNull();
  expect(button('Confirm Save').disabled).toBe(false);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
});

it('validates retention, keeps canceled changes and confirms before leaving a draft', async () => {
  const { router } = mount();
  await screen.findByLabelText(policy);
  select('All requests');
  const days = field('Request file retention (days)');
  fireEvent.change(days, { target: { value: '36501' } });
  expect(button('Save').disabled).toBe(true);
  expect(days.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(days, { target: { value: '7' } });
  click('Save');
  expect(button('Confirm Save').disabled).toBe(false);
  click('Cancel');
  click('Cancel');
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
  click('Stay');
  expect(field('Request file retention (days)').value).toBe('7');
  click(full);
  expect(router.state.location.pathname).toBe('/logs');
  click('Discard changes');
  await screen.findByText('Config panel');
  expect(router.state.location.search).toBe('?section=config-logging');
  expect(yaml).toBe(original);
});

it('does not touch a pending editor on open or one detected during review', async () => {
  const pending = vi.spyOn(guards, 'hasPendingEdits').mockReturnValue(true);
  mount();
  await screen.findByText(/Resolve unsaved changes/);
  expect(apiClient.requestRawAtConnection).not.toHaveBeenCalled();
  expect(button(full).disabled).toBe(false);
  pending.mockReturnValue(false);
  click('Reload');
  fireEvent.click(await screen.findByLabelText(file));
  click('Save');
  pending.mockReturnValue(true);
  click('Confirm Save');
  await screen.findByText(/Resolve unsaved changes/);
  expect(field(file).checked).toBe(true);
  expect(yaml).toBe(original);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
});

it.each([409, 412])(
  'preserves the draft on HTTP %s and requires confirmation to reload',
  async (status) => {
    mount();
    fireEvent.click(await screen.findByLabelText(live));
    vi.mocked(apiClient.requestRawAtConnection).mockRejectedValueOnce({ status });
    click('Save');
    click('Confirm Save');
    await screen.findByText(/server configuration changed/);
    expect(field(live).checked).toBe(true);
    expect(button('Save').disabled).toBe(true);
    click('Reload');
    click('Stay');
    expect(field(live).checked).toBe(true);
    click('Reload');
    click('Discard changes');
    await waitFor(() => expect(field(live).checked).toBe(false));
    expect(apiClient.putAtConnection).not.toHaveBeenCalled();
  }
);

it('checks an old server copy immediately before writing and hides unsupported controls', async () => {
  etag = undefined;
  useConfigStore.setState({ config: { raw: { 'log-management-v2-supported': 'true' } } });
  mount(null);
  await screen.findByLabelText(policy);
  expect(screen.queryByLabelText('Request file retention (days)')).toBeNull();
  fireEvent.click(field(policy));
  expect(screen.queryByRole('option', { name: 'Off' })).toBeNull();
  fireEvent.click(screen.getByRole('option', { name: 'All requests' }));
  click('Save');
  fireEvent.click(field('Save all requests without retention limits'));
  yaml += 'future: true\n';
  click('Confirm Save');
  await screen.findByText(/server configuration changed/);
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledTimes(2);
});

it('rechecks a lost readback without a second mutation', async () => {
  const { onSaved } = mount();
  fireEvent.click(await screen.findByLabelText(file));
  const read = vi
    .spyOn(configFileApi, 'fetchConfigYaml')
    .mockRejectedValueOnce(new Error('offline'));
  click('Save');
  click('Confirm Save');
  await screen.findByText(/could not be confirmed/);
  expect(button('Save').disabled).toBe(true);
  expect(onSaved).not.toHaveBeenCalled();
  click('Check again');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(read).toHaveBeenCalledTimes(2);
  expect(
    vi
      .mocked(apiClient.requestRawAtConnection)
      .mock.calls.filter(([, request]) => request.method === 'PUT')
  ).toHaveLength(1);
  expect(parse(yaml)['logging-to-file']).toBe(true);
});

it('ignores a successful acknowledgement followed by a different saved revision', async () => {
  const { onSaved } = mount();
  fireEvent.click(await screen.findByLabelText(file));
  vi.spyOn(configFileApi, 'fetchConfigYaml').mockImplementation(async (_, __, version) => {
    version?.('"other"');
    return yaml;
  });
  click('Save');
  click('Confirm Save');
  await screen.findByText(/server configuration changed/);
  expect(onSaved).not.toHaveBeenCalled();
  expect(field(file).checked).toBe(true);
});

it('only offers readback after an ambiguous save acknowledgement', async () => {
  const { onSaved } = mount();
  fireEvent.click(await screen.findByLabelText(file));
  vi.mocked(apiClient.requestRawAtConnection).mockImplementationOnce(async (_, request) => {
    yaml = request.data;
    etag = '"saved"';
    return response('<html>unconfirmed</html>');
  });
  click('Save');
  click('Confirm Save');
  await screen.findByText(/could not be confirmed/);
  expect(button('Save').disabled).toBe(true);
  click('Check again');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledTimes(3);
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
});

it('keeps a timed-out PUT read-only until both the new ETag and the complete draft are verified', async () => {
  const { onSaved } = mount();
  fireEvent.click(await screen.findByLabelText(file));
  vi.mocked(apiClient.requestRawAtConnection).mockImplementationOnce(async (_, request) => {
    yaml = request.data;
    etag = '"committed"';
    throw { code: 'ECONNABORTED' };
  });
  click('Save');
  click('Confirm Save');
  await screen.findByText(/could not be confirmed/);
  expect(button('Save').disabled).toBe(true);
  expect(field(file).disabled).toBe(true);
  expect(guards.hasPendingEdits()).toBe(true);
  expect(onSaved).not.toHaveBeenCalled();
  vi.mocked(apiClient.requestRawAtConnection)
    .mockRejectedValueOnce({ code: 'ERR_NETWORK' })
    .mockResolvedValueOnce({ ...response(original), headers: { etag: '"start"' } });
  click('Check again');
  await screen.findByText(/could not be confirmed/);
  expect(button('Save').disabled).toBe(true);
  click('Check again');
  await screen.findByText(/could not be confirmed/);
  expect(button('Save').disabled).toBe(true);
  click('Check again');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(vi.mocked(apiClient.requestRawAtConnection).mock.calls.map(([, r]) => r.method)).toEqual([
    'GET',
    'PUT',
    'GET',
    'GET',
    'GET',
  ]);
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
  expect(useConfigStore.getState().fetchConfig).toHaveBeenCalledOnce();
  expect(guards.hasPendingEdits()).toBe(false);
});

it.each([
  ['stale version', '"start"', ''],
  ['missing version', undefined, ''],
  ['another edit', '"other"', 'debug: true\n'],
] as const)('does not accept %s as evidence of a lost PUT', async (_, tag, extra) => {
  const { onSaved } = mount();
  fireEvent.click(await screen.findByLabelText(file));
  vi.mocked(apiClient.requestRawAtConnection).mockImplementationOnce(async (_, request) => {
    yaml = request.data + extra;
    etag = tag;
    throw { code: 'ERR_NETWORK' };
  });
  click('Save');
  click('Confirm Save');
  await screen.findByText(/could not be confirmed/);
  click('Check again');
  await screen.findByText(/server configuration changed/);
  expect(onSaved).not.toHaveBeenCalled();
  expect(useConfigStore.getState().fetchConfig).not.toHaveBeenCalled();
  expect(button('Save').disabled).toBe(true);
  expect(field(file).checked).toBe(true);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledTimes(3);
  expect(apiClient.putAtConnection).not.toHaveBeenCalled();
});

it('checks a lost legacy PUT against the exact draft without writing it again', async () => {
  etag = undefined;
  const { onSaved } = mount();
  fireEvent.click(await screen.findByLabelText(live));
  vi.mocked(apiClient.putAtConnection).mockImplementationOnce(async (_, __, body) => {
    yaml = String(body);
    throw { code: 'ETIMEDOUT' };
  });
  click('Save');
  click('Confirm Save');
  await screen.findByText(/could not be confirmed/);
  expect(button('Save').disabled).toBe(true);
  click('Check again');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(apiClient.putAtConnection).toHaveBeenCalledOnce();
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledTimes(3);
});

it.each(['capability', 'legacy read', 'rejected PUT'])(
  'keeps the draft editable after a failed %s without an uncertain write',
  async (stage) => {
    if (stage === 'legacy read') etag = undefined;
    const { onSaved } = mount();
    fireEvent.click(await screen.findByLabelText(file));
    if (stage === 'capability') {
      select('HTTP errors only');
      vi.mocked(apiClient.getAtConnection).mockRejectedValueOnce({ code: 'ECONNABORTED' });
    } else {
      vi.mocked(apiClient.requestRawAtConnection).mockRejectedValueOnce(
        stage === 'legacy read' ? { code: 'ECONNABORTED' } : { status: 400 }
      );
    }
    click('Save');
    click('Confirm Save');
    await screen.findByText(i18n.t('config_management.status_save_failed'));
    expect(screen.queryByText('Check again')).toBeNull();
    expect(button('Save').disabled).toBe(false);
    expect(field(file).disabled).toBe(false);
    expect(yaml).toBe(original);
    expect(onSaved).not.toHaveBeenCalled();
    expect(apiClient.putAtConnection).not.toHaveBeenCalled();
  }
);

it('aborts a late read when the owning log workspace is retired', async () => {
  let finish!: (source: string) => void;
  const read = vi.spyOn(configFileApi, 'fetchConfigYaml').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { unmount, onSaved } = mount();
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  unmount();
  expect(read.mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => finish(original));
  expect(onSaved).not.toHaveBeenCalled();
});

it('does not save a stale review when the server revokes a file policy capability', async () => {
  mount();
  fireEvent.click(await screen.findByLabelText(live));
  select('HTTP errors only');
  click('Save');
  act(() => useConfigStore.setState({ config: { raw: { 'log-management-v2-supported': false } } }));
  await screen.findByText(/server configuration changed/);
  expect(screen.queryByText('Confirm Save')).toBeNull();
  expect(field(live).checked).toBe(true);
  expect(button('Save').disabled).toBe(true);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
});

it('protects even a hidden retention-only draft before review when V2 is revoked', async () => {
  mount();
  const days = await screen.findByLabelText('Request file retention (days)');
  fireEvent.change(days, { target: { value: '8' } });
  act(() => useConfigStore.setState({ config: { raw: {} } }));
  expect(screen.queryByLabelText('Request file retention (days)')).toBeNull();
  expect(guards.hasPendingEdits()).toBe(true);
  expect(button('Save').disabled).toBe(true);
  click('Reload');
  click('Stay');
  act(() => useConfigStore.setState({ config: { raw } }));
  expect(field('Request file retention (days)').value).toBe('8');
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
});

it('leaves full settings accessible for an invalid or unavailable YAML snapshot', async () => {
  yaml = '<html>unavailable</html>';
  const { router } = mount();
  await screen.findByText('Load failed');
  expect(screen.queryByLabelText(live)).toBeNull();
  expect(button('Save').disabled).toBe(true);
  click(full);
  await screen.findByText('Config panel');
  expect(router.state.location.search).toBe('?section=config-logging');
});

it('honors startup write protection while keeping the current draft', async () => {
  mount();
  fireEvent.click(await screen.findByLabelText(file));
  click('Save');
  act(() =>
    useStartupStatusStore.setState({
      snapshot: { status: 'initializing', ready: false } as NonNullable<typeof startup.snapshot>,
    })
  );
  expect(screen.queryByText('Confirm Save')).toBeNull();
  expect(field(file).disabled).toBe(true);
  expect(button('Save').disabled).toBe(true);
  act(() => useStartupStatusStore.setState({ snapshot: null }));
  expect(field(file).checked).toBe(true);
  expect(button('Save').disabled).toBe(false);
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
});

it('uses the legacy guarded write and verifies the actual edited values after normalization', async () => {
  etag = undefined;
  useConfigStore.setState({ config: { raw: {} } });
  const { onSaved } = mount(null);
  fireEvent.click(await screen.findByLabelText(live));
  vi.mocked(apiClient.putAtConnection).mockImplementationOnce(async () => {
    yaml = '# server normalized\n' + original;
    return undefined as never;
  });
  click('Save');
  click('Confirm Save');
  await screen.findByText(/server configuration changed/);
  expect(apiClient.putAtConnection).toHaveBeenCalledOnce();
  expect(onSaved).not.toHaveBeenCalled();
  expect(field(live).checked).toBe(true);
});

it('retains an explicit day limit when the server refreshes its size-only policy', async () => {
  const server = () => ({
    ...raw,
    'request-error-log': true,
    'observability-defaults': {
      'request-error-log': false,
      'request-log-retention': { days: 0, 'max-total-size-mb': 1024 },
      'logs-max-total-size-mb': 2048,
      'logs-retention-days': 0,
    },
  });
  useConfigStore.setState({ config: { raw: server() } });
  yaml = 'port: 8317\n';
  mount(undefined, 'files');
  await screen.findByLabelText(policy);
  expect(field(policy).textContent).toBe('Off');
  const days = field('Request file retention (days)');
  expect(days.value).toBe('0');
  expect(button('Save').disabled).toBe(true);
  fireEvent.change(days, { target: { value: '3' } });
  act(() => useConfigStore.setState({ config: { raw: server() } }));
  expect(field('Request file retention (days)').value).toBe('3');
  expect(button('Save').disabled).toBe(false);
});

const customDays = {
  ...raw,
  'observability-defaults': {
    'request-error-log': false,
    'logs-retention-days': 7,
    'request-log-retention': { days: 3 },
  },
};

it.each([true, false])('loads YAML once when /config is late, edited = %s', async (edited) => {
  useConfigStore.setState({ config: null });
  yaml = 'port: 8317\n';
  const { onSaved } = mount(undefined, 'files');
  const label = i18n.t('config_management.visual.sections.system.logs_retention_days');
  await screen.findByLabelText(label);
  if (edited) fireEvent.change(field(label), { target: { value: '42' } });
  await act(async () => useConfigStore.setState({ config: { raw: customDays } }));
  expect(apiClient.requestRawAtConnection).toHaveBeenCalledOnce();
  expect(field(policy).textContent).toBe('Off');
  expect(field('Request file retention (days)').value).toBe('3');
  expect(field(label).value).toBe(edited ? '42' : '7');
  expect(button('Save').disabled).toBe(!edited);
  if (!edited) fireEvent.change(field(label), { target: { value: '0' } });
  click('Save');
  click('Confirm Save');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(parse(yaml)).toEqual({ port: 8317, 'logs-retention-days': edited ? 42 : 0 });
});

it('keeps the last null limit during cache invalidation and requires consent', async () => {
  useConfigStore.setState({ config: { raw: customDays } });
  yaml = [
    'request-log: true',
    'logs-retention-days: null # inherit',
    'request-log-retention: { days: 0 }',
    'usageStatisticsPersistenceEnabled: true # inactive',
    '',
  ].join('\n');
  const originalYaml = yaml;
  const { onSaved } = mount();
  const label = i18n.t('config_management.visual.sections.system.logs_retention_days');
  await screen.findByLabelText(label);
  expect(field(label).value).toBe('7');
  fireEvent.change(field(label), { target: { value: '0' } });
  act(() => useConfigStore.setState({ config: null }));
  expect(field(label).placeholder).toBe('7');
  expect(field('Request file retention (days)').value).toBe('0');
  click('Save');
  expect(button('Confirm Save').disabled).toBe(true);
  fireEvent.click(field('Save all requests without retention limits'));
  click('Confirm Save');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(yaml).toBe(originalYaml.replace('null # inherit', '0 # inherit'));
});
