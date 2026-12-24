import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import i18n from '@/i18n';
import { ConfigPage } from '@/pages/ConfigPage';
import { SearchHost } from '@/features/config/searchNavigation';
import { apiClient } from '@/services/api/client';
import { configApi } from '@/services/api/config';
import { apiKeysApi } from '@/services/api/apiKeys';
import { configFileApi } from '@/services/api/configFile';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';

// Exercise the real form, search, draft reducer and YAML writer without CodeMirror's layout engine.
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
      aria-label="YAML"
      readOnly={!editable}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
vi.mock('@/components/config/DiffModal', () => ({
  DiffModal: ({
    open,
    modified,
    onConfirm,
    onCancel,
  }: {
    open: boolean;
    modified: string;
    onConfirm: () => void;
    onCancel: () => void;
  }) =>
    open ? (
      <div>
        <pre data-testid="pending">{modified}</pre>
        <button onClick={onConfirm}>Confirm YAML</button>
        <button onClick={onCancel}>Cancel YAML</button>
      </div>
    ) : null,
}));

const initial = 'request-retry: 1\nproxy-url: http://old.invalid\n';
const extra = '# future fields\nfuture-field:\n  count: 9007199254740993 # keep precision\n';
let yaml: string;
let tag: string | undefined;
const source = () => screen.getByRole('textbox', { name: 'YAML' }) as HTMLTextAreaElement;
const button = (key: string) => {
  const header = screen.getByRole('region', { name: i18n.t('config_management.title') });
  return within(header).getByRole<HTMLButtonElement>('button', {
    name: i18n.t('config_management.' + key),
  });
};
const edit = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const proxy = () => document.getElementById('config-proxy-url') as HTMLInputElement;
const pending = async () => (await screen.findByTestId('pending')).textContent!;
const location = () => screen.getByTestId('query').textContent;
function Query() {
  return <span data-testid="query">{useLocation().search}</span>;
}

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('en');
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://fixture.invalid' });
  useConfigStore.setState({ config: { raw: {} } });
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.getState().clearAll();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  vi.spyOn(apiClient, 'get').mockResolvedValue({});
  vi.spyOn(apiClient, 'getAtConnection').mockResolvedValue({});
  vi.spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({ raw: {} });
  yaml = initial;
  tag = '"before"';
  vi.spyOn(configFileApi, 'fetchConfigYaml').mockImplementation(
    async (_connection, _signal, onVersion) => {
      onVersion?.(tag);
      return yaml;
    }
  );
  vi.spyOn(configFileApi, 'saveConfigYaml').mockImplementation(async (next) => {
    yaml = next;
  });
  vi.spyOn(configApi, 'getRequestBodyRelease').mockResolvedValue({
    enable: false,
    logOnly: false,
    afterSeconds: 1,
    minBodyBytes: 0,
  });
  vi.spyOn(configApi, 'getRequestBodyAudit').mockResolvedValue({
    enable: false,
    keywords: [],
    keywordsBase64: [],
    caseSensitive: false,
    maxBodyBytes: 0,
    rejectOversize: false,
    error: { statusCode: 400, message: '', type: '', code: '' },
  });
});
afterEach(() => vi.unstubAllGlobals());

async function mount(tab = 'source', section = 'global-network') {
  localStorage.setItem('config-management:tab', tab);
  const host = document.createElement('div');
  const view = render(
    <MemoryRouter initialEntries={['/config?section=' + section]}>
      <SearchHost.Provider value={{ host, routes: [] }}>
        <Query />
        <ConfigPage />
      </SearchHost.Provider>
    </MemoryRouter>
  );
  view.container.appendChild(host);
  await waitFor(() => expect(button('tabs.source').disabled).toBe(false));
  if (tab === 'source') await screen.findByRole('textbox', { name: 'YAML' });
  return view;
}
async function jump(query: string) {
  const input = screen.getByLabelText(i18n.t('console_find.find'));
  fireEvent.focus(input);
  edit(input, query);
  fireEvent.keyDown(input, { key: 'Enter' });
}
test('usage memory limits preserve untouched YAML in source preview, diff and save', async () => {
  useConfigStore.setState({ config: { raw: { 'usage-memory-retention-supported': true } } });
  yaml =
    '# policy\nusage-statistics-memory-max-details: 24 # keep this note\n' +
    'usageStatisticsPersistenceEnabled: false # disk\nlogsRetentionDays: 7 # logs\n' +
    extra;
  const original = yaml;
  await mount('visual', 'config-usage-memory-max-details');
  const limit = () =>
    document.getElementById('config-usage-memory-max-details') as HTMLInputElement;
  expect(limit().value).toBe('24');
  edit(limit(), '2147483648');
  expect(button('save').disabled).toBe(true);
  edit(limit(), '27');
  fireEvent.click(button('tabs.source'));
  await waitFor(() => expect(source().value).toBe(original.replace('24 #', '27 #')));
  fireEvent.click(button('tabs.visual'));
  edit(limit(), '24');
  expect(button('save').disabled).toBe(true);
  edit(limit(), '0');
  await jump('usage-statistics-memory-retention-days');
  const days = document.getElementById('config-usage-memory-retention-days')!;
  edit(days, '6');
  fireEvent.click(button('save'));
  const next = original.replace('24 #', '0 #') + 'usage-statistics-memory-retention-days: 6\n';
  expect(await pending()).toBe(next);
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() =>
    expect(configFileApi.saveConfigYaml).toHaveBeenCalledWith(
      next,
      expect.objectContaining({ previousContent: original })
    )
  );
  await waitFor(() => expect(button('save').disabled).toBe(true));
});

test('jumping from source and saving retains a comment-only change and unknown YAML byte for byte', async () => {
  await mount();
  edit(source(), initial + extra);
  await jump('proxy-url');
  await waitFor(() => expect(location()).toContain('config-proxy-url'));
  expect(button('save').disabled).toBe(false);
  fireEvent.click(button('save'));
  expect(await pending()).toBe(initial + extra);
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() =>
    expect(configFileApi.saveConfigYaml).toHaveBeenCalledWith(
      initial + extra,
      expect.objectContaining({ previousContent: initial, version: expect.any(Object) })
    )
  );
  await waitFor(() => expect(button('tabs.source').disabled).toBe(false));
  fireEvent.click(button('tabs.source'));
  expect(source().value).toBe(initial + extra);
});
test('source, form, preview and another source change keep both edits and precision', async () => {
  await mount();
  edit(source(), initial.replace('retry: 1', 'retry: 7') + extra);
  await jump('proxy-url');
  edit(proxy(), 'http://changed.invalid');
  fireEvent.click(button('tabs.source'));
  expect(source().value).toContain(extra);
  const preview = source().value;
  fireEvent.click(button('tabs.visual'));
  expect(proxy().value).toBe('http://changed.invalid');
  fireEvent.click(button('tabs.source'));
  expect(source().value).toBe(preview);
  edit(source(), preview + '# last change\n');
  fireEvent.click(button('tabs.visual'));
  fireEvent.click(button('save'));
  const text = await pending();
  expect(text).toContain(extra);
  expect(text).toContain('# last change');
  expect(parse(text)).toMatchObject({ 'proxy-url': 'http://changed.invalid', 'request-retry': 7 });
});
test('inspecting source alone does not reset the original form baseline', async () => {
  await mount('visual', 'config-proxy-url');
  edit(proxy(), 'http://changed.invalid');
  fireEvent.click(button('tabs.source'));
  expect(source().value).toContain('http://changed.invalid');
  fireEvent.click(button('tabs.visual'));
  edit(proxy(), 'http://old.invalid');
  expect(button('save').disabled).toBe(true);
});
test('invalid source stays editable after a failed jump and can be saved as soon as repaired', async () => {
  await mount();
  edit(source(), 'broken: [');
  await jump('proxy-url');
  expect(source().value).toBe('broken: [');
  edit(source(), initial + extra);
  expect(button('save').disabled).toBe(false);
  fireEvent.click(button('save'));
  expect(await pending()).toBe(initial + extra);
});
test('a syntax error in the original server file can be repaired in source mode', async () => {
  yaml = 'broken: [';
  await mount();
  edit(source(), initial);
  fireEvent.click(button('save'));
  expect(await pending()).toBe(initial);
});
test.each([true, false])(
  'detects a changed server document before overwriting a source draft, ETag %s',
  async (versioned) => {
    if (!versioned) tag = undefined;
    await mount();
    edit(source(), initial + extra);
    await jump('proxy-url');
    yaml = initial + 'other-editor: true\n';
    if (versioned) tag = '"other"';
    fireEvent.click(button('save'));
    await screen.findByText(i18n.t('config_management.version_conflict'));
    expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
    fireEvent.click(button('tabs.source'));
    expect(source().value).toBe(initial + extra);
  }
);

test('language switches preserve both form and raw drafts without reloading the file', async () => {
  await mount('visual', 'config-proxy-url');
  edit(proxy(), 'http://edited.invalid');
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(proxy().value).toBe('http://edited.invalid');
  fireEvent.click(button('tabs.source'));
  const edited = source().value + extra;
  edit(source(), edited);
  await act(async () => {
    await i18n.changeLanguage('ru');
  });
  expect(source().value).toBe(edited);
  expect(button('save').disabled).toBe(false);
  expect(configFileApi.fetchConfigYaml).toHaveBeenCalledOnce();
  expect(configApi.getRequestBodyAudit).not.toHaveBeenCalled();
  expect(configApi.getRequestBodyRelease).not.toHaveBeenCalled();
});

test('request-body drafts survive language and category switches, and invalid input still blocks saving', async () => {
  localStorage.setItem('config-management:request-body-release-expanded', 'true');
  localStorage.setItem('config-management:request-body-audit-expanded', 'true');
  await mount('visual', 'global-request');
  const release = document.getElementById('request-body-release-after-seconds') as HTMLInputElement;
  const audit = document.getElementById('request-body-audit-max-body-bytes') as HTMLInputElement;
  await waitFor(() => expect(release.value).toBe('1'));
  edit(release, '35');
  edit(audit, '-1');
  await act(async () => {
    await i18n.changeLanguage('zh-TW');
  });
  await jump('proxy-url');
  expect(location()).toContain('config-proxy-url');
  edit(proxy(), 'http://changed.invalid');
  expect(release.value).toBe('35');
  expect(audit.value).toBe('-1');
  fireEvent.click(button('save'));
  await waitFor(() => expect(location()).toContain('request-body-audit'));
  expect(configApi.getRequestBodyAudit).toHaveBeenCalledOnce();
  expect(configApi.getRequestBodyRelease).toHaveBeenCalledOnce();
  expect(configFileApi.fetchConfigYaml).toHaveBeenCalledOnce();
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
  expect(screen.queryByTestId('pending')).toBeNull();
});

test('saving two request panels shares one refresh and preserves the version sequence', async () => {
  localStorage.setItem('config-management:request-body-release-expanded', 'true');
  localStorage.setItem('config-management:request-body-audit-expanded', 'true');
  const writes: [string, string][] = [];
  vi.spyOn(apiClient, 'requestRawAtConnection').mockImplementation(async (_conn, opts) => {
    writes.push([opts.url as string, String(opts.headers?.['If-Match'])]);
    tag = '"' + writes.length + '"';
    return { headers: { etag: tag }, data: { status: 'ok' } } as never;
  });
  vi.mocked(apiClient.getAtConnection).mockImplementation(async (_conn, path) =>
    path === '/request-body-release' ? { 'after-seconds': 35 } : { 'max-body-bytes': 64 }
  );
  await mount('visual', 'global-request');
  const release = document.getElementById('request-body-release-after-seconds') as HTMLInputElement;
  const audit = document.getElementById('request-body-audit-max-body-bytes') as HTMLInputElement;
  await waitFor(() => expect(release.value).toBe('1'));
  await waitFor(() => expect(audit.disabled).toBe(false));
  const fetch = vi.mocked(useConfigStore.getState().fetchConfig);
  fetch.mockClear();
  edit(release, '35');
  edit(audit, '64');
  fireEvent.click(button('save'));
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(writes).toEqual([
    ['/request-body-release', '"before"'],
    ['/request-body-audit', '"1"'],
  ]);
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
  await waitFor(() => expect(button('save').disabled).toBe(true));
  expect(release.value).toBe('35');
  expect(audit.value).toBe('64');
});

test('a missing optional panel never changes the current target or blocks an unrelated save', async () => {
  vi.mocked(configApi.getRequestBodyAudit).mockRejectedValue(
    Object.assign(new Error('old server'), { status: 404 })
  );
  await mount('visual', 'config-proxy-url');
  expect(configApi.getRequestBodyAudit).not.toHaveBeenCalled();
  expect(configApi.getRequestBodyRelease).not.toHaveBeenCalled();
  await jump('request-body-audit');
  await screen.findByText(/old server/);
  await jump('proxy-url');
  edit(proxy(), 'http://changed.invalid');
  fireEvent.click(button('save'));
  expect(await pending()).toContain('http://changed.invalid');
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() => expect(button('save').disabled).toBe(true));
  await waitFor(() => expect(configFileApi.fetchConfigYaml).toHaveBeenCalledTimes(3));
  expect(configFileApi.saveConfigYaml).toHaveBeenCalledOnce();
  expect(location()).toContain('config-proxy-url');
  expect(
    useNotificationStore
      .getState()
      .notifications.some((item) => item.message.includes('old server'))
  ).toBe(false);
});

test('a late failed read from a hidden request panel does not navigate or report a validation issue', async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(configApi.getRequestBodyRelease).mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      })
  );
  await mount('visual', 'global-request');
  await waitFor(() => expect(configApi.getRequestBodyRelease).toHaveBeenCalledOnce());
  await jump('proxy-url');
  await act(async () => {
    reject(new Error('unavailable'));
  });
  expect(location()).toContain('config-proxy-url');
  expect(
    screen.queryByRole('button', {
      name: i18n.t('config_management.visual.validation.validation_blocked'),
    })
  ).toBeNull();
  expect(
    useNotificationStore
      .getState()
      .notifications.some((item) => item.message.includes('unavailable'))
  ).toBe(false);
});

test('the editor reload asks before discarding edits and a canceled confirmation keeps both drafts', async () => {
  await mount();
  edit(source(), initial + extra);
  await jump('proxy-url');
  edit(proxy(), 'http://edited.invalid');
  fireEvent.click(button('reload'));
  const confirmation = useNotificationStore.getState().confirmation;
  expect(confirmation.isOpen).toBe(true);
  expect(confirmation.options?.message).toBe(i18n.t('config_management.reload_confirm_message'));
  act(() => useNotificationStore.getState().hideConfirmation());
  expect(proxy().value).toBe('http://edited.invalid');
  expect(configFileApi.fetchConfigYaml).toHaveBeenCalledOnce();
  fireEvent.click(button('tabs.source'));
  expect(source().value).toContain(extra);
  fireEvent.click(button('reload'));
  await act(async () => {
    await useNotificationStore.getState().confirmation.options?.onConfirm();
  });
  expect(configFileApi.fetchConfigYaml).toHaveBeenCalledTimes(2);
  expect(source().value).toBe(initial);
  expect(button('save').disabled).toBe(true);
});

test('an in-flight save and its version survive a language change', async () => {
  let complete!: () => void;
  vi.mocked(configFileApi.saveConfigYaml).mockImplementationOnce(
    (next) =>
      new Promise<void>((done) => {
        complete = () => {
          yaml = next;
          done();
        };
      })
  );
  await mount();
  edit(source(), initial + extra);
  fireEvent.click(button('save'));
  await pending();
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() => expect(configFileApi.saveConfigYaml).toHaveBeenCalledOnce());
  const opts = vi.mocked(configFileApi.saveConfigYaml).mock.calls[0][1];
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(opts?.signal?.aborted).toBe(false);
  expect(opts?.version?.matchesSnapshot('"before"')).toBe(true);
  expect(configFileApi.fetchConfigYaml).toHaveBeenCalledTimes(2);
  await act(async () => complete());
  expect(source().value).toBe(initial + extra);
  expect(button('save').disabled).toBe(true);
});

test('an unrelated visual edit does not rewrite annotated lists or drop fields in future rule schemas', async () => {
  await mount();
  const annotations = [
    'api-keys:',
    '  - fixture-value # keep key annotation',
    'payload:',
    '  default:',
    '    - models:',
    '        - name: demo',
    '      params:',
    '        verbosity: low',
    '      future-rule-option: 42 # keep rule annotation',
    '',
  ].join('\n');
  edit(source(), initial + annotations);
  await jump('proxy-url');
  edit(proxy(), 'http://changed.invalid');
  fireEvent.click(button('save'));
  const text = await pending();
  expect(text).toContain('# keep key annotation');
  expect(text).toContain('future-rule-option: 42 # keep rule annotation');
  expect(parse(text)['proxy-url']).toBe('http://changed.invalid');
});

test('a comment alone remains a change after moving through global search', async () => {
  await mount();
  const text = initial + '# preserve this note\n';
  edit(source(), text);
  await jump('request-retry');
  fireEvent.click(button('save'));
  expect(await pending()).toBe(text);
});

test('changing connection cancels request panel reads and rejects their stale results', async () => {
  let finish!: (value: Awaited<ReturnType<typeof configApi.getRequestBodyRelease>>) => void;
  vi.mocked(configApi.getRequestBodyRelease).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  localStorage.setItem('config-management:request-body-release-expanded', 'true');
  await mount('visual', 'global-request');
  await waitFor(() => expect(configApi.getRequestBodyRelease).toHaveBeenCalledOnce());
  const signal = vi.mocked(configApi.getRequestBodyRelease).mock.calls[0][0];
  act(() => useAuthStore.setState((s) => ({ connectionGeneration: s.connectionGeneration + 1 })));
  await waitFor(() => expect(configApi.getRequestBodyRelease).toHaveBeenCalledTimes(2));
  expect(signal?.aborted).toBe(true);
  const input = document.getElementById('request-body-release-after-seconds') as HTMLInputElement;
  await waitFor(() => expect(input.value).toBe('1'));
  edit(input, '77');
  await act(async () =>
    finish({ enable: true, logOnly: false, afterSeconds: 123, minBodyBytes: 0 })
  );
  expect(input.value).toBe('77');
  expect(button('save').disabled).toBe(false);
});

test('legacy server refuses overlapping visual edits and keeps the unsaved priority', async () => {
  tag = undefined;
  yaml =
    'routing:\n  priority-overrides:\n    - priority: 5\n      service-tier-policy: force-fast\n';
  await mount('visual', 'config-routing-priority-overrides&priority=5');
  const field = await waitFor(() => {
    const el = document.getElementById('rule-5-priority');
    expect(el).toBeTruthy();
    return el!;
  });
  edit(field, '6');
  yaml += '    - priority: 3\n      per-auth-concurrency: 7\n';
  fireEvent.click(button('save'));
  await screen.findByText(i18n.t('config_management.version_conflict'));
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
  expect((field as HTMLInputElement).value).toBe('6');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('config_diff_privacy.compare') }));
  const comparison = await pending();
  expect(comparison).toContain('priority: 6');
  expect(comparison).not.toContain('priority: 3');
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
});

test('legacy server keeps other fields and verifies the raw pre-diff snapshot on save', async () => {
  tag = undefined;
  await mount('visual', 'config-proxy-url');
  edit(proxy(), 'http://changed.invalid');
  yaml += 'extra-number: 9007199254740993\n';
  const expected = yaml;
  fireEvent.click(button('save'));
  const form = await pending();
  expect(form).toContain('extra-number: 9007199254740993');
  fireEvent.click(screen.getByRole('button', { name: 'Confirm YAML' }));
  await waitFor(() =>
    expect(configFileApi.saveConfigYaml).toHaveBeenCalledWith(
      form,
      expect.objectContaining({ expectedContent: expected })
    )
  );
});

async function mountKeySettings() {
  const key = 'local-key-example';
  const data = (n: number) =>
    initial +
    extra +
    'api-keys: [local-key-example]\napi-key-groups:\n  - api-key: local-key-example\n    concurrency-limit: ' +
    n +
    '\n';
  yaml = data(4);
  let concurrency = 4;
  vi.spyOn(apiKeysApi, 'getAccessSnapshot').mockImplementation(async () => ({
    keys: [key],
    groups: [{ apiKey: key, providers: ['codex'], concurrencyLimit: concurrency }],
    availablePriorities: [5],
    admissionSupported: true,
  }));
  const patch = vi
    .spyOn(apiClient, 'requestRawAtConnection')
    .mockImplementation(async (_conn, opts) => {
      concurrency = opts.data['concurrency-limit'];
      yaml = data(concurrency);
      tag = '"group"';
      return { headers: { etag: tag }, data: { status: 'ok' } } as never;
    });
  await mount('visual', 'config-api-keys');
  const open = async () => {
    const action = await screen.findByRole('button', { name: /^Limits:/ });
    if (action.getAttribute('aria-expanded') === 'false') fireEvent.click(action);
    return (await screen.findByRole('spinbutton', {
      name: i18n.t('traffic.concurrency_limit'),
    })) as HTMLInputElement;
  };
  const save = () =>
    fireEvent.click(screen.getByRole('button', { name: i18n.t('traffic.save_limits') }));
  const field = await open();
  await waitFor(() => expect(field.value).toBe('4'));
  return { patch, open, save, field };
}

test('a local key limit survives switching settings, inspecting source and canceling a reload', async () => {
  const { field, open, patch } = await mountKeySettings();
  edit(field, '13');
  expect(button('save').disabled).toBe(true);
  await jump('proxy-url');
  await waitFor(() => expect(proxy()).toBeTruthy());
  fireEvent.click(button('tabs.source'));
  expect(source().value).toContain('concurrency-limit: 4');
  fireEvent.click(button('reload'));
  expect(useNotificationStore.getState().confirmation.isOpen).toBe(true);
  act(() => useNotificationStore.getState().hideConfirmation());
  await jump('api-keys');
  expect((await open()).value).toBe('13');
  fireEvent.click(button('reload'));
  await act(async () => {
    await useNotificationStore.getState().confirmation.options?.onConfirm();
  });
  expect((await open()).value).toBe('4');
  expect(patch).not.toHaveBeenCalled();
});

test('a key patch uses the current version and keeps a separate form edit for the next save', async () => {
  const { field, open, save, patch } = await mountKeySettings();
  edit(field, '13');
  await jump('proxy-url');
  await waitFor(() => expect(proxy()).toBeTruthy());
  edit(proxy(), 'https://draft.invalid');
  await jump('api-keys');
  expect((await open()).value).toBe('13');
  save();
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  expect(patch.mock.calls[0][1]).toMatchObject({
    method: 'PATCH',
    url: '/api-key-groups',
    headers: { 'If-Match': '"before"' },
    data: { 'concurrency-limit': 13, 'rpm-limit': 0, 'api-key': 'local-key-example' },
  });
  await waitFor(() => expect(button('save').disabled).toBe(false));
  expect(useConfigStore.getState().config).not.toBeNull();
  fireEvent.click(button('save'));
  const text = await pending();
  expect(parse(text)['api-key-groups'][0]['concurrency-limit']).toBe(13);
  expect(parse(text)['proxy-url']).toBe('https://draft.invalid');
  expect(text).toContain('9007199254740993');
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
});

test('a stale key edit cannot overwrite another window or discard the local limit', async () => {
  const { field, patch, save } = await mountKeySettings();
  patch.mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 412 }));
  edit(field, '13');
  save();
  await waitFor(() =>
    expect(
      screen.getAllByText(i18n.t('config_management.version_conflict')).length
    ).toBeGreaterThan(0)
  );
  expect(field.value).toBe('13');
  expect(patch).toHaveBeenCalledTimes(1);
  expect(yaml).toContain('concurrency-limit: 4');
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
});

test('a changed revision after a successful PATCH cannot become the next save baseline', async () => {
  const { field, patch, save } = await mountKeySettings();
  patch.mockImplementationOnce(async () => {
    tag = '"other"';
    return { headers: { etag: '"group"' }, data: {} } as never;
  });
  edit(field, '14');
  save();
  await screen.findByText(i18n.t('config_management.version_conflict'));
  expect(patch).toHaveBeenCalledTimes(1);
  expect(button('save').disabled).toBe(true);
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
});

test('an unversioned key edit rechecks the document before any request that can write', async () => {
  tag = undefined;
  const { field, save } = await mountKeySettings();
  const patch = vi.spyOn(apiClient, 'patchAtConnection');
  edit(field, '7');
  yaml += '# external change\n';
  save();
  await waitFor(() =>
    expect(
      screen.getAllByText(i18n.t('config_management.version_conflict')).length
    ).toBeGreaterThan(0)
  );
  expect(patch).not.toHaveBeenCalled();
  expect(field.value).toBe('7');
});

test('raw draft changes are kept out of an independent key patch', async () => {
  const { open, save, patch } = await mountKeySettings();
  fireEvent.click(button('tabs.source'));
  edit(source(), yaml + '# local draft\n');
  await jump('api-keys');
  const field = await open();
  edit(field, '15');
  save();
  await screen.findByText(i18n.t('key_workspace.source_first'));
  expect(patch).not.toHaveBeenCalled();
  expect(field.value).toBe('15');
  fireEvent.click(button('tabs.source'));
  expect(source().value).toContain('# local draft');
});

test('a concurrent change to a dirty field during a legacy key patch cannot be silently accepted', async () => {
  tag = undefined;
  const { field, open, save } = await mountKeySettings();
  const update = vi.spyOn(apiClient, 'patchAtConnection').mockImplementation(async () => {
    yaml = yaml
      .replace('http://old.invalid', 'http://remote.invalid')
      .replace('concurrency-limit: 4', 'concurrency-limit: 13');
    return {};
  });
  edit(field, '13');
  await jump('proxy-url');
  await waitFor(() => expect(proxy()).toBeTruthy());
  edit(proxy(), 'https://mine.invalid');
  await jump('api-keys');
  expect((await open()).value).toBe('13');
  save();
  await screen.findByText(i18n.t('config_management.version_conflict'));
  expect(update).toHaveBeenCalledTimes(1);
  expect(button('save').disabled).toBe(true);
  await jump('proxy-url');
  await waitFor(() => expect(proxy().value).toBe('https://mine.invalid'));
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
});

test('each standalone key edit updates its row without a second list download', async () => {
  const { field, save, patch, open } = await mountKeySettings();
  const before = vi.mocked(apiKeysApi.getAccessSnapshot).mock.calls.length;
  edit(field, '13');
  save();
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.queryByText(i18n.t('key_workspace.pending', { count: 1 }))).toBeNull()
  );
  expect((await open()).value).toBe('13');
  expect(apiKeysApi.getAccessSnapshot).toHaveBeenCalledTimes(before);
  fireEvent.click(button('tabs.source'));
  expect(source().value).toContain('concurrency-limit: 13');
  expect(source().value).toContain('9007199254740993');
});

test('a legacy save round-trips inactive priority fields and a concurrent extension-only edit', async () => {
  tag = undefined;
  yaml = `routing:
  priority-overrides:
    - priority: 8
      strategy: random
      fill-first-range: 0 # keep
      queue: { enabled: false, max-waiting: 0 }
      per-auth-concurrency: 0
      max-retry-credentials: 3
      future: 7
      subscription-overrides:
        - providers: [ codex ]
          per-auth-concurrency: 0
          extra: false
    - priority: 1
      max-retry-credentials: 2
`;
  vi.mocked(configFileApi.saveConfigYaml).mockRestore();
  const put = vi.spyOn(apiClient, 'putAtConnection').mockImplementation(async (_, path, body) => {
    expect(path).toBe('/config.yaml');
    yaml = String(body);
    return { status: 'ok' };
  });
  await mount('visual', 'config-routing-priority-overrides&priority=8');
  expect(document.getElementById('rule-8-concurrency')).toBeNull();
  edit(document.getElementById('rule-8-max-retry-credentials')!, '0');
  yaml = yaml.replace('future: 7', 'future: 9007199254740993');
  const expected = yaml.replace('credentials: 3', 'credentials: 0');
  fireEvent.click(button('save'));
  expect(await pending()).toBe(expected);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm YAML' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(button('tabs.source').disabled).toBe(false));
  fireEvent.click(button('tabs.source'));
  expect(yaml).toBe(expected);
  await waitFor(() => expect(source().value).toBe(expected));
});

test('switching strategy cannot bypass a bad priority range or discard the rule in source', async () => {
  yaml =
    'routing:\n  priority-overrides:\n    - priority: 3\n      strategy: fill-first\n      keep: false\n';
  await mount('visual', 'config-routing-priority-overrides&priority=3&field=fill-first-range');
  edit(document.getElementById('rule-3-fill-first-range')!, '0');
  fireEvent.click(document.getElementById('rule-3-strategy')!);
  fireEvent.click(
    screen.getByRole('option', {
      name: i18n.t('config_management.visual.sections.network.strategy_random'),
    })
  );
  expect(button('save').disabled).toBe(true);
  fireEvent.click(button('tabs.source'));
  const draft = parse(await waitFor(() => source().value));
  expect(draft.routing['priority-overrides']).toEqual([
    { priority: 3, strategy: 'random', 'fill-first-range': 0, keep: false },
  ]);
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
});

test('searches, previews, cancels, saves and reloads a cooldown override without touching other policies', async () => {
  const raw = { 'media-settings-supported': true };
  useConfigStore.setState({ config: { raw } });
  vi.mocked(useConfigStore.getState().fetchConfig).mockImplementation(async () => {
    useConfigStore.setState({ config: { raw } });
    return { raw };
  });
  yaml = initial + 'routing:\n  cooldown:\n    status-code: 0\n    future: 5 # keep\n' + extra;
  const original = yaml;
  await mount();
  await jump('routing.cooldown.status-code');
  const status = () => document.getElementById('config-cooldown-status-code') as HTMLInputElement;
  await waitFor(() => expect(document.activeElement).toBe(status()));
  expect(status().value).toBe('');
  edit(status(), '399');
  expect(button('save').disabled).toBe(true);
  edit(status(), '429');
  fireEvent.click(button('save'));
  const overridden = original.replace('status-code: 0', 'status-code: 429');
  expect(await pending()).toBe(overridden);
  fireEvent.click(screen.getByText('Cancel YAML'));
  expect(configFileApi.saveConfigYaml).not.toHaveBeenCalled();
  expect(status().value).toBe('429');
  edit(status(), '0');
  expect(status().value).toBe('');
  expect(button('save').disabled).toBe(true);
  edit(status(), '429');
  fireEvent.click(button('save'));
  await pending();
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() => expect(yaml).toBe(overridden));
  await waitFor(() => expect(button('tabs.source').disabled).toBe(false));
  expect(status().value).toBe('429');
  expect(button('save').disabled).toBe(true);
  fireEvent.click(button('tabs.source'));
  const manual = overridden.replace('status-code: 429', 'status-code: 503');
  edit(source(), manual);
  fireEvent.click(button('tabs.visual'));
  expect(status().value).toBe('503');
  fireEvent.click(button('save'));
  expect(await pending()).toBe(manual);
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() => expect(yaml).toBe(manual));
  await waitFor(() => expect(button('tabs.source').disabled).toBe(false));
  expect(status().value).toBe('503');
  edit(status(), '');
  fireEvent.click(button('save'));
  expect(await pending()).toBe(manual.replace('    status-code: 503\n', ''));
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() => expect(configFileApi.saveConfigYaml).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(button('tabs.source').disabled).toBe(false));
  expect(status().value).toBe('');
  expect(button('save').disabled).toBe(true);
});

test('a legacy server keeps existing cooldown settings when support disappears during editing', async () => {
  tag = undefined;
  useConfigStore.setState({ config: { raw: { 'media-settings-supported': true } } });
  yaml = initial + 'routing:\n  cooldown:\n    status-code: 503\n    other: keep\n';
  await mount('visual', 'config-cooldown-status-code');
  const field = document.getElementById('config-cooldown-status-code')!;
  edit(field, '');
  act(() => useConfigStore.setState({ config: { raw: {} } }));
  expect(document.getElementById('config-cooldown-status-code')).toBeNull();
  expect(button('save').disabled).toBe(true);
  edit(document.getElementById('config-request-retry')!, '3');
  yaml += extra;
  const latest = yaml;
  fireEvent.click(button('save'));
  expect(await pending()).toBe(latest.replace('request-retry: 1', 'request-retry: 3'));
  fireEvent.click(screen.getByText('Confirm YAML'));
  await waitFor(() =>
    expect(configFileApi.saveConfigYaml).toHaveBeenCalledWith(
      latest.replace('request-retry: 1', 'request-retry: 3'),
      expect.objectContaining({ expectedContent: latest, previousContent: latest })
    )
  );
});
