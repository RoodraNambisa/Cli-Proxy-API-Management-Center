import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { CODEX_CONFIG } from '@/components/quota';
import { apiCallApi, authFilesApi, configFileApi } from '@/services/api';
import { useAuthStore, useNotificationStore, useQuotaStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { QuotaPage } from './QuotaPage';

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://fixture.test' });
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.getState().clearAll();
  useQuotaStore.getState().clearQuotaCache();
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [] });
  vi.spyOn(configFileApi, 'fetchConfigYaml').mockResolvedValue('');
  vi.spyOn(CODEX_CONFIG, 'fetchQuota').mockResolvedValue({ windows: [], planType: 'plus' });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function mount(files: AuthFileItem[], query = '') {
  vi.mocked(authFilesApi.list).mockResolvedValue({ files });
  return render(
    <MemoryRouter initialEntries={['/quota' + query]}>
      <QuotaPage />
    </MemoryRouter>
  );
}

const codex = (name: string): AuthFileItem => ({ name, provider: 'codex' });
const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });

test.each([
  ['', '/auth-files?source=file'],
  ['?provider=codex', '/auth-files?provider=codex&source=file'],
  ['?provider=grok', '/auth-files?provider=xai&source=file'],
])('keeps the quota empty-state link scoped to files for %s', async (query, target) => {
  mount([], query);
  const link = await screen.findByRole('link', { name: i18n.t('nav.auth_files') });
  expect(link.getAttribute('href')).toBe(target);
  expect(authFilesApi.list).toHaveBeenCalledOnce();
  expect(CODEX_CONFIG.fetchQuota).not.toHaveBeenCalled();
});

test('supports provider deep links, searches all groups, and shows only one empty state', async () => {
  mount(
    [
      { name: 'grok.json', provider: 'xai' },
      { ...codex('other.json'), project_id: 'ProjectMars' },
      { ...codex('disabled.json'), disabled: true },
    ],
    '?provider=grok'
  );
  await screen.findByText('grok.json');
  expect(screen.queryByText('other.json')).toBeNull();
  expect(screen.getByRole('button', { name: /Grok 1/i }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /^All 2$/i }));
  expect(screen.getByText('other.json')).toBeTruthy();
  expect(screen.queryByText('disabled.json')).toBeNull();
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);
  search('mars');
  expect(screen.getByText('other.json')).toBeTruthy();
  expect(screen.queryByText('grok.json')).toBeNull();
  search('none');
  expect(screen.getAllByText(i18n.t('quota_management.search_empty_title'))).toHaveLength(1);
  expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(screen.getByText('grok.json')).toBeTruthy();
  expect(CODEX_CONFIG.fetchQuota).not.toHaveBeenCalled();
  expect(authFilesApi.list).toHaveBeenCalledOnce();
  expect(configFileApi.fetchConfigYaml).not.toHaveBeenCalled();
});

test('a batch uses the selected page and skips newly disabled files without dropping hidden caches', async () => {
  const files = ['first', 'second', 'third', 'fourth', 'fifth'].map(codex);
  mount(files);
  await screen.findByText('first');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.pagination_next') }));
  expect(screen.queryByText('first')).toBeNull();
  vi.mocked(authFilesApi.list).mockResolvedValueOnce({
    files: [codex('new'), ...files.slice(0, 4), { ...files[4], disabled: true }],
  });
  fireEvent.click(screen.getByRole('button', { name: /Refresh page \(2\)/i }));
  await waitFor(() => expect(CODEX_CONFIG.fetchQuota).toHaveBeenCalledOnce());
  expect(vi.mocked(CODEX_CONFIG.fetchQuota).mock.calls[0][0].name).toEqual('fourth');
  await waitFor(() => expect(useQuotaStore.getState().codexQuota.fourth?.status).toBe('success'));
  search('first');
  expect(screen.queryByText('fourth')).toBeNull();
  expect(useQuotaStore.getState().codexQuota.fourth.status).toBe('success');
  search('');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.view_mode_all') }));
  expect(screen.getByText('fourth')).toBeTruthy();
  expect(screen.queryByText('fifth')).toBeNull();
});

test('single refresh supports retries and spending a reset credit still requires confirmation', async () => {
  const reset = vi
    .spyOn(CODEX_CONFIG, 'resetQuota')
    .mockResolvedValue({ windows: [], planType: 'plus' });
  const credits = vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue({
    availableCount: 1,
    credits: [
      { id: 'example', status: 'available', grantedAt: '', expiresAt: '2027-01-01T00:00:00Z' },
    ],
    error: '',
  });
  vi.mocked(CODEX_CONFIG.fetchQuota).mockRejectedValueOnce(new Error('try again'));
  mount([codex('first')]);
  const name = i18n.t('console_overview.refresh_one', { name: 'first' });
  fireEvent.click(await screen.findByRole('button', { name }));
  await screen.findByText(/try again/);
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(useQuotaStore.getState().codexQuota.first?.status).toBe('success'));
  fireEvent.click(screen.getByText(i18n.t('quota_management.refresh_all_reset_credits')));
  fireEvent.click(
    await screen.findByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
  );
  expect(credits).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
  const confirm = useNotificationStore.getState().confirmation.options!.onConfirm;
  await act(async () => {
    await confirm();
    await confirm();
  });
  expect(reset).toHaveBeenCalledOnce();
  expect(reset).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'first' }),
    expect.any(Function),
    'example',
    expect.any(AbortSignal)
  );
});

test('keeps the list readable on a failed refresh and never submits stale batch targets', async () => {
  mount([codex('first')]);
  await screen.findByText('first');
  vi.mocked(authFilesApi.list).mockRejectedValueOnce(new Error('list unavailable'));
  fireEvent.click(screen.getByRole('button', { name: /Refresh quotas \(1\)/i }));
  expect((await screen.findByRole('alert')).textContent).toContain('list unavailable');
  expect(screen.getByText('first')).toBeTruthy();
  expect(CODEX_CONFIG.fetchQuota).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.refresh') }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});

test('a large group keeps the page limit and explains it in a keyboard accessible dialog', async () => {
  mount(Array.from({ length: 31 }, (_, index) => codex('file-' + index)));
  await screen.findByText('file-0');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.view_mode_all') }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain(i18n.t('auth_files.too_many_files_warning'));
  expect(screen.queryByText('file-30')).toBeNull();
  expect(CODEX_CONFIG.fetchQuota).not.toHaveBeenCalled();
});

const indexed = (index: string) => ({ ...codex('same.json'), auth_index: index });
const one = (name: string) =>
  screen.findByRole('button', { name: i18n.t('console_overview.refresh_one', { name }) });
const creditData = {
  availableCount: 1,
  credits: [
    { id: 'credit', status: 'available', grantedAt: '', expiresAt: '2027-01-01T00:00:00Z' },
  ],
  error: '',
};
const getCached = () => useQuotaStore.getState().codexQuota['same.json'];
const refreshCredits = () =>
  fireEvent.click(screen.getByText(i18n.t('quota_management.refresh_all_reset_credits')));
const waitForSuccess = () => waitFor(() => expect(getCached()?.status).toBe('success'));

test('batch skips same-name replacements, evicts old credits and fetches no YAML', async () => {
  vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(creditData);
  mount([indexed('A')]);
  await screen.findByText('same.json');
  refreshCredits();
  await waitForSuccess();
  expect(getCached().resetCreditsAvailableCount).toBe(1);
  vi.mocked(authFilesApi.list).mockResolvedValueOnce({ files: [indexed('B')] });
  fireEvent.click(screen.getByRole('button', { name: /Refresh quotas \(1\)/i }));
  await waitFor(() => expect(getCached()).toBeUndefined());
  expect(CODEX_CONFIG.fetchQuota).not.toHaveBeenCalled();
  expect(authFilesApi.list).toHaveBeenCalledTimes(3);
  expect(configFileApi.fetchConfigYaml).not.toHaveBeenCalled();
  expect(
    screen.queryByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
  ).toBeNull();
  fireEvent.click(await one('same.json'));
  await waitForSuccess();
  expect(vi.mocked(CODEX_CONFIG.fetchQuota).mock.calls[0][0].auth_index).toBe('B');
});

test('does not consume credits when the credential changes while confirmation is open', async () => {
  const reset = vi
    .spyOn(CODEX_CONFIG, 'resetQuota')
    .mockResolvedValue({ windows: [], planType: 'plus' });
  vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(creditData);
  mount([indexed('A')]);
  await screen.findByText('same.json');
  refreshCredits();
  fireEvent.click(
    await screen.findByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
  );
  vi.mocked(authFilesApi.list).mockResolvedValue({ files: [indexed('B')] });
  await act(async () => {
    await useNotificationStore.getState().confirmation.options?.onConfirm();
  });
  expect(reset).not.toHaveBeenCalled();
  expect(getCached()).toBeUndefined();
});

test('a single request excludes batch and credit refreshes and preserves credits through retries', async () => {
  const credits = vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(creditData);
  let finish!: () => void;
  vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ planType: 'plus', windows: [] });
      })
  );
  mount([indexed('A')]);
  await screen.findByText('same.json');
  refreshCredits();
  await waitForSuccess();
  const single = await one('same.json');
  const batch = screen.getByRole('button', { name: /Refresh quotas \(1\)/i });
  // Each row updates its cache before the batch releases the refresh controls.
  await waitFor(() => expect(single.hasAttribute('disabled')).toBe(false));
  fireEvent.click(single);
  fireEvent.click(batch);
  refreshCredits();
  expect(batch.hasAttribute('disabled')).toBe(true);
  expect(CODEX_CONFIG.fetchQuota).toHaveBeenCalledOnce();
  expect(credits).toHaveBeenCalledOnce();
  expect(authFilesApi.list).toHaveBeenCalledTimes(2);
  await act(async () => finish());
  expect(getCached().resetCredits).toEqual(creditData.credits);
  vi.mocked(CODEX_CONFIG.fetchQuota).mockRejectedValueOnce(new Error('stale'));
  fireEvent.click(batch);
  await screen.findByText(/stale/);
  await waitFor(() => expect(batch.hasAttribute('disabled')).toBe(false));
  expect(getCached()).toMatchObject({ status: 'error', resetCredits: creditData.credits });
  fireEvent.click(batch);
  await waitForSuccess();
  expect(getCached()).toMatchObject({
    resetCredits: creditData.credits,
    resetCreditsAvailableCount: 1,
  });
  expect(CODEX_CONFIG.fetchQuota).toHaveBeenCalledTimes(3);
  expect(credits).toHaveBeenCalledOnce();
});

test('a later header refresh cancels a pending read for a replaced file, even if the transport completes', async () => {
  let finish!: () => void;
  vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ planType: 'old', windows: [] });
      })
  );
  mount([indexed('A')]);
  fireEvent.click(await one('same.json'));
  const signal = vi.mocked(CODEX_CONFIG.fetchQuota).mock.calls[0][2];
  vi.mocked(authFilesApi.list).mockResolvedValue({ files: [indexed('B')] });
  await act(triggerHeaderRefresh);
  expect(signal?.aborted).toBe(true);
  fireEvent.click(await one('same.json'));
  await waitForSuccess();
  await act(async () => finish());
  expect(getCached().planType).toBe('plus');
});

test('cache survives a route switch but not a reconnect, including late writes from old setters', async () => {
  const first = mount([indexed('A')]);
  fireEvent.click(await one('same.json'));
  await waitForSuccess();
  const oldSetter = useQuotaStore.getState().setCodexQuota;
  first.unmount();
  expect(getCached().planType).toBe('plus');
  useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }));
  oldSetter({ 'same.json': { status: 'success', windows: [], planType: 'expired' } });
  mount([indexed('A')]);
  await screen.findByText('same.json');
  expect(getCached()).toBeUndefined();
  expect(CODEX_CONFIG.fetchQuota).toHaveBeenCalledOnce();
});

test('ignores stale list and credential results after switching servers', async () => {
  let finish!: () => void;
  vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ planType: 'old', windows: [] });
      })
  );
  mount([indexed('A')]);
  fireEvent.click(await one('same.json'));
  let finishList!: () => void;
  vi.mocked(authFilesApi.list).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishList = () => resolve({ files: [codex('old.json')] });
      })
  );
  let refresh!: Promise<void>;
  act(() => {
    refresh = triggerHeaderRefresh();
  });
  const listSignal = vi.mocked(authFilesApi.list).mock.calls[1][1];
  const signal = vi.mocked(CODEX_CONFIG.fetchQuota).mock.calls[0][2];
  act(() => {
    useAuthStore.setState({ apiBase: 'http://second.test' });
  });
  await screen.findByText('same.json');
  expect(listSignal?.aborted).toBe(true);
  expect(signal?.aborted).toBe(true);
  expect(getCached()).toBeUndefined();
  fireEvent.click(await one('same.json'));
  await waitForSuccess();
  await act(async () => {
    finishList();
    finish();
    await refresh;
  });
  expect(screen.queryByText('old.json')).toBeNull();
  expect(getCached().planType).toBe('plus');
});

test('refresh credits only acts on the selected page and ignores replacements', async () => {
  const files = ['one', 'two', 'three', 'four', 'five'].map(codex);
  const credits = vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(creditData);
  mount(files);
  await screen.findByText('one');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.pagination_next') }));
  vi.mocked(authFilesApi.list).mockResolvedValueOnce({
    files: [...files.slice(0, 4), { ...files[4], auth_index: 'changed' }],
  });
  fireEvent.click(screen.getByText(i18n.t('console_overview.reset_page', { count: 2 })));
  await waitFor(() => expect(credits).toHaveBeenCalledOnce());
  expect(credits.mock.calls[0][0].name).toBe('four');
  expect(credits.mock.calls[0][2]).toBeInstanceOf(AbortSignal);
  expect(CODEX_CONFIG.fetchQuota).not.toHaveBeenCalled();
});

test('30 Claude credentials run in groups of at most four, keeping both usage and profile requests', async () => {
  let pending = 0;
  let peak = 0;
  const requests = vi.spyOn(apiCallApi, 'request').mockImplementation(async () => {
    peak = Math.max(peak, ++pending);
    await new Promise((resolve) => setTimeout(resolve, 1));
    pending--;
    return { statusCode: 200, body: {}, bodyText: '{}', header: {} };
  });
  const files = Array.from({ length: 30 }, (_, index) => ({
    name: 'file-' + index,
    provider: 'claude',
    auth_index: String(index + 1),
  }));
  mount(files);
  await screen.findByText('file-0');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.view_mode_all') }));
  const button = screen.getByRole('button', { name: /Refresh quotas \(30\)/i });
  fireEvent.click(button);
  await waitFor(() => expect(requests).toHaveBeenCalledTimes(60));
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  expect(peak).toBe(8);
  expect(new Set(requests.mock.calls.map(([payload]) => payload.authIndex)).size).toBe(30);
  expect(requests.mock.calls.every(([, options]) => options?.signal instanceof AbortSignal)).toBe(
    true
  );
  expect(authFilesApi.list).toHaveBeenCalledTimes(2);
  expect(configFileApi.fetchConfigYaml).not.toHaveBeenCalled();
});

test('unmount aborts active workers, restores the cache and prevents queued requests starting', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const files = Array.from({ length: 8 }, (_, index) => codex('file-' + index));
  const view = mount(files);
  fireEvent.click(await one('file-0'));
  await waitFor(() => expect(useQuotaStore.getState().codexQuota['file-0'].status).toBe('success'));
  vi.mocked(CODEX_CONFIG.fetchQuota)
    .mockClear()
    .mockImplementation(async () => {
      await gate;
      return { planType: 'stale', windows: [] };
    });
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.view_mode_all') }));
  fireEvent.click(screen.getByRole('button', { name: /Refresh quotas \(8\)/i }));
  await waitFor(() => expect(CODEX_CONFIG.fetchQuota).toHaveBeenCalledTimes(4));
  view.unmount();
  expect(
    vi.mocked(CODEX_CONFIG.fetchQuota).mock.calls.every(([, , signal]) => signal?.aborted)
  ).toBe(true);
  await act(async () => release());
  expect(CODEX_CONFIG.fetchQuota).toHaveBeenCalledTimes(4);
  expect(useQuotaStore.getState().codexQuota).toEqual({
    'file-0': expect.objectContaining({ status: 'success', planType: 'plus' }),
  });
});

test.each(['before confirmation', 'during refresh'])(
  'does not spend a replaced credit %s',
  async (when) => {
    const reset = vi
      .spyOn(CODEX_CONFIG, 'resetQuota')
      .mockResolvedValue({ windows: [], planType: 'plus' });
    vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(creditData);
    mount([indexed('A')]);
    await screen.findByText('same.json');
    refreshCredits();
    fireEvent.click(
      await screen.findByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
    );
    const confirm = useNotificationStore.getState().confirmation.options!.onConfirm;
    const expire = () =>
      useQuotaStore.getState().setCodexQuota((prev) => ({
        ...prev,
        'same.json': { ...prev['same.json'], resetCredits: [], resetCreditsAvailableCount: 0 },
      }));
    if (when === 'during refresh')
      vi.mocked(authFilesApi.list).mockImplementationOnce(async () => {
        expire();
        return { files: [indexed('A')] };
      });
    await act(async () => {
      if (when === 'before confirmation') expire();
      await confirm();
    });
    expect(reset).not.toHaveBeenCalled();
  }
);

test('confirmation from an unmounted page cannot read the new server or spend credits', async () => {
  const reset = vi
    .spyOn(CODEX_CONFIG, 'resetQuota')
    .mockResolvedValue({ windows: [], planType: 'plus' });
  vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(creditData);
  const view = mount([indexed('A')]);
  await screen.findByText('same.json');
  refreshCredits();
  fireEvent.click(
    await screen.findByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
  );
  const confirm = useNotificationStore.getState().confirmation.options?.onConfirm;
  view.unmount();
  useAuthStore.setState({ apiBase: 'http://next.test' });
  await act(async () => {
    await confirm?.();
  });
  expect(authFilesApi.list).toHaveBeenCalledTimes(2);
  expect(reset).not.toHaveBeenCalled();
});
