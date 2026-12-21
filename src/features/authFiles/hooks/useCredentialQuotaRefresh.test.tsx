import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { CODEX_CONFIG } from '@/components/quota/quotaConfigs';
import i18n from '@/i18n';
import { apiCallApi, authFilesApi } from '@/services/api';
import { useAuthStore, useNotificationStore, useQuotaStore } from '@/stores';
import { quotaIdentity } from '@/stores/useQuotaStore';
import type { AuthFileItem } from '@/types';
import { AuthFileQuotaSection } from '../components/AuthFileQuotaSection';
import { useCredentialQuotaRefresh } from './useCredentialQuotaRefresh';

const account = (id: number): AuthFileItem => ({
  name: 'account-' + id,
  type: 'codex',
  auth_index: id,
  credential_uid: 'fixture-' + id,
});
const first = account(1);
const usage = (usedPercent: number) => ({
  planType: 'pro',
  observedAtMs: 1000 + usedPercent,
  windows: [{ id: 'five-hour', usedPercent, label: '5h', resetLabel: '-' }],
});
const credits = (id?: string) => ({
  credits: id
    ? [{ id, status: 'available', grantedAt: '', expiresAt: '2099-01-01T00:00:00Z' }]
    : [],
  availableCount: id ? 1 : 0,
  error: '',
});
const store = useQuotaStore.getState;
const notices = useNotificationStore.getState;
const cached = () => store().codexQuota[first.name];
const click = (key: string) =>
  fireEvent.click(screen.getByRole('button', { name: i18n.t('codex_quota.' + key) }));
const card = (file = first) => (
  <AuthFileQuotaSection file={file} quotaType="codex" disableControls={false} />
);
const page = (files = [first], serverPagination = true) =>
  renderHook(
    ({ files, active }) => useCredentialQuotaRefresh(files, { files, active, serverPagination }),
    { initialProps: { files, active: true } }
  );
const seed = () => {
  store().bindQuotaFiles([first]);
  store().setCodexQuota({
    [first.name]: CODEX_CONFIG.buildSuccessState({
      ...usage(55),
      resetCreditsData: credits('one'),
    }),
  });
};
function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  store().clearQuotaCache();
  notices().hideConfirmation();
  notices().clearAll();
  vi.spyOn(apiCallApi, 'request').mockRejectedValue(new Error('offline'));
  vi.spyOn(authFilesApi, 'downloadJsonObject').mockRejectedValue(new Error('offline'));
  vi.spyOn(CODEX_CONFIG, 'fetchQuota').mockResolvedValue(usage(20));
  vi.spyOn(CODEX_CONFIG, 'fetchResetCredits').mockResolvedValue(credits('two'));
  vi.spyOn(CODEX_CONFIG, 'resetQuota').mockResolvedValue({
    ...usage(0),
    resetCreditsData: credits(),
  });
});

test.each(['error', 'success'])(
  'publishes a page result before slow siblings and ignores a superseded card %s',
  async (late) => {
    const old = gate();
    const sibling = gate();
    const fetch = vi
      .mocked(CODEX_CONFIG.fetchQuota)
      .mockImplementationOnce(async () => {
        await old.wait;
        if (late === 'error') throw new Error('obsolete');
        return usage(99);
      })
      .mockResolvedValueOnce(usage(12))
      .mockImplementationOnce(async () => {
        await sibling.wait;
        return usage(23);
      });
    const { result } = page([first, account(2)]);
    render(card());
    click('refresh_button');
    const batch = result.current.refreshCurrentPageCodexUsage();
    await waitFor(() => expect(cached()?.windows[0].usedPercent).toBe(12));
    expect(fetch.mock.calls[0][2]?.aborted).toBe(true);
    await act(async () => old.release());
    expect(cached()).toMatchObject({ status: 'success', windows: [{ usedPercent: 12 }] });
    expect(notices().notifications).toHaveLength(0);
    sibling.release();
    expect(await batch).toEqual({ success: 2, failed: 0, cancelled: false });
  }
);

test('a newer card read wins over an old page and keeps the latest independent credit read', async () => {
  seed();
  const old = gate();
  const cardRead = gate();
  vi.mocked(CODEX_CONFIG.fetchQuota)
    .mockImplementationOnce(async () => {
      await old.wait;
      return usage(90);
    })
    .mockImplementationOnce(async () => {
      await cardRead.wait;
      return usage(7);
    });
  const { result } = page();
  render(card());
  const batch = result.current.refreshCurrentPageCodexUsage();
  click('refresh_button');
  await act(async () => {
    await result.current.refreshCurrentPageCodexResetCredits();
  });
  expect(cached()).toMatchObject({ observedAtMs: 1055, resetCredits: credits('two').credits });
  await act(async () => cardRead.release());
  old.release();
  expect(await batch).toEqual({ success: 0, failed: 0, cancelled: true });
  expect(cached()).toMatchObject({
    observedAtMs: 1007,
    windows: [{ usedPercent: 7 }],
    resetCredits: credits('two').credits,
  });
  expect(
    screen.getByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
  ).toBeTruthy();
});

test('preserves reset credits through usage failures, card retries and page reads without fetching them again', async () => {
  seed();
  const { result } = page();
  render(card());
  vi.mocked(CODEX_CONFIG.fetchQuota).mockRejectedValueOnce(new Error('temporary'));
  await act(async () => click('refresh_button'));
  expect(cached()).toMatchObject({ status: 'error', resetCreditsAvailableCount: 1 });
  await act(async () => click('refresh_button'));
  expect(cached()).toMatchObject({ status: 'success', resetCredits: credits('one').credits });
  await act(async () => {
    await result.current.refreshCurrentPageCodexUsage();
  });
  expect(cached().resetCredits).toEqual(credits('one').credits);
  expect(CODEX_CONFIG.fetchResetCredits).not.toHaveBeenCalled();
});

test('reset supersedes both reads, excludes duplicate submission and leaves the credit spent', async () => {
  seed();
  const slow = gate();
  const redeem = gate();
  vi.mocked(CODEX_CONFIG.fetchResetCredits!).mockImplementationOnce(async () => {
    await slow.wait;
    return credits('one');
  });
  vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementationOnce(async () => {
    await slow.wait;
    return usage(80);
  });
  const reset = vi.mocked(CODEX_CONFIG.resetQuota!).mockImplementationOnce(async () => {
    await redeem.wait;
    return { ...usage(0), resetCreditsData: credits() };
  });
  const { result } = page();
  render(card());
  const { refreshCurrentPageCodexUsage: read, refreshCurrentPageCodexResetCredits: readCredits } =
    result.current;
  const old = [readCredits(), read()];
  click('use_reset_credit_button');
  const submit = notices().confirmation.options!.onConfirm;
  await act(async () => {
    const posting = submit();
    await submit();
    expect((await readCredits()).cancelled).toBe(true);
    redeem.release();
    await posting;
  });
  expect(reset).toHaveBeenCalledOnce();
  expect(CODEX_CONFIG.fetchResetCredits).toHaveBeenCalledOnce();
  slow.release();
  expect((await Promise.all(old)).every((result) => result.cancelled)).toBe(true);
  expect(cached()).toMatchObject({
    windows: [{ usedPercent: 0 }],
    resetCredits: [],
    resetCreditsAvailableCount: 0,
  });
  expect(
    screen.queryByRole('button', { name: i18n.t('codex_quota.use_reset_credit_button') })
  ).toBeNull();
});

test('invalidates a pending confirmation when the same name and auth index acquire a new identity, even after switching back', async () => {
  seed();
  const replacement = { ...first, credential_uid: 'other' };
  const view = page();
  const row = render(card());
  click('use_reset_credit_button');
  const submit = notices().confirmation.options!.onConfirm;
  view.rerender({ files: [replacement], active: true });
  row.rerender(card(replacement));
  expect(notices().confirmation.isOpen).toBe(false);
  expect(store().identities.get(first.name)).toBe(quotaIdentity(replacement));
  expect(cached()).toBeUndefined();
  view.rerender({ files: [first], active: true });
  row.rerender(card());
  act(seed);
  await act(async () => {
    await submit();
  });
  expect(CODEX_CONFIG.resetQuota).not.toHaveBeenCalled();
});

test('a changed credit list invalidates submission and card cleanup leaves unrelated dialogs alone', async () => {
  seed();
  const { result } = page();
  const row = render(card());
  click('use_reset_credit_button');
  const submit = notices().confirmation.options!.onConfirm;
  await act(async () => {
    await result.current.refreshCurrentPageCodexResetCredits();
  });
  await act(async () => {
    await submit();
  });
  expect(notices().confirmation.isOpen).toBe(false);
  click('use_reset_credit_button');
  const other = { message: 'other action', onConfirm: vi.fn() };
  notices().showConfirmation(other);
  row.unmount();
  expect(notices().confirmation.options).toBe(other);
  expect(CODEX_CONFIG.resetQuota).not.toHaveBeenCalled();
});

test('cancelling an in-flight reset cannot make uncertain credits available on remount', async () => {
  seed();
  const pending = gate();
  const reset = vi.mocked(CODEX_CONFIG.resetQuota!).mockImplementationOnce(async () => {
    await pending.wait;
    return { ...usage(0), resetCreditsData: credits() };
  });
  const row = render(card());
  click('use_reset_credit_button');
  act(() => {
    void notices().confirmation.options!.onConfirm();
  });
  row.unmount();
  expect(reset.mock.calls[0][3]?.aborted).toBe(true);
  await act(async () => pending.release());
  expect(cached()).toBeUndefined();
  expect(notices().notifications).toHaveLength(0);
});

test('only a complete snapshot evicts absent files and anonymous file revisions cannot share balances', () => {
  const anonymous = { name: 'anon', id: 'anon', auth_index: 'fixed', type: 'kimi', modtime: 't1' };
  const next = { ...anonymous, modtime: 't2', size: 123 };
  const saved = { status: 'success' as const, rows: [], observedAtMs: 1000 };
  store().bindQuotaFiles([anonymous]);
  store().setKimiQuota({ anon: saved });
  const partial = page([first]);
  expect(store().kimiQuota.anon).toBe(saved);
  partial.rerender({ files: [anonymous], active: true });
  expect(store().kimiQuota.anon).toBe(saved);
  partial.rerender({ files: [next], active: true });
  expect(store().kimiQuota.anon).toBeUndefined();
  expect(quotaIdentity({ ...first, modtime: 't1' })).toBe(
    quotaIdentity({ ...first, modtime: 't2' })
  );
  partial.unmount();
  const full = page([next], false);
  act(() => store().setKimiQuota({ anon: saved }));
  full.rerender({ files: [], active: false });
  expect(store().kimiQuota.anon).toBe(saved);
  full.rerender({ files: [], active: true });
  full.rerender({ files: [next], active: true });
  expect(store().kimiQuota.anon).toBeUndefined();
});

test.each(['page', 'connection', 'unmount'])(
  'a change of %s aborts workers, discards late data and stops queued calls',
  async (change) => {
    seed();
    const files = Array.from({ length: 9 }, (_, i) => account(i + 1));
    const old = gate();
    const fetch = vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementation(async () => {
      await old.wait;
      return usage(99);
    });
    const view = page(files);
    const refresh = view.result.current.refreshCurrentPageCodexUsage;
    const batch = refresh();
    expect(fetch).toHaveBeenCalledTimes(4);
    if (change === 'page') view.rerender({ files: [account(14)], active: true });
    if (change === 'connection')
      act(() =>
        useAuthStore.setState((prev) => ({ connectionGeneration: prev.connectionGeneration + 1 }))
      );
    if (change === 'unmount') view.unmount();
    expect(fetch.mock.calls.every(([, , signal]) => signal?.aborted)).toBe(true);
    old.release();
    expect(await batch).toEqual({ success: 0, failed: 0, cancelled: true });
    expect((await refresh()).cancelled).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(4);
    if (change === 'connection') expect(store().codexQuota).toEqual({});
    else expect(cached()).toMatchObject({ status: 'success', windows: [{ usedPercent: 55 }] });
  }
);

test('overlapping actions share four slots and an old queued credit read cannot undo a later reset', async () => {
  const files = [account(2), account(3), account(4), account(5), first];
  const hold = gate();
  let active = 0;
  let peak = 0;
  async function work() {
    peak = Math.max(peak, ++active);
    await hold.wait;
    active--;
  }
  const fetch = vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementation(async () => {
    await work();
    return usage(37);
  });
  const read = vi.mocked(CODEX_CONFIG.fetchResetCredits!).mockImplementation(async () => {
    await work();
    return credits('one');
  });
  seed();
  const { result } = page(files);
  render(card());
  const batches = [
    result.current.refreshCurrentPageCodexResetCredits(),
    result.current.refreshCurrentPageCodexUsage(),
  ];
  click('use_reset_credit_button');
  await act(async () => {
    const submit = notices().confirmation.options!.onConfirm();
    expect(read).toHaveBeenCalledTimes(4);
    expect(fetch).not.toHaveBeenCalled();
    hold.release();
    await submit;
    expect(await Promise.all(batches)).toEqual(
      Array(2).fill({ success: 4, failed: 0, cancelled: false })
    );
  });
  expect(peak).toBe(4);
  expect(read).toHaveBeenCalledTimes(4);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(cached()).toMatchObject({ resetCredits: [], windows: [{ usedPercent: 0 }] });
});

test('reports genuine failures and avoids re-reading the catalog on unrelated renders', async () => {
  const lookup = vi.fn(() => 'stable');
  const files = [
    first,
    {
      ...account(2),
      get credential_uid() {
        return lookup();
      },
    },
  ];
  const view = page(files);
  lookup.mockClear();
  view.rerender({ files, active: true });
  view.rerender({ files, active: true });
  expect(lookup).not.toHaveBeenCalled();
  expect(apiCallApi.request).not.toHaveBeenCalled();
  expect(authFilesApi.downloadJsonObject).not.toHaveBeenCalled();
  vi.mocked(CODEX_CONFIG.fetchQuota).mockRejectedValueOnce(new Error('offline'));
  vi.mocked(CODEX_CONFIG.fetchResetCredits!).mockResolvedValueOnce({
    ...credits(),
    error: 'bad response',
  });
  for (const refresh of Object.values(view.result.current))
    expect(await refresh()).toEqual({ success: 1, failed: 1, cancelled: false });
});

test('same-name replacement aborts only its own request and keeps its sibling result', async () => {
  const gate1 = gate();
  const sibling = account(2);
  const view = page([first, sibling]);
  const fetch = vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementation(async () => {
    await gate1.wait;
    return usage(28);
  });
  const batch = view.result.current.refreshCurrentPageCodexUsage();
  view.rerender({ files: [{ ...first, credential_uid: 'replacement' }, sibling], active: true });
  expect(fetch.mock.calls.map(([, , signal]) => signal?.aborted)).toEqual([true, false]);
  gate1.release();
  expect(await batch).toEqual({ success: 1, failed: 0, cancelled: false });
  expect(cached()).toBeUndefined();
  expect(store().codexQuota[sibling.name].windows[0].usedPercent).toBe(28);
});

test('rechecks a queued reset when the credential is disabled before a slot opens', async () => {
  seed();
  const pending = gate();
  vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementation(async () => {
    await pending.wait;
    return usage(10);
  });
  const view = page([2, 3, 4, 5].map(account));
  const batch = view.result.current.refreshCurrentPageCodexUsage();
  const row = render(card());
  click('use_reset_credit_button');
  act(() => {
    void notices().confirmation.options!.onConfirm();
  });
  row.rerender(card({ ...first, disabled: true }));
  await act(async () => {
    pending.release();
    await batch;
  });
  expect(CODEX_CONFIG.resetQuota).not.toHaveBeenCalled();
  expect(cached().resetCredits).toEqual(credits('one').credits);
});

test('a superseded transport that ignores cancellation still occupies a slot until it settles', async () => {
  const hold = gate();
  const fetch = vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementation(async () => {
    await hold.wait;
    return usage(49);
  });
  const { result } = page([1, 2, 3, 4, 5].map(account));
  render(card());
  click('refresh_button');
  const batch = result.current.refreshCurrentPageCodexUsage();
  await act(async () => {});
  const started = fetch.mock.calls.length;
  await act(async () => {
    hold.release();
    await batch;
  });
  expect(started).toBe(4);
  expect(fetch).toHaveBeenCalledTimes(6);
});

test('a fresh login does not wait for four stalled transports from the previous login', async () => {
  const hold = gate();
  const fetch = vi.mocked(CODEX_CONFIG.fetchQuota).mockImplementation(async (file) => {
    const old = file.name !== first.name;
    if (old) await hold.wait;
    return usage(old ? 10 : 50);
  });
  const initial = page([2, 3, 4, 5].map(account));
  const old = initial.result.current.refreshCurrentPageCodexUsage();
  await act(async () => {});
  expect(fetch).toHaveBeenCalledTimes(4);
  act(() =>
    useAuthStore.setState((prev) => ({ connectionGeneration: prev.connectionGeneration + 1 }))
  );
  const fresh = page([first]);
  const next = fresh.result.current.refreshCurrentPageCodexUsage();
  try {
    await act(async () => {});
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(cached()?.windows[0].usedPercent).toBe(50);
  } finally {
    hold.release();
    await act(async () => {
      await Promise.all([old, next]);
    });
  }
  expect(Object.keys(store().codexQuota)).toEqual([first.name]);
});

test('a cleanup saved from an old generation cannot evict the current quota', () => {
  const stale = store().clearQuotaCache;
  stale();
  seed();
  stale();
  expect(cached()?.windows[0].usedPercent).toBe(55);
});
