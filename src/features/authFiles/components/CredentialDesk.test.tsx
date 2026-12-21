import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import i18n from '@/i18n';
import { CODEX_CONFIG } from '@/components/quota/quotaConfigs';
import { AuthFilesPage } from '@/pages/AuthFilesPage';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { authFilesApi } from '@/services/api/authFiles';
import { oauthApi } from '@/services/api/oauth';
import { apiClient } from '@/services/api/client';
import {
  useAuthStore,
  useConfigStore,
  useFrontendFeatureStore,
  useNotificationStore,
  useQuotaStore,
  useUsageStatsStore,
} from '@/stores';
import type { AuthFileItem } from '@/types';

vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => ({ apiBase: 'fixture' }),
    getAtConnection: vi.fn(),
    postAtConnection: vi.fn(),
    get: vi.fn(),
    setConfig: vi.fn(),
  },
}));

const oauth: AuthFileItem = {
  name: 'desk.json',
  type: 'codex',
  auth_index: 'idx-a',
  priority: 5,
  can_convert_to_agent_identity: true,
  fill_order: { record_id: 'r1', joined_sequence: '1', position: '1' },
};
const api: AuthFileItem = {
  name: 'api:config-2',
  display_name: 'Build API',
  type: 'claude',
  auth_index: 'idx-b',
  config_ref: { id: 'config-2', kind: 'claude', revision: 'v1' },
  disabled: true,
  fill_order: { record_id: 'r2', joined_sequence: '2', position: '2' },
};
const web: AuthFileItem = { name: 'web.json', type: 'chatgpt-web', last_error_status_code: 429 };
const agent: AuthFileItem = {
  name: 'agent.json',
  type: 'codex',
  can_convert_to_oauth: true,
  auth_mode: 'agentIdentity',
};
const raw = {
  'api-credential-management-supported': true,
  'session-affinity-rebind-supported': true,
  'credential-recovery-supported': true,
  'fill-order-supported': true,
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const menuItem = (name: string) => screen.getByRole('menuitem', { name });
const openMenu = (name: string) => fireEvent.click(button(name));
const t = (key: string, values?: Record<string, unknown>) => i18n.t(key, values);

function mount(search = '') {
  return render(
    <MemoryRouter initialEntries={['/auth-files' + search]}>
      <AuthFilesPage />
    </MemoryRouter>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  localStorage.clear();
  sessionStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected' });
  useConfigStore.setState({ config: { raw } });
  useFrontendFeatureStore.setState({ visibility: { codexAgentIdentityConversion: true } });
  useNotificationStore.setState({
    notifications: [],
    confirmation: { isOpen: false, isLoading: false, options: null },
  });
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(useUsageStatsStore.getState(), 'loadUsageAuths').mockResolvedValue([]);
  vi.spyOn(authFilesApi, 'getOauthExcludedModels').mockResolvedValue({});
  vi.spyOn(authFilesApi, 'getOauthModelAlias').mockResolvedValue({});
  vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus').mockRejectedValue({ status: 404 });
  vi.spyOn(authFilesApi, 'listPaged').mockResolvedValue({ files: [oauth, api, web, agent] });
  vi.mocked(apiClient.getAtConnection).mockResolvedValue({ items: [], enabled: true, total: 0 });
  vi.mocked(apiClient.postAtConnection).mockResolvedValue({
    items: [{ id: 'idx-a', active: 3, concurrency_limit: 8, rpm_60s: 27 }],
  });
});

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('credential desk', () => {
  it('updates the remaining quota and both inspectors from traffic without fetching the list again', async () => {
    const observed_at = new Date().toISOString();
    const initial = {
      source: 'http' as const,
      observed_at,
      signals: {
        'x-codex-secondary-window-minutes': '10080',
        'x-codex-secondary-used-percent': '1',
      },
    };
    const files: AuthFileItem[] = [
      {
        ...oauth,
        quota_observation_enabled: true,
        quota_observation_version: 'A/1',
        quota_observation: initial,
      },
      {
        ...api,
        type: 'codex',
        config_ref: { ...api.config_ref!, kind: 'codex' },
        quota_observation_enabled: true,
        quota_observation_version: 'B/0',
      },
    ];
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files });
    const poll = vi.mocked(apiClient.postAtConnection);
    poll.mockResolvedValueOnce({
      items: [
        { id: 'idx-a', quota_unchanged: true },
        { id: 'idx-b', quota_unchanged: true },
      ],
    });
    mount();
    await screen.findByText('99%');
    await waitFor(() => expect(poll).toHaveBeenCalled());
    expect(poll.mock.calls[0][2]).toEqual({
      ids: expect.arrayContaining(['idx-a', 'idx-b']),
      quota_versions: { 'idx-a': 'A/1', 'idx-b': 'B/0' },
    });
    const before = vi.mocked(authFilesApi.listPaged).mock.calls.length;
    const next = (id: string, version: string, used: number) => ({
      id,
      rpm_60s: 8,
      quota_observation_enabled: true,
      quota_observation_version: version,
      quota_observation: {
        observed_at,
        source: 'websocket',
        signals: {},
        pools: [
          {
            id: 'codex',
            source: 'websocket',
            observed_at,
            signals: {
              'X-Codex-Secondary-Window-Minutes': '10080',
              'X-Codex-Secondary-Used-Percent': String(used),
            },
          },
        ],
      },
    });
    poll.mockResolvedValue({ items: [next('idx-b', 'B/1', 100), next('idx-a', 'A/2', 27)] });
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByText('73%')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.queryByText('99%')).toBeNull();
    expect(authFilesApi.listPaged).toHaveBeenCalledTimes(before);
    expect(files[0].quota_observation).toBe(initial);
    expect(files[1].quota_observation).toBeUndefined();
    fireEvent.click(button(/desk\.json/));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('73');
    fireEvent.click(button(/Build API/));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    poll.mockResolvedValue({
      items: [{ id: 'idx-a', quota_unchanged: true }, next('idx-b', 'B/2', 11)],
    });
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('89');
    expect(screen.getByText('73%')).toBeTruthy();
    expect(screen.getByText('89%')).toBeTruthy();
    expect(authFilesApi.listPaged).toHaveBeenCalledTimes(before);
    expect(poll.mock.calls.every(([, path]) => path === '/auth-files/traffic')).toBe(true);
  });

  it('does not request live quota for ambiguous rows or merge an unrelated balance', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        { ...oauth, quota_observation_version: 'A/1' },
        { ...oauth, name: 'copy.json', fill_order: undefined, quota_observation_version: 'B/1' },
      ],
    });
    const poll = vi.mocked(apiClient.postAtConnection);
    mount();
    await screen.findByRole('button', { name: /copy\.json/ });
    await waitFor(() => expect(poll).toHaveBeenCalled());
    expect(poll.mock.calls[0][2]).toEqual({ ids: ['idx-a'] });
  });

  it('uses the same switch and quota snapshot across list, cards and compact mode', async () => {
    const file = {
      ...oauth,
      quota_observation: {
        source: 'http' as const,
        observed_at: new Date().toISOString(),
        signals: {
          'x-codex-primary-used-percent': '14',
          'x-codex-primary-window-minutes': '300',
          'x-codex-secondary-used-percent': '100',
          'x-codex-secondary-window-minutes': '10080',
        },
      },
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [file, api] });
    const status = vi.spyOn(authFilesApi, 'setStatus');
    const save = vi.spyOn(providerCredentialsApi, 'save');
    mount();
    const control = () =>
      screen.getByRole('switch', { name: t('credential_desk.enable', { name: file.name }) });
    await screen.findByRole('button', { name: /desk\.json/ });
    for (const view of ['list', 'regular', 'compact']) {
      fireEvent.click(button(t('credential_desk.' + view)));
      const row = within(control().closest('li')!);
      expect(control().getAttribute('aria-checked')).toBe('true');
      expect(row.getByText('86%')).toBeTruthy();
      expect(row.getByText('0%')).toBeTruthy();
      expect(row.getByText('5h')).toBeTruthy();
      expect(row.getByText('7d')).toBeTruthy();
      expect(screen.getByTitle(t('credential_desk.no_quota'))).toBeTruthy();
      expect(screen.queryByTitle(t('auth_files.download_button'))).toBeNull();
      if (view === 'list') continue;
      const more = row.getByRole('button', {
        name: t('credential_desk.details_for', { name: file.name }),
      });
      fireEvent.click(more);
      const details = screen.getByRole('region', { name: file.name });
      expect(within(details).getByTitle(t('auth_files.download_button'))).toBeTruthy();
      expect(
        within(details).queryByText(t('auth_files.status_toggle_label'), {
          selector: 'span[class*=statusToggleLabel]',
        })
      ).toBeNull();
      expect(details).toBe(document.activeElement);
      fireEvent.keyDown(details, { key: 'Escape' });
      expect(document.activeElement).toBe(more);
      expect(screen.queryByRole('region', { name: file.name })).toBeNull();
    }
    expect(status).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(useQuotaStore.getState().codexQuota[oauth.name]).toBeUndefined();
  });

  it('invalidates a reset confirmation and blocks redemption while status is being reconciled', async () => {
    const file = { ...oauth, chatgpt_account_id: 'synthetic' };
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const list = vi
      .mocked(authFilesApi.listPaged)
      .mockResolvedValueOnce({ files: [file] })
      .mockImplementationOnce(async () => {
        await pending;
        return { files: [{ ...file, disabled: true }] };
      });
    vi.spyOn(authFilesApi, 'setStatus').mockResolvedValue({ status: 'ok', disabled: true });
    const reset = vi
      .spyOn(CODEX_CONFIG, 'resetQuota')
      .mockRejectedValue(new Error('unexpected reset'));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /desk\.json/, expanded: false }));
    act(() => {
      useQuotaStore.getState().setCodexQuota({
        [file.name]: {
          status: 'success',
          windows: [],
          resetCreditsAvailableCount: 1,
          resetCredits: [
            { id: 'credit', status: 'available', grantedAt: '', expiresAt: '2099-01-01T00:00:00Z' },
          ],
        },
      });
    });
    const redeem = () =>
      screen.getByRole<HTMLButtonElement>('button', {
        name: t('codex_quota.use_reset_credit_button'),
      });
    fireEvent.click(redeem());
    const confirm = useNotificationStore.getState().confirmation.options?.onConfirm;
    expect(confirm).toBeTypeOf('function');
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(redeem().disabled).toBe(true);
    expect(useNotificationStore.getState().confirmation.options?.onConfirm).not.toBe(confirm);
    await act(async () => {
      await confirm?.();
      finish();
    });
    expect(reset).not.toHaveBeenCalled();
    expect(redeem().disabled).toBe(true);
    act(() => useQuotaStore.getState().clearQuotaCache());
  });

  it('keeps toggles independent from selection and expansion and rolls back failed changes', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const status = vi.spyOn(authFilesApi, 'setStatus').mockImplementation(async () => {
      await pending;
      throw new Error('failed to change status');
    });
    const save = vi.spyOn(providerCredentialsApi, 'save').mockImplementation(async () => {
      vi.mocked(authFilesApi.listPaged).mockResolvedValue({
        files: [oauth, { ...api, disabled: false }],
      });
      return {};
    });
    mount();
    const toggle = (await screen.findByRole('switch', {
      name: t('credential_desk.enable', { name: oauth.name }),
    })) as HTMLButtonElement;
    fireEvent.click(toggle);
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute('aria-busy')).toBe('true');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(status).toHaveBeenCalledExactlyOnceWith(oauth.name, true);
    await act(async () => finish());
    await waitFor(() => expect(toggle.disabled).toBe(false));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(button(/desk\.json/).getAttribute('aria-expanded')).toBe('false');
    expect(
      (
        screen.getByRole('checkbox', {
          name: t('credential_desk.select', { name: oauth.name }),
        }) as HTMLInputElement
      ).checked
    ).toBe(false);
    fireEvent.click(button(t('credential_desk.regular')));
    const channel = () =>
      screen.getByRole('switch', {
        name: t('credential_desk.enable', { name: api.display_name }),
      }) as HTMLButtonElement;
    expect(channel().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(channel());
    await waitFor(() => expect(channel().disabled).toBe(false));
    expect(channel().getAttribute('aria-checked')).toBe('true');
    expect(save).toHaveBeenCalledExactlyOnceWith(
      { ...api.config_ref, values: {} },
      { disabled: false }
    );
    expect(screen.queryByRole('region', { name: api.display_name })).toBeNull();
  });

  it('does not offer mutation on read-only, retained, retired or unidentified rows', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        { ...oauth, name: 'retained.json', retained_for_dependents: true },
        { ...oauth, name: 'virtual.json', runtimeOnly: true },
        { ...oauth, name: 'retired.json', retired: true },
        { ...api, name: 'api:readonly', capabilities: { edit: false } },
        { ...api, name: 'api:missing', config_ref: undefined, entry_kind: 'api' },
        { ...api, name: 'api:old', config_ref: { ...api.config_ref!, revision: '' } },
      ],
    });
    mount();
    await screen.findByRole('button', { name: /retained\.json/ });
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(button(t('credential_desk.regular')));
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('keeps filtered rows in place until a status change is acknowledged', async () => {
    localStorage.setItem('authFilesPage.uiState', JSON.stringify({ enabledOnly: true }));
    const first = { ...oauth, name: 'a.json' };
    const second = { ...oauth, name: 'b.json', auth_index: 'idx-b' };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [first, second] });
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const update = vi.spyOn(authFilesApi, 'setStatus').mockImplementation(async () => {
      await pending;
      vi.mocked(authFilesApi.listPaged).mockResolvedValue({
        files: [{ ...first, disabled: true }, second],
      });
      return { status: 'ok', disabled: true };
    });
    mount();
    const toggle = await screen.findByRole('switch', {
      name: t('credential_desk.enable', { name: 'a.json' }),
    });
    fireEvent.click(toggle);
    expect(screen.getAllByRole('switch')[0]).toBe(toggle);
    fireEvent.click(screen.getAllByRole('switch')[0]);
    expect(update).toHaveBeenCalledExactlyOnceWith('a.json', true);
    await act(async () => finish());
    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(1));
    expect(
      screen.getByRole('switch', { name: t('credential_desk.enable', { name: 'b.json' }) })
    ).toBeTruthy();
  });

  it('keeps same-name channels distinct without exposing long IDs even when their tails match', async () => {
    const rows = ['aa0012345678', 'bb0012345678'].map((id) => ({
      ...api,
      name: 'api:' + id,
      auth_index: id,
      display_name: 'codex-apikey',
      config_ref: { ...api.config_ref!, id },
    }));
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: rows });
    mount();
    await screen.findAllByRole('switch');
    for (const view of ['regular', 'compact', 'list']) {
      fireEvent.click(button(t('credential_desk.' + view)));
      for (const item of rows) {
        const hint = item.auth_index.slice(0, 4) + '…5678';
        const name = item.display_name + ' · ' + hint;
        const toggle = screen.getByRole('switch', { name: t('credential_desk.enable', { name }) });
        const li = within(toggle.closest('li')!);
        expect(li.getByText(hint)).toBeTruthy();
        expect(toggle.closest('li')?.textContent).not.toContain(item.auth_index);
        expect(
          li.getByRole('checkbox', { name: t('credential_desk.select', { name }) })
        ).toBeTruthy();
      }
    }
  });

  it('shows the file, channel and test alias while keeping full indexes in titles', async () => {
    const fileIndex = '00479a7812ab1234';
    const channelIndex = '140abc7812ab1234';
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        { ...oauth, auth_index: fileIndex, routing_alias: 'desk-test' },
        { ...api, auth_index: channelIndex, api_key_mask: '••••1234' },
      ],
    });
    mount();
    const file = await screen.findByRole('button', { name: /desk\.json/ });
    expect(screen.getByTitle('Build API · ' + channelIndex)).toBeTruthy();
    fireEvent.click(file);
    const target = screen.getByTitle(t('credential_target.title'));
    expect(target.textContent).toContain(t('credential_target.title'));
    expect(target.textContent).toContain('desk-test');
    expect(document.body.textContent).not.toContain(fileIndex);
    expect(document.body.textContent).not.toContain(channelIndex);
    expect(screen.getAllByTitle('desk.json · ' + fileIndex).length).toBeGreaterThan(0);
  });

  it('shows management disablement without an error and respects a disabled parent', async () => {
    const child = {
      ...api,
      config_ref: {
        ...api.config_ref!,
        kind: 'openai' as const,
        parent_id: 'main',
        parent_disabled: true,
      },
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        child,
        {
          ...oauth,
          disabled: true,
          status: 'disabled',
          status_message: 'disabled via management API',
        },
      ],
    });
    const save = vi.spyOn(providerCredentialsApi, 'save');
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(button(t('credential_desk.regular')));
    expect(screen.getByText(t('credential_desk.parent_disabled'))).toBeTruthy();
    const disabledFile = within(
      screen
        .getByRole('switch', { name: t('credential_desk.enable', { name: oauth.name }) })
        .closest('li')!
    );
    expect(disabledFile.getByText(t('auth_files.health_status_disabled'))).toBeTruthy();
    expect(screen.queryByText(t('credential_desk.problem'))).toBeNull();
    const toggle = screen.getByRole('switch', {
      name: t('credential_desk.enable', { name: child.display_name }),
    }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    fireEvent.click(toggle);
    expect(save).not.toHaveBeenCalled();
  });

  it('checks the parent on demand when an older channel summary lacks effective state', async () => {
    const child = {
      ...api,
      config_ref: { ...api.config_ref!, kind: 'openai' as const, parent_id: 'main' },
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [child] });
    const save = vi.spyOn(providerCredentialsApi, 'save');
    const get = vi
      .spyOn(providerCredentialsApi, 'get')
      .mockResolvedValue({ ...child.config_ref, parent: { disabled: true }, values: {} });
    mount();
    const toggle = await screen.findByRole('switch');
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-busy')).toBe('false'));
    expect(get).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  it('keeps a legacy API row read-only when channel management is unavailable', async () => {
    useConfigStore.setState({ config: { raw: {} } });
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [{ ...api, runtime_only: true }],
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Build API/ }));
    const detail = within(screen.getByRole('region', { name: 'Build API' }));
    expect(detail.queryByRole('button', { name: t('api_credentials.edit') })).toBeNull();
    expect(detail.queryByRole('button', { name: t('common.delete') })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('offers capture in expanded details only for a public index', async ({ onTestFinished }) => {
    const { isAuthenticated, serverIdMismatch } = useAuthStore.getState();
    onTestFinished(() => {
      useAuthStore.setState({ isAuthenticated, serverIdMismatch });
    });
    const supported = { ...raw, 'request-capture-supported': true };
    useAuthStore.setState({ isAuthenticated: true, serverIdMismatch: false });
    useConfigStore.setState({ config: { raw: supported } });
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        { ...oauth, email: 'private@example.invalid' },
        { ...api, auth_index: undefined, authIndex: '0098', api_key_mask: 'masked' },
        { ...web, id: 'internal-id', credential_uid: 'private-reference' },
        {
          ...api,
          name: 'api:config-3',
          display_name: 'Unindexed channel',
          config_ref: { id: 'config-3', kind: 'claude', revision: 'v1' },
          auth_index: undefined,
          api_key_mask: 'masked',
        },
      ],
    });
    const capture = () => screen.queryByRole('link', { name: t('request_log_links.capture') });
    mount();
    const file = await screen.findByRole('button', { name: /desk\.json/ });
    expect(capture()).toBeNull();
    fireEvent.click(file);
    expect(capture()?.getAttribute('href')).toBe('/logs?tab=capture&auth_index=idx-a');
    fireEvent.click(button(/Build API/));
    expect(capture()?.getAttribute('href')).toBe('/logs?tab=capture&auth_index=0098');
    act(() => useConfigStore.setState({ config: { raw } }));
    expect(capture()).toBeNull();
    act(() => useConfigStore.setState({ config: { raw: supported } }));
    fireEvent.click(button(/web\.json/));
    expect(capture()).toBeNull();
    fireEvent.click(button(/Unindexed channel/));
    expect(screen.getByRole('region', { name: 'Unindexed channel' })).toBeTruthy();
    expect(capture()).toBeNull();
  });

  it('opens only one full card at a time, independently from selection', async () => {
    mount();
    const row = await screen.findByRole('button', { name: /desk\.json/ });
    await waitFor(() => expect(row.textContent).toContain('3 / 8'));
    expect(row.textContent).toContain('27');
    expect(button(/web\.json/).textContent).toContain('HTTP 429');
    expect(screen.queryByTitle(t('auth_files.prefix_proxy_button'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('api_credentials.edit') })).toBeNull();
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('credential_desk.select', { name: oauth.name }) })
    );
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(
      (
        screen.getByRole('checkbox', {
          name: t('auth_files.batch_select_page'),
        }) as HTMLInputElement
      ).indeterminate
    ).toBe(true);
    fireEvent.click(row);
    const details = within(screen.getByRole('region', { name: oauth.name }));
    for (const key of ['models_button', 'download_button', 'prefix_proxy_button', 'delete_button'])
      expect(details.getByTitle(t('auth_files.' + key))).toBeTruthy();
    expect(details.getByRole('button', { name: t('fill_order.adjust') })).toBeTruthy();
    expect(
      details.getByRole('button', { name: t('auth_files.codex_identity_convert_to_agent') })
    ).toBeTruthy();
    expect(details.getByTitle(t('credential_target.title'))).toBeTruthy();
    fireEvent.click(button(/Build API/));
    expect(screen.queryByTitle(t('auth_files.prefix_proxy_button'))).toBeNull();
    const detail = within(screen.getByRole('region', { name: 'Build API' }));
    for (const key of [
      'api_credentials.edit',
      'api_credentials.edit_limits',
      'common.delete',
      'fill_order.adjust',
    ])
      expect(detail.getByRole('button', { name: t(key) })).toBeTruthy();
    fireEvent.keyDown(detail.getByRole('button', { name: t('api_credentials.edit') }), {
      key: 'Escape',
    });
    expect(document.activeElement).toBe(button(/Build API/));
    expect(screen.queryByRole('region', { name: 'Build API' })).toBeNull();
    fireEvent.click(button(/web\.json/));
    expect(screen.getByTitle(t('auth_files.chatgpt_web_relogin'))).toBeTruthy();
    expect(button(t('auth_files.chatgpt_web_account_refresh_one'))).toBeTruthy();
  });

  it('keeps refresh choices, global tools and confirmation dialogs reachable by keyboard', async () => {
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(button(t('auth_files.upload_button'))).toBeTruthy();
    expect(button(t('api_credentials.add'))).toBeTruthy();
    for (const key of ['oauth_excluded.add', 'oauth_model_alias.add'])
      expect(button(t(key))).toBeTruthy();
    const refresh = button(t('common.refresh'));
    fireEvent.keyDown(refresh, { key: 'ArrowDown' });
    const first = menuItem(t('credential_desk.refresh'));
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(menuItem(t('auth_files.refresh_page_usage_stats')));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(menuItem(t('auth_files.refresh_page_reset_credits')));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(menuItem(t('auth_files.codex_plan_refresh_button')));
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(document.activeElement).toBe(refresh);
    expect(screen.queryByRole('menu')).toBeNull();
    openMenu(t('common.refresh'));
    fireEvent.click(menuItem(t('credential_desk.refresh')));
    await waitFor(() => expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2));
    await screen.findByRole('button', { name: /desk\.json/ });
    const more = button(t('auth_files.more_actions'));
    fireEvent.keyDown(more, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(menuItem(t('auth_files.delete_all_button')));
    for (const key of [
      'codex_identity_token_button',
      'archive_download_all',
      'clear_cooldowns_all_button',
    ])
      expect(menuItem(t('auth_files.' + key))).toBeTruthy();
    fireEvent.click(menuItem(t('auth_files.clear_cooldowns_all_button')));
    expect(useNotificationStore.getState().confirmation.options?.message).toBe(
      t('auth_files.clear_cooldowns_all_confirm')
    );
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(more);
    fireEvent.click(menuItem(t('route_policy.bindings')));
    expect(await screen.findByRole('dialog', { name: t('route_policy.bindings') })).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('retains all selection, conversion, recovery and bulk actions, with deletion behind confirmation', async () => {
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
    expect(button(t('auth_files.batch_settings_button'))).toBeTruthy();
    expect(button(t('auth_files.batch_enable'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('common.delete') })).toBeNull();
    openMenu(t('auth_files.batch_selected', { count: 4 }));
    for (const key of ['batch_select_page', 'batch_select_filtered', 'batch_invert_page'])
      expect(menuItem(t('auth_files.' + key))).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    openMenu(t('credential_desk.batch'));
    for (const key of [
      'batch_download',
      'archive_download_selected',
      'clear_cooldowns_selected_button',
      'batch_disable',
      'chatgpt_web_account_refresh_selected',
      'codex_identity_batch_to_agent',
      'codex_identity_batch_to_oauth',
    ])
      expect(menuItem(t('auth_files.' + key, { count: 1 }))).toBeTruthy();
    fireEvent.click(menuItem(t('common.delete')));
    expect(useNotificationStore.getState().confirmation.options?.message).toBe(
      t('credential_desk.delete_selected', { count: 4, api: 1 })
    );
    openMenu(t('credential_desk.batch'));
    fireEvent.click(menuItem(t('credential_recovery.title')));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(
      await screen.findByRole('dialog', { name: t('credential_recovery.title') })
    ).toBeTruthy();
    expect(button(t('credential_recovery.refresh'))).toBeTruthy();
  });

  it('respects hidden features, disconnected controls, disabled menu items and read-only rows', async () => {
    useAuthStore.setState({ connectionStatus: 'disconnected' });
    useConfigStore.setState({ config: { raw: {} } });
    useFrontendFeatureStore.setState({ visibility: { codexAgentIdentityConversion: false } });
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        oauth,
        { name: 'runtime.json', type: 'aistudio', runtime_only: true },
        { name: 'old.json', type: 'gemini-cli' },
        { name: 'retired.json', type: 'codex', retired: true },
      ],
    });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(button(t('credential_actions.edit_file')).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: t('api_credentials.add') })).toBeNull();
    expect(
      screen.queryByRole('button', { name: t('auth_files.credential_source_label') })
    ).toBeNull();
    expect(button(t('auth_files.upload_button')).hasAttribute('disabled')).toBe(true);
    openMenu(t('auth_files.more_actions'));
    for (const key of ['route_policy.bindings', 'auth_files.codex_identity_token_button'])
      expect(screen.queryByRole('menuitem', { name: t(key) })).toBeNull();
    expect(menuItem(t('auth_files.delete_all_button')).hasAttribute('disabled')).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
    expect(button(t('auth_files.batch_settings_button')).hasAttribute('disabled')).toBe(true);
    openMenu(t('credential_desk.batch'));
    expect(menuItem(t('common.delete')).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('menuitem', { name: t('credential_recovery.title') })).toBeNull();
    fireEvent.pointerDown(document.body);
    fireEvent.click(button(/desk\.json/));
    expect(screen.queryByRole('button', { name: t('fill_order.adjust') })).toBeNull();
    expect(screen.getByTitle(t('auth_files.models_button')).hasAttribute('disabled')).toBe(true);
    expect(screen.getByTitle(t('auth_files.delete_button')).hasAttribute('disabled')).toBe(true);
  });

  it.each([
    ['?priority=5', '5', 'all', 'all', oauth.name],
    ['?source=api', 'all', 'api', 'all', api.display_name!],
    ['?priority=0&source=api&provider=Claude', '0', 'api', 'claude', api.display_name!],
  ])(
    'applies %s before the first request and scopes legacy results',
    async (query, priority, source, provider, name) => {
      localStorage.setItem(
        'authFilesPage.uiState',
        JSON.stringify({ filter: 'xai', problemOnly: true, page: 5, search: 'old' })
      );
      mount(query);
      await screen.findByRole('button', { name: new RegExp(name) });
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
      expect(vi.mocked(authFilesApi.listPaged).mock.calls[0][0]).toMatchObject({
        page: 1,
        priority,
        source,
        includeConfig: true,
        provider,
        problemOnly: false,
        search: '',
      });
      expect(button(t('credential_desk.list')).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(button(t('credential_desk.clear')));
      await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(4));
    }
  );

  it('keeps an empty deep-linked priority instead of reverting to all files', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [],
      total: 0,
      pagination: { enabled: true, page: 1, page_size: 20, total_pages: 1 },
      facets: { providers: [], plans: [], priorities: [] },
    });
    mount('?priority=-5');
    await screen.findByText(t('auth_files.search_empty_title'));
    expect(button(t('auth_files.priority_filter_label')).textContent).toContain('-5');
    expect(
      vi.mocked(authFilesApi.listPaged).mock.calls.every(([query]) => query.priority === '-5')
    ).toBe(true);
    openMenu(t('auth_files.more_actions'));
    expect(menuItem(t('auth_files.delete_filtered_result_button')).hasAttribute('disabled')).toBe(
      true
    );
  });

  it('preserves advanced controls, wildcard search and independent page sizes across views and visits', async () => {
    const view = mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'des*.json' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(button(t('auth_files.enabled_filter_only')));
    expect(screen.queryByRole('button', { name: /Build API/ })).toBeNull();
    fireEvent.click(button(t('auth_files.disabled_filter_only')));
    expect(button(t('auth_files.enabled_filter_only')).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(button(t('credential_desk.clear')));
    fireEvent.click(button(t('credential_desk.filters')));
    for (const key of ['plan_filter_label', 'chatgpt_web_recovery_filter_label', 'sort_label'])
      expect(button(t('auth_files.' + key))).toBeTruthy();
    fireEvent.click(button(t('auth_files.sort_label')));
    fireEvent.click(screen.getByRole('option', { name: t('fill_order.title') }));
    const size = screen.getByRole('spinbutton') as HTMLInputElement;
    fireEvent.change(size, { target: { value: '3' } });
    fireEvent.blur(size);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(button(t('credential_desk.regular')));
    expect(size.value).toBe('9');
    expect(screen.getAllByTitle(t('auth_files.prefix_proxy_button'))).toHaveLength(3);
    fireEvent.click(button(t('credential_desk.compact')));
    expect(size.value).toBe('12');
    view.unmount();
    mount();
    await screen.findByRole('button', { name: t('credential_desk.compact'), pressed: true });
    fireEvent.click(button(t('credential_desk.list')));
    fireEvent.click(button(t('credential_desk.filters')));
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('3');
    expect(button(t('auth_files.sort_label')).textContent).toBe(t('fill_order.title'));
  });

  it('aborts live polling and hides both metrics including the expanded card on preference change', async () => {
    const file = {
      ...oauth,
      request_limit: {
        limit: 90,
        window_minutes: 1,
        source: 'global',
        priority: 5,
        concurrency_source: 'priority',
        concurrency_limit: 8,
      },
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [file] });
    mount();
    const row = await screen.findByRole('button', { name: /desk\.json/ });
    await waitFor(() => expect(row.textContent).toContain('3 / 8'));
    const calls = vi
      .mocked(apiClient.postAtConnection)
      .mock.calls.filter(([, path]) => path === '/auth-files/traffic');
    expect(calls.length).toBe(1);
    await act(async () =>
      useConfigStore.setState({
        config: { raw: { ...raw, 'management-ui': { 'credential-traffic': false } } },
      })
    );
    expect(calls[0][3]?.signal?.aborted).toBe(true);
    expect(screen.queryByText('RPM')).toBeNull();
    expect(row.textContent).not.toContain('3 / 8');
    fireEvent.click(row);
    expect(screen.queryByText(/RPM · 60s/)).toBeNull();
    expect(
      vi
        .mocked(apiClient.postAtConnection)
        .mock.calls.filter(([, path]) => path === '/auth-files/traffic')
    ).toHaveLength(1);
  });

  it('keeps cross-page selection and excludes runtime-only or retired rows even in a full selection', async () => {
    vi.mocked(authFilesApi.listPaged).mockImplementation(async ({ page }) => ({
      files: page === 1 ? [oauth] : [web],
      total: 2,
      pagination: { enabled: true, page, total_pages: 2 },
    }));
    const select = vi.spyOn(authFilesApi, 'listSelection').mockResolvedValue({
      files: [
        oauth,
        web,
        api,
        { name: 'ephemeral', runtime_only: true },
        { name: 'old', type: 'gemini-cli' },
      ],
    });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
    fireEvent.click(button(t('auth_files.pagination_next')));
    await screen.findByRole('button', { name: /web\.json/ });
    const selectPage = screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') });
    expect((selectPage as HTMLInputElement).checked).toBe(false);
    fireEvent.click(selectPage);
    expect(button(t('auth_files.batch_selected', { count: 2 }))).toBeTruthy();
    fireEvent.click(selectPage);
    openMenu(t('auth_files.batch_selected', { count: 1 }));
    fireEvent.click(menuItem(t('auth_files.batch_select_filtered')));
    await screen.findByRole('button', { name: t('auth_files.batch_selected', { count: 3 }) });
    expect(select).toHaveBeenCalledOnce();
    fireEvent.click(button(t('auth_files.pagination_prev')));
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(
      (
        screen.getByRole('checkbox', {
          name: t('auth_files.batch_select_page'),
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    fireEvent.click(button(t('auth_files.credential_source_label')));
    fireEvent.click(screen.getByRole('option', { name: t('api_credentials.source_api') }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: t('auth_files.batch_deselect') })).toBeNull()
    );
    const calls = vi.mocked(authFilesApi.listPaged).mock.calls;
    expect(calls[calls.length - 1][0].source).toBe('api');
  });

  it('confirms and deletes only matched legacy files for a priority and wildcard search', async () => {
    const removeAll = vi.spyOn(authFilesApi, 'deleteAll').mockResolvedValue(undefined);
    const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockResolvedValue({
      status: 'ok',
      files: [oauth.name],
      deleted: 1,
      retained: 0,
      retainedFiles: [],
      failed: [],
    });
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [oauth, { ...web, priority: 5 }, { ...agent, name: 'desk2.json' }],
    });
    mount('?priority=5');
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'des*' } });
    openMenu(t('auth_files.more_actions'));
    fireEvent.click(menuItem(t('auth_files.delete_filtered_result_button')));
    await waitFor(() =>
      expect(useNotificationStore.getState().confirmation.options?.message).toBe(
        t('auth_files.delete_filtered_result_confirm')
      )
    );
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      await useNotificationStore.getState().confirmation.options?.onConfirm();
    });
    expect(remove).toHaveBeenCalledWith([oauth.name]);
    expect(removeAll).not.toHaveBeenCalled();
  });

  it('keeps API references beyond the visible page and never sends a global delete for a scoped deep link', async () => {
    const other = { ...api, name: 'api:other', config_ref: { ...api.config_ref!, id: 'other' } };
    const removeAll = vi.spyOn(authFilesApi, 'deleteAll').mockResolvedValue(undefined);
    const remove = vi.spyOn(providerCredentialsApi, 'remove').mockResolvedValue(undefined);
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [api],
      total: 2,
      pagination: { enabled: true, page: 1, total_pages: 2 },
    });
    const select = vi
      .spyOn(authFilesApi, 'listSelection')
      .mockResolvedValue({ files: [api, other] });
    mount('?priority=0&source=api');
    await screen.findByRole('button', { name: /Build API/ });
    openMenu(t('auth_files.more_actions'));
    fireEvent.click(menuItem(t('auth_files.delete_filtered_result_button')));
    await waitFor(() =>
      expect(useNotificationStore.getState().confirmation.options?.message).toBe(
        t('credential_desk.delete_matching', { count: 2, api: 2 })
      )
    );
    expect(select.mock.calls[0][0]).toMatchObject({
      source: 'api',
      priority: '0',
      includeConfig: true,
    });
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      await useNotificationStore.getState().confirmation.options?.onConfirm();
    });
    expect(remove).toHaveBeenCalledWith(api.config_ref, { apiBase: 'fixture' });
    expect(remove).toHaveBeenCalledWith(other.config_ref, { apiBase: 'fixture' });
    expect(removeAll).not.toHaveBeenCalled();
  });

  it('does not expose unrelated files for an API link when API management is unavailable', async () => {
    useConfigStore.setState({ config: { raw: {} } });
    mount('?source=api');
    expect(await screen.findByText(t('common.quota_update_required'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /desk\.json/ })).toBeNull();
    openMenu(t('auth_files.more_actions'));
    expect(menuItem(t('auth_files.delete_filtered_result_button')).hasAttribute('disabled')).toBe(
      true
    );
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.click(button(t('credential_desk.clear')));
    await screen.findByRole('button', { name: /desk\.json/ });
  });

  it.each(['deselect', 'source', 'search', 'page', 'row', 'invert'])(
    'drops delayed select-all responses after %s changes',
    async (change) => {
      vi.mocked(authFilesApi.listPaged).mockImplementation(async ({ source }) => ({
        files: source === 'api' ? [api] : [oauth],
        total: 2,
        pagination: { enabled: true, page: 1, total_pages: 2 },
      }));
      let finish!: (response: { files: AuthFileItem[] }) => void;
      vi.spyOn(authFilesApi, 'listSelection').mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      );
      mount();
      await screen.findByRole('button', { name: /desk\.json/ });
      fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
      openMenu(t('auth_files.batch_selected', { count: 1 }));
      fireEvent.click(menuItem(t('auth_files.batch_select_filtered')));
      if (change === 'source') {
        fireEvent.click(button(t('auth_files.credential_source_label')));
        fireEvent.click(screen.getByRole('option', { name: t('api_credentials.source_api') }));
      } else if (change === 'deselect') {
        fireEvent.click(button(t('auth_files.batch_deselect')));
      } else if (change === 'page') {
        fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
      } else if (change === 'row') {
        fireEvent.click(
          screen.getByRole('checkbox', { name: t('credential_desk.select', { name: oauth.name }) })
        );
      } else if (change === 'invert') {
        openMenu(t('auth_files.batch_selected', { count: 1 }));
        fireEvent.click(menuItem(t('auth_files.batch_invert_page')));
      } else {
        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'new' } });
      }
      expect(vi.mocked(authFilesApi.listSelection).mock.calls[0][1]?.aborted).toBe(true);
      await act(async () => {
        finish({ files: [oauth, web] });
      });
      if (change === 'search')
        expect(button(t('auth_files.batch_selected', { count: 1 }))).toBeTruthy();
      else
        expect(screen.queryByRole('button', { name: t('auth_files.batch_deselect') })).toBeNull();
    }
  );

  it('keeps dependency checks for a matched credential outside the current page', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [oauth],
      total: 2,
      pagination: { enabled: true, page: 1, total_pages: 2 },
    });
    const parent = { ...agent, priority: 5, dependent_count: 1, dependent_names: ['child.json'] };
    vi.spyOn(authFilesApi, 'listSelection').mockResolvedValue({ files: [oauth, parent] });
    const remove = vi.spyOn(authFilesApi, 'deleteFiles');
    mount('?priority=5');
    await screen.findByRole('button', { name: /desk\.json/ });
    openMenu(t('auth_files.more_actions'));
    fireEvent.click(menuItem(t('auth_files.delete_filtered_result_button')));
    expect(
      await screen.findByRole('dialog', { name: t('auth_files.delete_dependency_title') })
    ).toBeTruthy();
    expect(screen.getByText('child.json')).toBeTruthy();
    expect(button(t('auth_files.delete_dependency_retain'))).toBeTruthy();
    expect(button(t('auth_files.delete_dependency_cascade'))).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
  });

  it('restores the visited deep link and clears hidden selection on query-only navigation', async () => {
    function Links() {
      const navigate = useNavigate();
      return (
        <>
          <Link to="/auth-files?source=api">API only</Link>
          <Link to="/auth-files?provider=codex">Fresh link</Link>
          <button onClick={() => navigate(-1)}>Previous</button>
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={['/auth-files?provider=codex']}>
        <Links />
        <AuthFilesPage />
      </MemoryRouter>
    );
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(button(t('auth_files.enabled_filter_only')));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'desk' } });
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
    expect(button(t('auth_files.batch_selected', { count: 1 }))).toBeTruthy();

    fireEvent.click(screen.getByText('API only'));
    await screen.findByRole('button', { name: /Build API/ });
    expect(screen.queryByRole('button', { name: t('auth_files.batch_deselect') })).toBeNull();
    expect(screen.queryByRole('button', { name: /desk\.json/ })).toBeNull();

    fireEvent.click(button('Previous'));
    await screen.findByRole('button', { name: /desk\.json/ });
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('desk');
    expect(button(t('auth_files.enabled_filter_only')).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: t('auth_files.batch_deselect') })).toBeNull();

    fireEvent.click(screen.getByText('Fresh link'));
    await waitFor(() => expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe(''));
    expect(button(t('auth_files.enabled_filter_only')).getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps the filters of the same history entry on remount', async () => {
    const first = mount('?provider=codex');
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'desk' } });
    fireEvent.click(button(t('auth_files.enabled_filter_only')));
    first.unmount();
    vi.mocked(authFilesApi.listPaged).mockClear();
    mount('?provider=codex');
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(vi.mocked(authFilesApi.listPaged).mock.calls[0][0]).toMatchObject({
      search: 'desk',
      enabledOnly: true,
      provider: 'codex',
    });
  });

  it('removes stale rows on a failed source change and retries the current query', async () => {
    vi.mocked(authFilesApi.listPaged)
      .mockResolvedValueOnce({
        files: [oauth],
        total: 1,
        pagination: { enabled: true, page: 1, total_pages: 1 },
      })
      .mockRejectedValueOnce(new Error('List unavailable'))
      .mockResolvedValueOnce({
        files: [api],
        total: 1,
        pagination: { enabled: true, page: 1, total_pages: 1 },
      });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
    fireEvent.click(button(t('auth_files.credential_source_label')));
    fireEvent.click(screen.getByRole('option', { name: t('api_credentials.source_api') }));
    await screen.findByText('List unavailable');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      t('console_find.credentials')
    );
    expect(screen.queryByRole('button', { name: /desk\.json/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: t('auth_files.batch_select_page') })).toBeNull();
    expect(screen.queryByRole('group', { name: t('credential_desk.batch') })).toBeNull();
    fireEvent.click(button(t('credential_desk.refresh')));
    await screen.findByRole('button', { name: /Build API/ });
    expect(vi.mocked(authFilesApi.listPaged).mock.calls[2][0].source).toBe('api');
  });

  it('avoids invented zero counts and loads statistics once per set of IDs without reloading OAuth on each page', async () => {
    vi.mocked(authFilesApi.listPaged).mockImplementation(async ({ page }) => ({
      files: page === 1 ? [oauth] : [api],
      pagination: { enabled: true, page, total_pages: 2 },
      total: 27,
    }));
    const stats = vi.mocked(useUsageStatsStore.getState().loadUsageAuths);
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    const providers = within(screen.getByRole('group', { name: t('credential_desk.provider') }));
    expect(providers.getByRole('button').textContent).toBe(t('auth_files.filter_all') + '27');
    await waitFor(() => expect(stats).toHaveBeenCalledOnce());
    expect(stats.mock.calls[0][0]?.authIndexes).toEqual(['idx-a']);
    fireEvent.click(button(t('auth_files.pagination_next')));
    await screen.findByRole('button', { name: /Build API/ });
    await waitFor(() =>
      expect(stats.mock.calls.map(([opts]) => opts?.authIndexes)).toEqual([['idx-a'], ['idx-b']])
    );
    expect(authFilesApi.getOauthExcludedModels).toHaveBeenCalledOnce();
    expect(authFilesApi.getOauthModelAlias).toHaveBeenCalledOnce();
    expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2);
  });

  it('keeps the server status-message predicate distinct from the health label', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        { ...oauth, status: 'error', status_message: '' },
        { ...agent, status: 'active', status_message: 'healthy' },
      ],
    });
    mount();
    const row = await screen.findByRole('button', { name: /desk\.json/ });
    expect(row.textContent).toContain(t('credential_desk.problem'));
    fireEvent.click(button(t('credential_desk.with_message')));
    expect(screen.queryByRole('button', { name: /desk\.json/ })).toBeNull();
    expect(button(/agent\.json/)).toBeTruthy();
    openMenu(t('auth_files.more_actions'));
    expect(menuItem(t('auth_files.delete_filtered_result_button'))).toBeTruthy();
  });

  it.each(['retain', 'cascade'] as const)(
    'requires an explicit mixed deletion confirmation after %s',
    async (action) => {
      const parent = { ...oauth, dependent_count: 2, dependent_names: [web.name, 'other.json'] };
      const removeApi = vi.spyOn(providerCredentialsApi, 'remove').mockResolvedValue(undefined);
      const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockResolvedValue({
        status: 'ok',
        files: [web.name],
        deleted: 1,
        retained: 0,
        retainedFiles: [],
        failed: [],
      });
      vi.mocked(authFilesApi.listPaged).mockResolvedValue({
        files: [web],
        total: 3,
        pagination: { enabled: true, page: 1, total_pages: 3 },
      });
      vi.spyOn(authFilesApi, 'listSelection').mockResolvedValue({
        files: [parent, web, { ...api, disabled: false }],
      });
      mount();
      await screen.findByRole('button', { name: /web\.json/ });
      fireEvent.click(button(t('auth_files.enabled_filter_only')));
      await screen.findByRole('button', { name: /web\.json/ });
      openMenu(t('auth_files.more_actions'));
      fireEvent.click(menuItem(t('auth_files.delete_filtered_result_button')));
      await screen.findByRole('dialog', { name: t('auth_files.delete_dependency_title') });
      fireEvent.click(button(t('auth_files.delete_dependency_' + action)));
      expect(removeApi).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(screen.getByRole('alert'));
      expect(screen.getByRole('alert').textContent).toContain(
        t('credential_desk.delete_impact', {
          keep: action === 'retain' ? 1 : 0,
          files: action === 'retain' ? 1 : 2,
          api: 1,
          extra: action === 'cascade' ? 1 : 0,
        })
      );
      fireEvent.click(button(t('credential_desk.confirm_delete')));
      await waitFor(() =>
        expect(removeApi).toHaveBeenCalledWith(api.config_ref, { apiBase: 'fixture' })
      );
      expect(remove).toHaveBeenCalledWith([oauth.name, web.name], action);
    }
  );

  it('does not offer to retain a source whose every Web copy is selected', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [{ ...oauth, dependent_count: 1, dependent_names: [web.name] }, web],
    });
    mount();
    await screen.findByRole('button', { name: /web\.json/ });
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth_files.batch_select_page') }));
    openMenu(t('credential_desk.batch'));
    fireEvent.click(menuItem(t('common.delete')));
    const dialog = within(
      await screen.findByRole('dialog', { name: t('auth_files.delete_dependency_title') })
    );
    expect(
      dialog.queryByRole('button', { name: t('auth_files.delete_dependency_retain') })
    ).toBeNull();
    expect(dialog.getByText(t('credential_desk.all_copies_selected', { count: 1 }))).toBeTruthy();
    expect(
      dialog.getByText(t('credential_desk.delete_impact', { keep: 0, files: 2, api: 0, extra: 0 }))
    ).toBeTruthy();
  });

  it.each(['idle', 'reauth_required'])(
    'deletes only matching Web credentials for %s',
    async (state) => {
      const remove = vi.spyOn(authFilesApi, 'deleteFiles').mockResolvedValue({
        status: 'ok',
        files: [web.name],
        deleted: 1,
        retained: 0,
        retainedFiles: [],
        failed: [],
      });
      const selection = vi.spyOn(authFilesApi, 'listSelection').mockResolvedValue({
        files: [
          { name: web.name, type: web.type, runtime_only: false, disabled: false },
          { ...web, name: 'mismatch.json', account_info_recovery_state: 'idle' },
          oauth,
          api,
        ],
      });
      const removeApi = vi.spyOn(providerCredentialsApi, 'remove').mockResolvedValue(undefined);
      if (state !== 'idle') {
        vi.mocked(authFilesApi.listPaged).mockResolvedValue({
          files: [{ ...web, account_info_recovery_state: state }],
          total: 1,
          pagination: { enabled: true, page: 1, total_pages: 1 },
        });
      }
      mount();
      await screen.findByRole('button', { name: /web\.json/ });
      fireEvent.click(button(t('credential_desk.filters')));
      fireEvent.click(button(t('auth_files.chatgpt_web_recovery_filter_label')));
      fireEvent.click(
        screen.getByRole('option', { name: t('auth_files.chatgpt_web_recovery_states.' + state) })
      );
      await screen.findByRole('button', { name: /web\.json/ });
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
      openMenu(t('auth_files.more_actions'));
      fireEvent.click(menuItem(t('auth_files.delete_filtered_result_button')));
      await waitFor(() =>
        expect(useNotificationStore.getState().confirmation.options?.message).toBe(
          t('auth_files.delete_filtered_result_confirm')
        )
      );
      if (state === 'idle') expect(selection).not.toHaveBeenCalled();
      else expect(selection.mock.calls[0][0].recoveryState).toBe(state);
      await act(async () => {
        await useNotificationStore.getState().confirmation.options?.onConfirm();
      });
      expect(remove).toHaveBeenCalledWith([web.name]);
      expect(removeApi).not.toHaveBeenCalled();
    }
  );

  it('debounces a new search and its page reset together without exposing the old result', async () => {
    vi.mocked(authFilesApi.listPaged).mockImplementation(async ({ page, search }) => ({
      files: search === 'agent' ? [agent] : [page === 1 ? oauth : web],
      total: search ? 1 : 30,
      pagination: { enabled: true, page, total_pages: search ? 1 : 2 },
    }));
    await act(async () => {
      mount();
    });
    expect(button(/desk\.json/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(button(t('auth_files.pagination_next')));
    });
    expect(button(/web\.json/)).toBeTruthy();
    expect(vi.mocked(authFilesApi.listPaged).mock.calls[1][0].page).toBe(2);
    const search = screen.getByRole('searchbox');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.change(search, { target: { value: 'ag' } });
      expect(screen.queryByRole('button', { name: /web\.json/ })).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      fireEvent.change(search, { target: { value: 'agent' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(299);
      });
      expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('button', { name: /web\.json/ })).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(button(/agent\.json/)).toBeTruthy();
      expect(authFilesApi.listPaged).toHaveBeenCalledTimes(3);
      expect(vi.mocked(authFilesApi.listPaged).mock.calls[2][0]).toMatchObject({
        page: 1,
        search: 'agent',
      });
    } finally {
      vi.useRealTimers();
    }
    expect(authFilesApi.getOauthModelAlias).toHaveBeenCalledOnce();
  });

  it('does not render a provider, deletion, diagram or empty placeholder for null OAuth responses', async () => {
    vi.mocked(authFilesApi.getOauthExcludedModels).mockRestore();
    vi.mocked(authFilesApi.getOauthModelAlias).mockRestore();
    vi.mocked(apiClient.get).mockImplementation(async (path) => {
      if (path === '/oauth-excluded-models') return { 'oauth-excluded-models': null };
      if (path === '/oauth-model-alias') return { 'oauth-model-alias': null };
      return {};
    });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
      t('console_find.credentials')
    );
    expect(screen.getByRole('heading', { level: 1 }).title).toBe(t('auth_files.title'));
    expect(apiClient.get).toHaveBeenCalledWith('/oauth-excluded-models');
    expect(apiClient.get).toHaveBeenCalledWith('/oauth-model-alias');
    expect(screen.queryByText('oauth-excluded-models')).toBeNull();
    expect(screen.queryByText('oauth-model-alias')).toBeNull();
    for (const section of ['oauth_excluded', 'oauth_model_alias']) {
      const card = screen.getByText(t(section + '.title')).closest('.card') as HTMLElement;
      expect(within(card).getAllByRole('button')).toEqual([button(t(section + '.add'))]);
      expect(within(card).queryByText(t(section + '.list_empty_all'))).toBeNull();
    }
  });

  it('keeps configured OAuth rules expandable, with editor routes, deletion and both alias views', async () => {
    vi.mocked(authFilesApi.getOauthExcludedModels).mockResolvedValue({ claude: ['hidden-model'] });
    vi.mocked(authFilesApi.getOauthModelAlias).mockResolvedValue({
      codex: [{ name: 'model', alias: 'local' }],
    });
    const definitions = vi.spyOn(authFilesApi, 'getModelDefinitions').mockResolvedValue([]);
    const removeExcluded = vi.spyOn(authFilesApi, 'deleteOauthExcludedEntry').mockResolvedValue({});
    const removeAlias = vi
      .spyOn(authFilesApi, 'deleteOauthModelAlias')
      .mockResolvedValue(undefined);
    const location = () => screen.getByTestId('route').textContent;
    function CurrentRoute() {
      const { pathname, search } = useLocation();
      const navigate = useNavigate();
      return (
        <>
          <output data-testid="route">{pathname + search}</output>
          <button onClick={() => navigate(-1)}>Back to list</button>
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={['/auth-files']}>
        <CurrentRoute />
        <AuthFilesPage />
      </MemoryRouter>
    );
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(definitions).not.toHaveBeenCalled();
    for (const [section, provider, route] of [
      ['oauth_excluded', 'claude', 'oauth-excluded'],
      ['oauth_model_alias', 'codex', 'oauth-model-alias'],
    ]) {
      const title = screen.getByText(t(section + '.title'));
      const panel = title.closest('details')!;
      expect(panel.open).toBe(false);
      fireEvent.click(title);
      expect(panel.open).toBe(true);
      const actions = within(panel);
      expect(actions.getByText(provider)).toBeTruthy();
      if (section === 'oauth_model_alias') {
        fireEvent.click(
          actions.getByRole('button', { name: t('oauth_model_alias.view_mode_diagram') })
        );
        expect(actions.getByText(t('oauth_model_alias.chart_title'))).toBeTruthy();
        fireEvent.click(
          actions.getByRole('button', { name: t('oauth_model_alias.view_mode_list') })
        );
      }
      fireEvent.click(actions.getByRole('button', { name: t(section + '.delete') }));
      expect(useNotificationStore.getState().confirmation.options?.message).toContain(provider);
      expect(removeExcluded).not.toHaveBeenCalled();
      expect(removeAlias).not.toHaveBeenCalled();
      fireEvent.click(actions.getByRole('button', { name: t('common.edit') }));
      expect(location()).toBe('/auth-files/' + route + '?provider=' + provider);
      fireEvent.click(button('Back to list'));
      expect(location()).toBe('/auth-files');
      fireEvent.click(actions.getByRole('button', { name: t(section + '.add') }));
      expect(location()).toBe('/auth-files/' + route);
      fireEvent.click(button('Back to list'));
    }
  });

  it('stops loading model definitions when the last alias disappears during refresh', async () => {
    vi.mocked(authFilesApi.getOauthModelAlias)
      .mockResolvedValueOnce({ codex: [{ name: 'model', alias: 'local' }] })
      .mockResolvedValue({});
    const definitions = vi.spyOn(authFilesApi, 'getModelDefinitions').mockResolvedValue([]);
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(screen.getByText(t('oauth_model_alias.title')));
    fireEvent.click(button(t('oauth_model_alias.view_mode_diagram')));
    await waitFor(() => expect(definitions).toHaveBeenCalled());
    definitions.mockClear();
    openMenu(t('common.refresh'));
    fireEvent.click(menuItem(t('credential_desk.refresh')));
    await waitFor(() => expect(screen.queryByText(t('oauth_model_alias.chart_title'))).toBeNull());
    expect(
      screen.queryByRole('button', { name: t('oauth_model_alias.view_mode_diagram') })
    ).toBeNull();
    expect(button(t('oauth_model_alias.add'))).toBeTruthy();
    expect(definitions).not.toHaveBeenCalled();
  });

  it('opens the file editor directly and preserves the checked row and expanded details', async () => {
    const download = vi
      .spyOn(authFilesApi, 'downloadText')
      .mockResolvedValue(JSON.stringify({ type: 'codex', priority: 5, note: 'Local file' }));
    mount();
    const row = await screen.findByRole('button', { name: /desk\.json/ });
    const other = button(/web\.json/);
    fireEvent.click(other);
    const checkbox = screen.getByRole('checkbox', {
      name: t('credential_desk.select', { name: oauth.name }),
    }) as HTMLInputElement;
    fireEvent.click(checkbox);
    const pen = screen.getByRole('button', {
      name: t('credential_actions.edit_file'),
      description: oauth.name,
    });
    expect(pen.getAttribute('aria-haspopup')).toBe('dialog');
    expect(pen.tabIndex).toBe(0);
    pen.focus();
    fireEvent.click(pen);
    const dialog = await screen.findByRole('dialog', {
      name: t('auth_files.auth_field_editor_title', { name: oauth.name }),
    });
    expect(await within(dialog).findByDisplayValue('Local file')).toBeTruthy();
    expect(download).toHaveBeenCalledOnce();
    expect(download).toHaveBeenCalledWith(oauth.name);
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(other.getAttribute('aria-expanded')).toBe('true');
    expect(checkbox.checked).toBe(true);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(pen));
  });

  it('opens the correct API editor by config id even for disabled entries with duplicate display names', async () => {
    const second = {
      ...api,
      name: 'api:other',
      auth_index: 'idx-c',
      config_ref: { ...api.config_ref!, id: 'channel-c' },
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [api, second] });
    const get = vi.spyOn(providerCredentialsApi, 'get').mockResolvedValue({
      id: 'channel-c',
      kind: 'claude',
      revision: 'v1',
      values: { 'channel-name': 'Local channel' },
    });
    const download = vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue('{}');
    mount('?source=api');
    const name = t('credential_actions.edit_channel');
    const pen = await screen.findByRole('button', { name, description: /Build API.*idx-c/ });
    const row = button(/Build API.*idx-c/);
    expect(get).not.toHaveBeenCalled();
    pen.focus();
    fireEvent.click(pen);
    const dialog = await screen.findByRole('dialog', { name: t('api_credentials.edit') });
    expect(await within(dialog).findByDisplayValue('Local channel')).toBeTruthy();
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][0]).toBe('channel-c');
    expect(download).not.toHaveBeenCalled();
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('group', { name: t('credential_desk.batch') })).toBeNull();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(pen));
  });

  it('omits quick edit for runtime-only, retired, read-only and unresolved API rows', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        oauth,
        { name: 'runtime.json', type: 'aistudio', runtime_only: true },
        { name: 'old.json', type: 'gemini-cli' },
        { name: 'retired.json', type: 'codex', retired: true },
        { name: 'read-only.json', type: 'claude', capabilities: { edit: false } },
        { ...api, capabilities: { edit: false } },
        { name: 'api:unresolved', type: 'claude', entry_kind: 'api' },
      ],
    });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(screen.getAllByRole('button', { name: t('credential_actions.edit_file') })).toHaveLength(
      1
    );
    expect(screen.queryByRole('button', { name: t('credential_actions.edit_channel') })).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    fireEvent.click(button(/old\.json/));
    expect(screen.getByTitle(t('auth_files.view_button'))).toBeTruthy();
  });

  it('groups both OAuth tools only for the API source and collapses them on each entry', async () => {
    mount('?source=api');
    await screen.findByRole('button', { name: /Build API/ });
    const title = t('credential_actions.oauth_rules');
    const group = screen.getByText(title).closest('details')!;
    expect(group.open).toBe(false);
    fireEvent.click(screen.getByText(title));
    expect(group.open).toBe(true);
    for (const key of ['oauth_excluded.add', 'oauth_model_alias.add'])
      expect(within(group).getByRole('button', { name: t(key) })).toBeTruthy();

    for (const source of ['file', 'all', 'api']) {
      fireEvent.click(button(t('auth_files.credential_source_label')));
      fireEvent.click(screen.getByRole('option', { name: t('api_credentials.source_' + source) }));
      await screen.findByRole('button', { name: source === 'api' ? /Build API/ : /desk\.json/ });
      if (source === 'api') expect(screen.getByText(title).closest('details')!.open).toBe(false);
      else {
        expect(screen.queryByText(title)).toBeNull();
        expect(button(t('oauth_excluded.add'))).toBeTruthy();
        expect(button(t('oauth_model_alias.add'))).toBeTruthy();
      }
    }
    expect(authFilesApi.getOauthExcludedModels).toHaveBeenCalledOnce();
    expect(authFilesApi.getOauthModelAlias).toHaveBeenCalledOnce();
  });
});

describe('targeted Codex renewal in the credential desk', () => {
  const blocked: AuthFileItem = {
    ...oauth,
    name: 'recover.json',
    auth_index: 'recover',
    codex_reauthorize_supported: true,
    requires_sign_in: true,
    renewal_state: 'expired_sign_in_required',
    recovery_stage: 'sign_in_required',
  };
  const healthy: AuthFileItem = {
    ...oauth,
    name: 'healthy.json',
    auth_index: 'healthy',
    codex_reauthorize_supported: true,
    requires_sign_in: false,
    renewal_state: 'renewal_verified',
    renewal_verified: true,
  };
  const actionName = (file: AuthFileItem) => t('codex_renewal.for_file', { name: file.name });

  it('only offers a quick action on the supported problem row and keeps edit, selection and details independent', async () => {
    const retry: AuthFileItem = {
      ...healthy,
      name: 'retry.json',
      auth_index: 'retry',
      renewal_state: 'retry_scheduled',
    };
    const old: AuthFileItem = {
      ...blocked,
      name: 'old.json',
      auth_index: 'old',
      codex_reauthorize_supported: undefined,
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [blocked, healthy, retry, old, agent, api],
    });
    const start = vi
      .spyOn(authFilesApi, 'reauthorizeCodex')
      .mockResolvedValue({ url: 'https://login.invalid', state: 'test-state' });
    const ordinary = vi.spyOn(oauthApi, 'startAuth');
    const final = {
      status: 'ok',
      saved: true,
      adopted: true,
      verification_status: 'not_requested',
      renewal_verified: false,
    } as const;
    vi.spyOn(oauthApi, 'getAuthStatus').mockResolvedValue(final);
    vi.spyOn(oauthApi, 'cancelAuth').mockResolvedValue({ status: 'ok', cancelled: true });
    mount();
    const action = await screen.findByRole('button', { name: actionName(blocked) });
    expect(screen.getAllByTitle(t('codex_renewal.reauthorize'))).toHaveLength(1);
    const row = within(action.closest('li')!);
    expect(row.getByRole('button', { name: t('credential_actions.edit_file') })).toBeTruthy();
    expect(row.getByText(t('codex_renewal.expired_sign_in_required'))).toBeTruthy();
    fireEvent.click(action);
    expect(row.getByRole('checkbox').getAttribute('aria-checked')).not.toBe('true');
    expect(screen.queryByRole('region', { name: blocked.name })).toBeNull();
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(blocked.name)).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.start') }));
    await dialog.findByRole('link');
    expect(start).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: blocked.name, auth_index: 'recover' }),
      { verify: false, verifyModel: '' },
      expect.objectContaining({ apiBase: 'fixture' })
    );
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [healthy] });
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.check') }));
    await dialog.findByText(t('codex_renewal.success'));
    expect(oauthApi.getAuthStatus).toHaveBeenCalledExactlyOnceWith(
      'test-state',
      expect.objectContaining({ apiBase: 'fixture' })
    );
    await waitFor(() => expect(authFilesApi.listPaged).toHaveBeenCalledTimes(2));
    expect(screen.queryByTitle(t('codex_renewal.reauthorize'))).toBeNull();
    expect(ordinary).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('uses the same pinned flow from a healthy credential detail and cancels on a connection change', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [healthy] });
    vi.spyOn(authFilesApi, 'reauthorizeCodex').mockResolvedValue({
      url: 'https://login.invalid',
      state: 'selected-only',
    });
    const cancel = vi
      .spyOn(oauthApi, 'cancelAuth')
      .mockResolvedValue({ status: 'ok', cancelled: true });
    mount();
    const row = await screen.findByRole('button', { name: /healthy\.json/ });
    expect(screen.queryByTitle(t('codex_renewal.reauthorize'))).toBeNull();
    fireEvent.click(row);
    const details = within(screen.getByRole('region', { name: healthy.name }));
    fireEvent.click(details.getByText(t('codex_renewal.title')));
    fireEvent.click(details.getByRole('button', { name: t('codex_renewal.reauthorize') }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.start') }));
    await dialog.findByRole('link');
    act(() =>
      useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(cancel).toHaveBeenCalledExactlyOnceWith(
      'selected-only',
      expect.objectContaining({ apiBase: 'fixture' })
    );
  });

  it.each(['list', 'regular', 'compact'])(
    'invalidates the old sign-in prompt for a replaced %s row',
    async (mode) => {
      const original = { ...blocked, credential_uid: 'first' };
      const replacement = { ...original, credential_uid: 'new' };
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const list = vi
        .mocked(authFilesApi.listPaged)
        .mockResolvedValueOnce({ files: [original, healthy] })
        .mockImplementationOnce(async () => {
          await pending;
          return { files: [replacement, { ...healthy, disabled: true }] };
        });
      vi.spyOn(authFilesApi, 'setStatus').mockResolvedValue({ status: 'ok', disabled: true });
      const start = vi
        .spyOn(authFilesApi, 'reauthorizeCodex')
        .mockRejectedValue(new Error('unexpected sign-in'));
      mount();
      await screen.findByRole('button', { name: actionName(original) });
      if (mode !== 'list') fireEvent.click(button(t('credential_desk.' + mode)));
      fireEvent.click(
        screen.getByRole('switch', { name: t('credential_desk.enable', { name: healthy.name }) })
      );
      await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
      fireEvent.click(button(actionName(original)));
      const dialog = within(await screen.findByRole('dialog'));
      const oldStart = dialog.getByRole('button', { name: t('codex_renewal.start') });
      await act(async () => finish());
      fireEvent.click(oldStart);
      expect(start).not.toHaveBeenCalled();
      expect(dialog.queryByRole('button', { name: t('codex_renewal.start') })).toBeNull();
    }
  );

  it('keeps an open recovery link and its state when a build header changes', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [blocked] });
    const start = vi.spyOn(authFilesApi, 'reauthorizeCodex').mockResolvedValue({
      url: 'https://login.invalid',
      state: 'codex-recovery-same-login',
    });
    const cancel = vi
      .spyOn(oauthApi, 'cancelAuth')
      .mockResolvedValue({ status: 'ok', cancelled: true });
    const poll = vi.spyOn(oauthApi, 'getAuthStatus').mockResolvedValue({ status: 'wait' });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: actionName(blocked) }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.start') }));
    const link = await dialog.findByRole('link');
    act(() => useAuthStore.getState().updateServerVersion('new-build', null, 'new-commit'));
    expect(screen.getByRole('dialog').contains(link)).toBe(true);
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.check') }));
    await waitFor(() =>
      expect(poll).toHaveBeenCalledWith('codex-recovery-same-login', expect.anything())
    );
    expect(start).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each(['blocked', 'loaded', 'late'] as const)(
    'guards the current row after verification fails to refresh a %s intermediate list',
    async (snapshot) => {
      const adopted: AuthFileItem = {
        ...blocked,
        requires_sign_in: false,
        renewal_state: 'awaiting_first_renewal',
        recovery_stage: 'loaded',
      };
      const other = { ...blocked, name: 'unrelated.json', auth_index: 'other' };
      const list = vi.mocked(authFilesApi.listPaged);
      list.mockResolvedValue({ files: [blocked, other] });
      const start = vi.spyOn(authFilesApi, 'reauthorizeCodex').mockResolvedValue({
        url: 'https://login.invalid',
        state: 'codex-recovery-intermediate',
      });
      const verifying = {
        status: 'wait',
        saved: true,
        adopted: true,
        verification_status: 'verifying',
      } as const;
      const failed = { ...verifying, status: 'ok', verification_status: 'failed' } as const;
      vi.spyOn(oauthApi, 'getAuthStatus')
        .mockResolvedValueOnce(verifying)
        .mockResolvedValue(failed);
      mount();
      fireEvent.click(await screen.findByRole('button', { name: actionName(blocked) }));
      const dialog = within(await screen.findByRole('dialog'));
      fireEvent.click(dialog.getByRole('checkbox', { name: t('codex_renewal.verify') }));
      fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.start') }));
      await dialog.findByRole('link');

      let finishIntermediate!: () => void;
      const pending = new Promise<void>((resolve) => {
        finishIntermediate = resolve;
      });
      list.mockImplementationOnce(async () => {
        if (snapshot === 'late') await pending;
        return { files: [snapshot === 'blocked' ? blocked : adopted, other] };
      });
      const check = () =>
        fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.check') }));
      check();
      await dialog.findByText(t('codex_renewal.verifying'));
      await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
      if (snapshot === 'loaded') {
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: actionName(blocked) })).toBeNull()
        );
      }
      list.mockRejectedValueOnce(new Error('fixture refresh failed'));
      check();
      await dialog.findByText(t('codex_renewal.refresh_failed'));
      expect(dialog.getByText(t('codex_renewal.verify_failed'))).toBeTruthy();
      fireEvent.click(dialog.getByText(t('common.close')));
      const alert = await screen.findByRole('alert');
      await act(async () => finishIntermediate());
      expect(alert.textContent).toContain(t('codex_renewal.stale'));
      expect((button(actionName(other)) as HTMLButtonElement).disabled).toBe(false);
      if (snapshot === 'loaded') {
        fireEvent.click(button(/^recover\.json/));
        const details = within(screen.getByRole('region', { name: blocked.name }));
        fireEvent.click(details.getByText(t('codex_renewal.title')));
        expect(
          details.getByRole<HTMLButtonElement>('button', { name: t('codex_renewal.reauthorize') })
            .disabled
        ).toBe(true);
      } else {
        expect((button(actionName(blocked)) as HTMLButtonElement).disabled).toBe(true);
      }
      fireEvent.click(within(alert).getByRole('button', { name: t('codex_renewal.refresh') }));
      await waitFor(() => expect(screen.queryByText(t('codex_renewal.stale'))).toBeNull());
      expect((button(actionName(blocked)) as HTMLButtonElement).disabled).toBe(false);
      expect(list).toHaveBeenCalledTimes(4);
      expect(start).toHaveBeenCalledOnce();
    }
  );

  it('keeps a saved row guarded after a failed reload until the next list snapshot', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [blocked] });
    const start = vi.spyOn(authFilesApi, 'reauthorizeCodex').mockResolvedValue({
      url: 'https://login.invalid',
      state: 'codex-recovery-refresh',
    });
    const status = {
      status: 'ok',
      saved: true,
      adopted: true,
      verification_status: 'failed',
      renewal_verified: false,
    } as const;
    vi.spyOn(oauthApi, 'getAuthStatus').mockResolvedValue(status);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: actionName(blocked) }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.start') }));
    await dialog.findByRole('link');
    vi.mocked(authFilesApi.listPaged).mockRejectedValueOnce(new Error('private fixture'));
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.check') }));
    await dialog.findByText(t('codex_renewal.refresh_failed'));
    expect(dialog.getByText(t('codex_renewal.verify_failed'))).toBeTruthy();
    fireEvent.click(dialog.getByText(t('common.close')));
    const stale = await screen.findByRole('alert');
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: actionName(blocked) }).disabled
    ).toBe(true);
    expect(document.body.innerHTML).not.toContain('private fixture');
    vi.mocked(authFilesApi.listPaged).mockRejectedValueOnce(new Error('private retry fixture'));
    fireEvent.click(within(stale).getByRole('button', { name: t('codex_renewal.refresh') }));
    await within(stale).findByText(t('codex_renewal.refresh_failed'));
    expect(document.body.innerHTML).not.toContain('private retry fixture');
    expect((button(actionName(blocked)) as HTMLButtonElement).disabled).toBe(true);
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [healthy] });
    fireEvent.click(within(stale).getByRole('button', { name: t('codex_renewal.refresh') }));
    await screen.findByRole('button', { name: /healthy\.json/ });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: actionName(blocked) })).toBeNull();
    expect(start).toHaveBeenCalledOnce();
  });

  it('returns focus to the quick action and cancels its session on Escape', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [blocked] });
    vi.spyOn(authFilesApi, 'reauthorizeCodex').mockResolvedValue({
      url: 'https://login.invalid',
      state: 'escape-session',
    });
    const cancel = vi
      .spyOn(oauthApi, 'cancelAuth')
      .mockResolvedValue({ status: 'ok', cancelled: true });
    mount();
    const trigger = await screen.findByRole('button', { name: actionName(blocked) });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: t('codex_renewal.start') }));
    await dialog.findByRole('link');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(cancel).toHaveBeenCalledExactlyOnceWith(
      'escape-session',
      expect.objectContaining({ apiBase: 'fixture' })
    );
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps recovery details usable when a local refresh fails and reloads the current page on retry', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [healthy] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /healthy\.json/ }));
    const details = within(screen.getByRole('region', { name: healthy.name }));
    fireEvent.click(details.getByText(t('codex_renewal.title')));
    vi.mocked(authFilesApi.listPaged).mockRejectedValueOnce(new Error('fixture-private'));
    fireEvent.click(details.getByRole('button', { name: t('codex_renewal.refresh') }));
    await details.findByText(t('codex_renewal.refresh_failed'));
    expect(document.body.innerHTML).not.toContain('fixture-private');
    fireEvent.click(details.getByRole('button', { name: t('codex_renewal.refresh') }));
    await waitFor(() => expect(details.queryByText(t('codex_renewal.refresh_failed'))).toBeNull());
    expect(authFilesApi.listPaged).toHaveBeenCalledTimes(3);
  });
});

describe('credential usage cost', () => {
  const setCost = (supported: unknown, enabled?: unknown, live = false) =>
    useConfigStore.setState({
      config: {
        raw: {
          ...raw,
          'credential-usage-cost-supported': supported,
          'management-ui': { 'credential-usage-cost': enabled, 'credential-traffic': live },
        },
      },
    });

  const summary = (auth_index: string, amount_micros: number, status = 'complete') => ({
    auth_index,
    total_requests: 3,
    success_count: 2,
    failure_count: 1,
    cost: { currency: 'USD', amount_micros, amount: amount_micros / 1_000_000, status },
  });

  const requests = () =>
    vi.mocked(apiClient.get).mock.calls.filter(([path]) => path.startsWith('/usage'));
  const row = (name: string) =>
    within(
      screen.getByRole('switch', { name: t('credential_desk.enable', { name }) }).closest('li')!
    );

  beforeEach(() => {
    vi.mocked(useUsageStatsStore.getState().loadUsageAuths).mockRestore();
    useUsageStatsStore.getState().clearUsageStats();
    setCost(true, true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(apiClient.get).mockReset();
    act(() => useUsageStatsStore.getState().clearUsageStats());
  });

  it('shares a single cumulative batch across list, both cards and both inspectors, independently of live traffic', async () => {
    const unknown = { ...oauth, name: 'unknown.json', auth_index: 'idx-c' };
    const unused = { ...oauth, name: 'unused.json', auth_index: 'idx-d' };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [oauth, api, unknown, unused] });
    vi.mocked(apiClient.get).mockResolvedValue({
      auths: [
        summary('idx-b', 1, 'partial'),
        summary('idx-c', 0, 'unavailable'),
        { auth_index: 'idx-d', total_requests: 0 },
        summary('idx-a', 0),
      ],
    });
    mount();
    await screen.findByText('$0.000001');
    for (const view of ['list', 'regular', 'compact']) {
      fireEvent.click(button(t('credential_desk.' + view)));
      expect(row(oauth.name).getByText('$0.00')).toBeTruthy();
      expect(row(oauth.name).queryByText('部分估算')).toBeNull();
      expect(row(api.display_name!).getByText('$0.000001')).toBeTruthy();
      expect(row(api.display_name!).getByText('部分估算')).toBeTruthy();
      expect(row(unknown.name).getByText('未知')).toBeTruthy();
      expect(row(unused.name).queryByText(/\$/)).toBeNull();
      expect(screen.queryByText(/RPM/)).toBeNull();
    }
    for (const [name, amount] of [
      [oauth.name, '$0.00'],
      [api.display_name!, '$0.000001'],
    ]) {
      fireEvent.click(button(t('credential_desk.details_for', { name })));
      const details = within(screen.getByRole('region', { name }));
      expect(details.getByText('累计消耗')).toBeTruthy();
      expect(details.getByText(amount)).toBeTruthy();
    }
    expect(requests()).toHaveLength(1);
    expect(requests()[0][0]).toBe('/usage/auths');
    expect(requests()[0][1]?.params).toEqual({
      auth_index: 'idx-a,idx-b,idx-c,idx-d',
      include_cost: true,
    });
    act(() => setCost(true, false, true));
    expect(screen.queryByText('累计消耗')).toBeNull();
    expect(screen.queryByText(/\$0\.00/)).toBeNull();
    expect(await screen.findAllByText('RPM · 60s')).not.toHaveLength(0);
    expect(requests()).toHaveLength(1);
  });

  it('shows cumulative costs in both inspectors with tokens and no primary requests', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [oauth, api] });
    vi.mocked(apiClient.get).mockResolvedValue({
      auths: [summary('idx-a', 123456), summary('idx-b', 0, 'partial')].map((item) => ({
        ...item,
        total_requests: 0,
        success_count: 0,
        failure_count: 0,
        total_tokens: 75,
      })),
    });
    mount();
    await screen.findByText('$0.123456');
    fireEvent.click(button(t('credential_desk.compact')));
    for (const [name, amount] of [
      [oauth.name, '$0.123456'],
      [api.display_name!, '$0.00'],
    ]) {
      expect(row(name).getByText(amount)).toBeTruthy();
      fireEvent.click(button(t('credential_desk.details_for', { name })));
      const details = within(screen.getByRole('region', { name }));
      expect(details.getByText(amount)).toBeTruthy();
      expect(details.getByText('75')).toBeTruthy();
      expect(details.queryByText(t('auth_files.usage_stats_empty'))).toBeNull();
    }
  });

  it('requires two boolean flags and upgrades the cache when the same page opts in', async () => {
    setCost(true);
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [oauth, { ...oauth, name: 'copy.json' }, web],
    });
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ auths: [{ auth_index: 'idx-a', total_requests: 4 }] })
      .mockResolvedValueOnce({ auths: [summary('idx-a', 1234567)] });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    expect(screen.queryByText('累计消耗')).toBeNull();
    act(() => setCost('true', true));
    act(() => setCost(true, 'true'));
    expect(screen.queryByText('累计消耗')).toBeNull();
    expect(requests().map(([, options]) => options?.params)).toEqual([{ auth_index: 'idx-a' }]);
    act(() => setCost(true, true));
    expect(await screen.findAllByText('$1.234567')).toHaveLength(2);
    expect(requests().map(([, options]) => options?.params)).toEqual([
      { auth_index: 'idx-a' },
      { auth_index: 'idx-a', include_cost: true },
    ]);
    act(() => setCost(false, true));
    expect(screen.queryByText('$1.234567')).toBeNull();
  });

  it('cancels old pages, ignores late replies and never expands an empty index set to all credentials', async () => {
    vi.mocked(authFilesApi.listPaged).mockImplementation(async ({ page }) => ({
      files: [page === 1 ? oauth : page === 2 ? api : web],
      pagination: { enabled: true, page, total_pages: 3 },
      total: 3,
    }));
    let finish!: (value: unknown) => void;
    vi.mocked(apiClient.get)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
      .mockResolvedValueOnce({ auths: [summary('idx-b', 2000000)] });
    mount();
    await screen.findByRole('button', { name: /desk\.json/ });
    fireEvent.click(button(t('auth_files.pagination_next')));
    await screen.findByText('$2.00');
    expect(requests()[0][1]?.signal?.aborted).toBe(true);
    await act(async () => finish({ auths: [summary('idx-a', 9000000)] }));
    expect(row(api.display_name!).getByText('$2.00')).toBeTruthy();
    fireEvent.click(button(t('auth_files.pagination_next')));
    await screen.findByRole('button', { name: /web\.json/ });
    expect(requests().map(([, options]) => options?.params)).toEqual([
      { auth_index: 'idx-a', include_cost: true },
      { auth_index: 'idx-b', include_cost: true },
    ]);
  });

  it('keeps live traffic independent and discards a cancelled cost refresh without poisoning later reads', async () => {
    setCost(true, true, true);
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [api] });
    let fail!: (reason: unknown) => void;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ auths: [summary('idx-b', 1234567890)] })
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          })
      )
      .mockResolvedValueOnce({ auths: [{ auth_index: 'idx-b', total_requests: 2 }] })
      .mockResolvedValueOnce({ auths: [summary('idx-b', 10000)] });
    mount();
    const amount = await screen.findByText('$1,234.57');
    expect(amount.title).toBe('$1,234.56789');
    expect(screen.getAllByText('RPM').length).toBeGreaterThan(0);
    act(() => setCost(true, true, false));
    expect(screen.queryByText('RPM')).toBeNull();
    expect(requests()).toHaveLength(1);
    openMenu(t('common.refresh'));
    fireEvent.click(menuItem(t('auth_files.refresh_page_usage_stats')));
    await waitFor(() => expect(requests()).toHaveLength(2));
    expect(requests()[1][1]?.params).toEqual({ auth_index: 'idx-b', include_cost: true });
    await act(async () => setCost(true, false));
    expect(requests()[1][1]?.signal?.aborted).toBe(true);
    expect(screen.queryByText('累计消耗')).toBeNull();
    await act(async () => fail({ status: 404 }));
    expect(useUsageStatsStore.getState().authsError).toBeNull();
    act(() => setCost(true, true));
    await screen.findByText('$0.01');
    expect(requests().map(([, options]) => options?.params.include_cost)).toEqual([
      true,
      true,
      undefined,
      true,
    ]);
  });

  it('uses the existing interval only for visible pages and joins overlapping refreshes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const visibility = (value: boolean) => {
      hidden.mockReturnValue(value);
      fireEvent(document, new Event('visibilitychange'));
    };
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({ files: [api] });
    let finish!: (value: unknown) => void;
    vi.mocked(apiClient.get)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
      .mockResolvedValue({ auths: [summary('idx-b', 0, 'partial')] });
    const view = mount();
    await screen.findByRole('button', { name: /Build API/ });
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(requests()).toHaveLength(0);
    visibility(false);
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(requests()).toHaveLength(1);
    visibility(true);
    expect(requests()[0][1]?.signal?.aborted).toBe(true);
    await act(async () => finish({ auths: [summary('idx-b', 8000000)] }));
    expect(screen.queryByText('$8.00')).toBeNull();
    visibility(false);
    await screen.findByText('$0.00');
    expect(screen.getByText('部分估算')).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(29_999));
    expect(requests()).toHaveLength(2);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(requests()).toHaveLength(3);
    expect(requests().every(([, options]) => options?.params.include_cost === true)).toBe(true);
    act(() => setCost(true, false));
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(requests().filter(([, options]) => options?.params.include_cost)).toHaveLength(3);
    expect(screen.queryByText('$0.00')).toBeNull();
    view.unmount();
    const count = requests().length;
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(requests()).toHaveLength(count);
  });
});
