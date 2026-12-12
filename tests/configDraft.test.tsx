import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import i18n from '@/i18n';
import { ConfigPage } from '@/pages/ConfigPage';
import { SearchHost } from '@/features/config/searchNavigation';
import { apiClient } from '@/services/api/client';
import { configApi } from '@/services/api/config';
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
  }: {
    open: boolean;
    modified: string;
    onConfirm: () => void;
  }) =>
    open ? (
      <div>
        <pre data-testid="pending">{modified}</pre>
        <button onClick={onConfirm}>Confirm YAML</button>
      </div>
    ) : null,
}));

const initial = 'request-retry: 1\nproxy-url: http://old.invalid\n';
const extra = '# future fields\nfuture-field:\n  count: 9007199254740993 # keep precision\n';
let yaml: string;
let tag: string | undefined;
const source = () => screen.getByRole('textbox', { name: 'YAML' }) as HTMLTextAreaElement;
const button = (key: string) =>
  screen.getByRole('button', {
    name: i18n.t('config_management.' + key),
    exact: true,
  }) as HTMLButtonElement;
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
