import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  GOOGLE_ULTRA_CONFIG,
  parseGoogleUltraGroup,
} from '@/features/quota/providers/googleUltra/data';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import i18n from '@/i18n';
import { QuotaPage } from '@/pages/QuotaPage';
import { apiCallApi, authFilesApi } from '@/services/api';
import { configApi } from '@/services/api/config';
import { useAuthStore, useConfigStore, useQuotaStore } from '@/stores';
import type { AuthFileItem, Config } from '@/types';

const file: AuthFileItem = { name: 'fixture.json', provider: 'google-ultra', auth_index: 'index' };
const config: Config = { raw: { 'google-ultra': { 'client-version': 'test/1' } } };
const resetTime = '2027-01-01T08:00:00Z';
const response = (body: unknown, statusCode = 200) => ({
  body,
  statusCode,
  bodyText: JSON.stringify(body),
  header: {},
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://fixture.invalid' });
  useQuotaStore.getState().clearQuotaCache();
  useConfigStore.getState().clearCache();
  vi.spyOn(configApi, 'getConfig').mockResolvedValue(config);
  vi.spyOn(authFilesApi, 'list').mockResolvedValue({ files: [file] });
  vi.spyOn(apiCallApi, 'request').mockResolvedValue(
    response({
      remainingPercentage: 99.9,
      resetTime,
      modelUsages: [{ modelId: 'example', usedPercentage: 100 }],
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  useConfigStore.getState().clearCache();
});

function mount() {
  return render(
    <MemoryRouter initialEntries={['/quota?provider=google-ultra']}>
      <QuotaPage />
    </MemoryRouter>
  );
}
const refreshButton = () =>
  screen.findByRole('button', {
    name: i18n.t('console_overview.refresh_one', { name: file.name }),
  });

test('reads the shared pool and supports proto3 zero and legacy names', () => {
  const group = parseGoogleUltraGroup({
    remainingPercentage: 99.9,
    resetTime,
    modelUsages: [{ modelId: 'other', usedPercentage: 100 }],
  });
  expect(group?.buckets).toHaveLength(1);
  expect(group?.buckets[0].remainingFraction).toBeCloseTo(0.999);
  expect(group?.buckets[0].resetAtMs).toBe(Date.parse(resetTime));
  const old = parseGoogleUltraGroup({
    remaining_percentage: 42,
    reset_time: '2027-01-01T08:00:00.123456789+00:00',
  });
  expect(old?.buckets[0].remainingFraction).toBe(0.42);
  expect(old?.buckets[0].resetTime).toBe('2027-01-01T08:00:00.123+00:00');
  for (const body of [{ remainingPercentage: 0 }, { resetTime }, { reset_time: resetTime }]) {
    expect(parseGoogleUltraGroup(body)?.buckets[0].remainingFraction).toBe(0);
  }
});

test('malformed data or per-model items cannot imply monthly exhaustion', () => {
  for (const body of [
    null,
    {},
    [],
    { quotaItems: [{ type: 'TOKENS', remainingPercentage: 0 }] },
    { modelUsages: [{ usedPercentage: 100 }] },
    { resetTime: 'invalid' },
    { resetTime: '2026' },
    { resetTime: '2027-02-30T00:00:00Z' },
    { resetTime: 5 },
    { remainingPercentage: null },
    { remainingPercentage: '0', resetTime },
    { remainingPercentage: NaN },
    { remainingPercentage: -1 },
    { remainingPercentage: 101 },
  ]) {
    expect(parseGoogleUltraGroup(body)).toBeNull();
  }
});

test('only enabled Google Ultra OAuth files are eligible', () => {
  const eligible = GOOGLE_ULTRA_CONFIG.filterFn;
  expect(eligible({ name: file.name, type: 'google-ultra' })).toBe(true);
  expect(eligible({ ...file, provider: 'google_ultra' })).toBe(true);
  for (const other of [
    { ...file, disabled: true },
    { ...file, runtime_only: true },
    { ...file, provider: 'gemini' },
    { ...file, entry_kind: 'api' as const },
  ]) {
    expect(eligible(other)).toBe(false);
  }
});

test('one authenticated usage request renders a localized shared balance and reset', async () => {
  mount();
  const button = await refreshButton();
  expect(apiCallApi.request).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(await screen.findByText('99.9% remaining')).toBeTruthy();
  expect(screen.getByText('Shared monthly quota')).toBeTruthy();
  expect(screen.getByText(/Resets /).getAttribute('datetime')).toBe(resetTime);
  expect(apiCallApi.request).toHaveBeenCalledOnce();
  expect(apiCallApi.request).toHaveBeenCalledWith(
    {
      method: 'GET',
      authIndex: 'index',
      url: 'https://generativelanguage.googleapis.com/v1alpha:getUsagePerUserQuota',
      header: {
        Authorization: 'Bearer $TOKEN$',
        Accept: 'application/json',
        'User-Agent': 'test/1',
        'x-goog-api-client': 'test/1',
      },
    },
    { signal: expect.any(AbortSignal) }
  );
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(screen.getByText('每月共享额度')).toBeTruthy();
  expect(screen.getByText('剩余 99.9%')).toBeTruthy();
});

test('distinguishes positive sub-hundredth balances from zero in every locale', async () => {
  vi.mocked(apiCallApi.request)
    .mockResolvedValueOnce(response({ remainingPercentage: 0.004 }))
    .mockResolvedValueOnce(response({ remainingPercentage: 0.0099 }))
    .mockResolvedValueOnce(response({ remainingPercentage: 0.01 }))
    .mockResolvedValueOnce(response({ remainingPercentage: 0 }));
  mount();
  fireEvent.click(await refreshButton());
  await screen.findByText('<0.01% remaining');
  for (const [lang, expected] of [
    ['zh-CN', '剩余 <0.01%'],
    ['zh-TW', '剩餘 <0.01%'],
    ['ru', 'Осталось <0.01%'],
    ['en', '<0.01% remaining'],
  ]) {
    await act(async () => {
      await i18n.changeLanguage(lang);
    });
    await screen.findByText(expected);
  }
  for (const label of ['<0.01% remaining', '0.01% remaining', '0% remaining']) {
    fireEvent.click(await refreshButton());
    await screen.findByText(label);
  }
  expect(apiCallApi.request).toHaveBeenCalledTimes(4);
});

test('empty responses and upstream errors remain distinct from exhausted quota', async () => {
  vi.mocked(apiCallApi.request)
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({ error: { message: 'slow down' } }, 429))
    .mockResolvedValueOnce(response({ reset_time: resetTime }));
  mount();
  fireEvent.click(await refreshButton());
  await screen.findByText(/Monthly quota is unavailable/);
  expect(screen.queryByText('0% remaining')).toBeNull();
  fireEvent.click(await refreshButton());
  await screen.findByText(/429 slow down/);
  expect(screen.queryByText('0% remaining')).toBeNull();
  fireEvent.click(await refreshButton());
  expect(await screen.findByText('0% remaining')).toBeTruthy();
});

test('missing version and missing auth index prevent the usage call', async () => {
  vi.mocked(configApi.getConfig).mockResolvedValueOnce({ raw: {} });
  useQuotaStore.getState().reconcileFiles([file]);
  const { signal } = new AbortController();
  await expect(GOOGLE_ULTRA_CONFIG.fetchQuota(file, i18n.t, signal)).rejects.toThrow(
    i18n.t('google_ultra_quota.config_required')
  );
  await expect(
    GOOGLE_ULTRA_CONFIG.fetchQuota({ ...file, auth_index: undefined }, i18n.t, signal)
  ).rejects.toThrow(i18n.t('google_ultra_quota.missing_auth_index'));
  expect(apiCallApi.request).not.toHaveBeenCalled();
});

test('an identity change while fetching config cancels the old credential request', async () => {
  let release!: (value: Config) => void;
  vi.mocked(configApi.getConfig).mockImplementationOnce(
    () =>
      new Promise<Config>((resolve) => {
        release = resolve;
      })
  );
  mount();
  fireEvent.click(await refreshButton());
  await waitFor(() => expect(configApi.getConfig).toHaveBeenCalledOnce());
  vi.mocked(authFilesApi.list).mockResolvedValue({
    files: [{ ...file, auth_index: 'replacement' }],
  });
  await act(async () => {
    await triggerHeaderRefresh();
  });
  await act(async () => {
    release(config);
  });
  await waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: i18n.t('console_overview.refresh_one', { name: file.name }),
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)
  );
  expect(apiCallApi.request).not.toHaveBeenCalled();
  expect(screen.queryByText('Shared monthly quota')).toBeNull();
});

test('batch refresh rechecks identities, disabled accounts and visible files', async () => {
  const other = { ...file, name: 'other.json', auth_index: 'other' };
  vi.mocked(authFilesApi.list)
    .mockResolvedValueOnce({ files: [file, other] })
    .mockResolvedValueOnce({ files: [file, { ...other, disabled: true }] });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /Refresh quotas \(2\)/i }));
  await screen.findByText('99.9% remaining');
  expect(apiCallApi.request).toHaveBeenCalledOnce();
  expect(screen.queryByText(other.name)).toBeNull();
});

test('legacy items stay model-scoped and do not replace a shared monthly balance', async () => {
  const quotaItems = [
    { type: 'TOKENS', remainingPercentage: 23 },
    { type: 'REQUESTS', remainingPercentage: 0, resetTime },
  ];
  vi.mocked(apiCallApi.request)
    .mockResolvedValueOnce(response({ quotaItems }))
    .mockResolvedValueOnce(response({ remainingPercentage: 87, quotaItems }))
    .mockResolvedValueOnce(response({ remainingPercentage: 101, quotaItems }));
  mount();
  fireEvent.click(await refreshButton());
  await screen.findByText('Model quota (TOKENS)');
  expect(screen.getByText('23% remaining')).toBeTruthy();
  expect(screen.getByText('Model quota (REQUESTS)')).toBeTruthy();
  expect(screen.queryByText('Shared monthly quota')).toBeNull();
  fireEvent.click(await refreshButton());
  await screen.findByText('Shared monthly quota');
  expect(screen.getByText('87% remaining')).toBeTruthy();
  expect(screen.queryByText('Model quota (TOKENS)')).toBeNull();
  fireEvent.click(await refreshButton());
  await screen.findByText(/Monthly quota is unavailable/);
  expect(screen.queryByText('Model quota (TOKENS)')).toBeNull();
  expect(apiCallApi.request).toHaveBeenCalledTimes(3);
});

test('a replacement releases the card immediately and cannot revive an old response', async () => {
  let finish!: () => void;
  vi.mocked(apiCallApi.request).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(response({ remainingPercentage: 73 }));
      })
  );
  mount();
  fireEvent.click(await refreshButton());
  await waitFor(() => expect(apiCallApi.request).toHaveBeenCalledOnce());
  const signal = vi.mocked(apiCallApi.request).mock.calls[0][1]?.signal;
  vi.mocked(authFilesApi.list).mockResolvedValueOnce({
    files: [{ ...file, auth_index: 'replacement' }],
  });
  await act(triggerHeaderRefresh);
  expect(signal?.aborted).toBe(true);
  const replacement = await refreshButton();
  expect(replacement.hasAttribute('disabled')).toBe(false);
  fireEvent.click(replacement);
  await screen.findByText('99.9% remaining');
  expect(vi.mocked(apiCallApi.request).mock.calls[1][0].authIndex).toBe('replacement');
  await act(triggerHeaderRefresh);
  expect(screen.queryByText('99.9% remaining')).toBeNull();
  await act(async () => finish());
  expect(screen.queryByText('73% remaining')).toBeNull();
  expect(useQuotaStore.getState().googleUltraQuota[file.name]).toBeUndefined();
});

test('keeps successful results across navigation, rolls back an aborted refresh and clears on reconnect', async () => {
  const first = mount();
  fireEvent.click(await refreshButton());
  await screen.findByText('99.9% remaining');
  let finish!: () => void;
  vi.mocked(apiCallApi.request).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(response({ remainingPercentage: 42 }));
      })
  );
  fireEvent.click(await refreshButton());
  await waitFor(() => expect(apiCallApi.request).toHaveBeenCalledTimes(2));
  first.unmount();
  expect(vi.mocked(apiCallApi.request).mock.calls[1][1]?.signal?.aborted).toBe(true);
  mount();
  await screen.findByText('99.9% remaining');
  await act(async () => finish());
  expect(screen.queryByText('42% remaining')).toBeNull();
  act(() => useAuthStore.setState((s) => ({ connectionGeneration: s.connectionGeneration + 1 })));
  await refreshButton();
  expect(screen.queryByText('99.9% remaining')).toBeNull();
  expect(apiCallApi.request).toHaveBeenCalledTimes(2);
});

test('large Google Ultra lists render and refresh the selected page only', async () => {
  const files = Array.from({ length: 31 }, (_, index) => ({
    ...file,
    name: 'fixture-' + index + '.json',
    auth_index: 'index-' + index,
  }));
  vi.mocked(authFilesApi.list).mockResolvedValue({ files });
  mount();
  await screen.findByText('fixture-0.json');
  expect(screen.queryByText('fixture-30.json')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.view_mode_all') }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.confirm') }));
  fireEvent.click(screen.getByRole('button', { name: i18n.t('auth_files.pagination_next') }));
  expect(screen.queryByText('fixture-0.json')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Refresh page \(3\)/i }));
  await waitFor(() => expect(screen.getAllByText('99.9% remaining')).toHaveLength(3));
  expect(vi.mocked(apiCallApi.request).mock.calls.map(([payload]) => payload.authIndex)).toEqual([
    'index-3',
    'index-4',
    'index-5',
  ]);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fixture-30.json' } });
  fireEvent.click(screen.getByRole('button', { name: /Refresh quotas \(1\)/i }));
  await screen.findByText('99.9% remaining');
  expect(apiCallApi.request).toHaveBeenCalledTimes(4);
  expect(vi.mocked(apiCallApi.request).mock.calls[3][0].authIndex).toBe('index-30');
  expect(useQuotaStore.getState().googleUltraQuota['fixture-3.json'].status).toBe('success');
});

test.each(['config', 'quota'])(
  'releases a replaced batch while the old %s request is pending',
  async (stage) => {
    let finish!: () => void;
    if (stage === 'config') {
      vi.mocked(configApi.getConfig).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(config);
          })
      );
    } else {
      vi.mocked(apiCallApi.request).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(response({ remainingPercentage: 17 }));
          })
      );
    }
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Refresh quotas \(1\)/i }));
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    vi.mocked(authFilesApi.list).mockResolvedValueOnce({
      files: [{ ...file, auth_index: 'replacement' }],
    });
    await act(triggerHeaderRefresh);
    const replacement = await refreshButton();
    expect(replacement.hasAttribute('disabled')).toBe(false);
    await act(async () => finish());
    if (stage === 'config') expect(apiCallApi.request).not.toHaveBeenCalled();
    expect(screen.queryByText('17% remaining')).toBeNull();
    expect(useQuotaStore.getState().googleUltraQuota[file.name]).toBeUndefined();
  }
);
