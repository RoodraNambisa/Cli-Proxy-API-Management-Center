import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import cn from '@/i18n/locales/zh-CN.json';
import { usageApi } from '@/services/api/usage';
import { useAuthStore, useNotificationStore, useUsageStatsStore } from '@/stores';
import type { UsagePricesResponse } from '@/types';
import { useUsageData } from './hooks/useUsageData';
import { PriceSettingsCard } from './PriceSettingsCard';

const text = cn.usage_stats;
const legacyKey = 'cli-proxy-model-prices-v2';
const originalAuth = useAuthStore.getState();
const originalNotify = useNotificationStore.getState().showNotification;
const rate = (input: number, output: number, cache: number) => ({
  'input-per-million': input,
  'output-per-million': output,
  'cached-input-per-million': cache,
});
const zero = rate(0, 0, 0);
const defaults = { alpha: rate(1, 2, 0.1), 'beta/pro': rate(3, 4, 0.0000125) };
const legacy = JSON.stringify({ ' ALPHA ': { prompt: 9, completion: 12, cache: 0 } });
const imported = { alpha: rate(9, 12, 0) };
const request = expect.objectContaining({
  signal: expect.any(AbortSignal),
  connection: expect.any(Object),
});

function Pricing() {
  const { modelPrices, pricesResource, legacyPriceImportAvailable, loadUsage } = useUsageData({
    timeRange: '24h',
  });
  return (
    <PriceSettingsCard
      modelNames={['alpha', ' ALPHA ', 'Beta/Pro', 'other']}
      modelPrices={modelPrices}
      resource={pricesResource}
      legacyImportAvailable={legacyPriceImportAvailable}
      onChanged={loadUsage}
    />
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'fixture' });
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(usageApi, 'getUsageMeta').mockResolvedValue({ usage: { enabled: false } });
  useNotificationStore.setState({ showNotification: vi.fn() });
});

afterEach(() => {
  cleanup();
  useAuthStore.setState(originalAuth);
  useNotificationStore.getState().hideConfirmation();
  useNotificationStore.setState({ showNotification: originalNotify });
  localStorage.removeItem(legacyKey);
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const model = () => screen.getByLabelText<HTMLInputElement>(text.model_name);
const fields = () => screen.getAllByRole<HTMLInputElement>('spinbutton');
const values = () => fields().map((field) => field.value);
const table = (name: string) => within(screen.getByRole('table', { name }));
const openCatalog = () => fireEvent.click(button(new RegExp(text.price_official)));
const seedCosts = () =>
  useUsageStatsStore.setState({ authsRefreshedAt: Date.now(), authsIncludeCost: true });

async function renderPrices(initial: UsagePricesResponse) {
  const read = vi.spyOn(usageApi, 'getUsagePrices').mockResolvedValue(initial);
  render(<Pricing />);
  await waitFor(() => expect(model().disabled).toBe(false));
  return read;
}

it('keeps the catalog collapsed and searches official rates without changing custom prices', async () => {
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['model-' + i, zero]));
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices({
    models: {},
    defaults: { ...defaults, ...many },
    defaults_as_of: '2026-12-14',
  });
  expect(button(/官方标准价 \(42\)/).getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText(/2026-12-14/).getAttribute('datetime')).toBe('2026-12-14');
  expect(screen.getByText(text.price_unit)).toBeTruthy();
  expect(screen.getByText(text.price_scope)).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByRole('button', { name: text.price_clear_all })).toBeNull();
  expect(Array.from(model().list!.options, (item) => item.value)).toHaveLength(43);
  openCatalog();
  const search = screen.getByRole('searchbox', { name: text.price_search });
  change(search, 'not-found');
  expect(screen.getByText(text.price_no_match)).toBeTruthy();
  change(search, ' BeTA/ ');
  const official = table(text.price_official);
  expect(official.getAllByRole('row')).toHaveLength(2);
  expect(official.getByText('0.0000125')).toBeTruthy();
  fireEvent.click(official.getByRole('button', { name: text.price_use_official }));
  expect(model().value).toBe('beta/pro');
  expect(values()).toEqual(['3', '4', '0.0000125']);
  expect(document.activeElement).toBe(fields()[0]);
  expect(screen.getByText(text.price_active_official)).toBeTruthy();
  expect(patch).not.toHaveBeenCalled();

  read.mockResolvedValue({ models: { 'beta/pro': zero }, defaults });
  fields().forEach((field) => change(field, '0'));
  fireEvent.click(button(cn.common.save));
  await screen.findByText(text.price_overridden);
  expect(patch).toHaveBeenCalledExactlyOnceWith({ 'beta/pro': zero }, request);
  expect(table(text.saved_prices).getAllByText('0')).toHaveLength(3);
  expect(model().value).toBe('');
});

it('normalizes IDs, gives zero overrides priority and resets drafts only for a different model', async () => {
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  await renderPrices({ models: { alpha: zero }, defaults });
  change(model(), ' ALPHA ');
  expect(Array.from(model().list!.options, (item) => item.value)).toEqual([
    'alpha',
    'beta/pro',
    'other',
  ]);
  expect(values()).toEqual(['0', '0', '0']);
  expect(screen.getByText(text.price_active_custom)).toBeTruthy();
  openCatalog();
  const official = table(text.price_official);
  const row = within(official.getByText('alpha').closest('tr')!);
  expect(row.getByText(text.price_overridden)).toBeTruthy();
  fireEvent.click(row.getByRole('button', { name: text.price_use_official }));
  expect(values()).toEqual(['1', '2', '0.1']);
  fireEvent.click(table(text.saved_prices).getByRole('button', { name: cn.common.edit }));
  expect(values()).toEqual(['0', '0', '0']);
  change(fields()[1], '18');
  change(model(), 'beta/pro');
  expect(values()).toEqual(['3', '4', '0.0000125']);
  change(fields()[0], '7');
  change(model(), 'Beta/pro');
  expect(values()).toEqual(['7', '4', '0.0000125']);
  change(fields()[2], '0.125');
  fireEvent.click(button(cn.common.save));
  await waitFor(() => expect(model().value).toBe(''));
  expect(patch).toHaveBeenCalledExactlyOnceWith({ 'beta/pro': rate(7, 4, 0.125) }, request);
});

it('preserves the existing rates when a mixed-case model only changes its cached rate', async () => {
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  await renderPrices({ models: { 'beta/pro': rate(9, 11, 0.5) }, defaults });
  change(model(), ' BeTa/PRO ');
  expect(values()).toEqual(['9', '11', '0.5']);
  expect(screen.getByText(text.price_active_custom)).toBeTruthy();
  change(fields()[2], '0');
  fireEvent.click(button(cn.common.save));
  await waitFor(() => expect(model().value).toBe(''));
  expect(patch).toHaveBeenCalledExactlyOnceWith({ 'beta/pro': rate(9, 11, 0) }, request);
});

it('invalidates fresh credential costs after a price write and ignores the earlier in-flight page', async () => {
  const { loadUsageAuths } = useUsageStatsStore.getState();
  const page = { authIndexes: ['a'], includeCost: true, staleTimeMs: 30_000 };
  const result = (amount: number) => ({
    auths: [
      {
        auth_index: 'a',
        cost: {
          currency: 'USD' as const,
          amount,
          amount_micros: amount * 1_000_000,
          status: 'complete' as const,
        },
      },
    ],
  });
  let resolve!: (rows: ReturnType<typeof result>) => void;
  const readPage = vi
    .spyOn(usageApi, 'getUsageAuths')
    .mockResolvedValueOnce(result(1))
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    )
    .mockResolvedValue(result(2));
  await loadUsageAuths(page);
  await loadUsageAuths(page);
  expect(readPage).toHaveBeenCalledOnce();
  const old = loadUsageAuths({ ...page, force: true });
  vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  await renderPrices({ models: {}, defaults });
  change(model(), 'alpha');
  fireEvent.click(button(cn.common.save));
  await waitFor(() => expect(model().value).toBe(''));
  resolve(result(1));
  await old;
  expect(useUsageStatsStore.getState().usageAuths).toEqual([]);
  expect(useUsageStatsStore.getState().authsLoading).toBe(false);
  expect((await loadUsageAuths(page))[0].cost?.amount).toBe(2);
  expect(readPage).toHaveBeenCalledTimes(3);
});

it('restores one official rate or clears only custom rates and reloads the server prices', async () => {
  seedCosts();
  const remove = vi.spyOn(usageApi, 'deleteUsagePrice').mockResolvedValue({});
  const clear = vi.spyOn(usageApi, 'clearUsagePrices').mockResolvedValue({});
  const read = await renderPrices({ models: { alpha: zero, other: zero }, defaults });
  expect(button(cn.common.delete).closest('tr')!.textContent).toContain('other');
  change(model(), ' alpha ');
  read.mockResolvedValue({ models: { other: zero }, defaults });
  fireEvent.click(button(text.price_restore));
  await waitFor(() => expect(screen.queryByText(text.price_restore)).toBeNull());
  expect(remove).toHaveBeenCalledExactlyOnceWith('alpha', request);
  expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
  expect(model().value).toBe('');
  change(model(), 'alpha');
  expect(values()).toEqual(['1', '2', '0.1']);
  read.mockResolvedValue({ models: {}, defaults });
  seedCosts();
  fireEvent.click(button(text.price_clear_all));
  expect(clear).not.toHaveBeenCalled();
  await act(async () => useNotificationStore.getState().confirmation.options!.onConfirm());
  expect(clear).toHaveBeenCalledExactlyOnceWith(request);
  expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
  expect(screen.getByText(text.model_price_empty)).toBeTruthy();
  openCatalog();
  expect(table(text.price_official).getAllByRole('row')).toHaveLength(3);
  expect(screen.queryByText(text.price_overridden)).toBeNull();
});

it.each([true, false])(
  'checks server emptiness and verifies the whole import on the original connection (catalog %s)',
  async (hasDefaults) => {
    localStorage.setItem(legacyKey, legacy);
    seedCosts();
    const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
    const catalog = hasDefaults ? { defaults } : {};
    const read = await renderPrices({ models: {}, ...catalog });
    if (!hasDefaults) read.mockResolvedValueOnce({ models: {} });
    read.mockResolvedValue({ models: imported, ...catalog });
    fireEvent.click(button(text.import_legacy_prices));
    await screen.findByRole('table', { name: text.saved_prices });
    expect(patch).toHaveBeenCalledExactlyOnceWith(imported, request);
    expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
    const options = patch.mock.calls[0][1]!;
    expect(options.ifEmpty).toBe(hasDefaults ? true : undefined);
    expect(read).toHaveBeenCalledTimes(hasDefaults ? 2 : 3);
    for (const [getOptions] of read.mock.calls.slice(1)) {
      expect(getOptions).toMatchObject({ connection: options.connection, signal: options.signal });
    }
    if (!hasDefaults)
      expect(read.mock.invocationCallOrder[1]).toBeLessThan(patch.mock.invocationCallOrder[0]);
    expect(read.mock.invocationCallOrder[read.mock.calls.length - 1]).toBeGreaterThan(
      patch.mock.invocationCallOrder[0]
    );
    expect(localStorage.getItem(legacyKey)).toBeNull();
    expect(screen.queryByText(text.import_legacy_prices)).toBeNull();
  }
);

it('handles a 412 from an empty catalog without retrying the write or discarding local prices', async () => {
  localStorage.setItem(legacyKey, legacy);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockRejectedValue({ status: 412 });
  const read = await renderPrices({ models: {}, defaults: {} });
  read.mockResolvedValue({ models: { concurrent: zero }, defaults: {} });
  fireEvent.click(button(text.import_legacy_prices));
  await screen.findByText('concurrent');
  expect(patch).toHaveBeenCalledExactlyOnceWith(
    imported,
    expect.objectContaining({ ifEmpty: true })
  );
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    text.legacy_prices_conflict,
    'warning'
  );
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
});

it('stops when a legacy server gained a custom price after the initial read', async () => {
  localStorage.setItem(legacyKey, legacy);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices({ models: {} });
  read.mockResolvedValue({ models: { alpha: zero } });
  fireEvent.click(button(text.import_legacy_prices));
  await screen.findByRole('table', { name: text.saved_prices });
  expect(patch).not.toHaveBeenCalled();
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
});

it.each([
  {},
  { defaults },
  { models: null },
  { models: [] },
  { models: {}, defaults: null },
  { models: { alpha: {} } },
  { models: { alpha: zero, ALPHA: zero } },
])('blocks edits and legacy import after an invalid price response %j', async (response) => {
  localStorage.setItem(legacyKey, legacy);
  vi.spyOn(usageApi, 'getUsagePrices').mockResolvedValue(response as UsagePricesResponse);
  render(<Pricing />);
  expect((await screen.findByRole('alert')).textContent).toContain(text.price_invalid_response);
  expect(model().disabled).toBe(true);
  expect(screen.queryByText(text.import_legacy_prices)).toBeNull();
  expect(screen.queryByText(text.model_price_empty)).toBeNull();
});

it('never patches a legacy server if the preflight response is malformed', async () => {
  localStorage.setItem(legacyKey, legacy);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices({ models: {} });
  read.mockResolvedValue({});
  fireEvent.click(button(text.import_legacy_prices));
  await waitFor(() => expect(model().disabled).toBe(false));
  expect(patch).not.toHaveBeenCalled();
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
});

it.each([true, false])(
  'ignores a late import read across connections (catalog %s)',
  async (catalog) => {
    localStorage.setItem(legacyKey, legacy);
    const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
    const read = await renderPrices(catalog ? { models: {}, defaults } : { models: {} });
    let finish!: (value: UsagePricesResponse) => void;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    fireEvent.click(button(text.import_legacy_prices));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    const signal = read.mock.calls[1][0]?.signal;
    act(() =>
      useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
    );
    expect(signal?.aborted).toBe(true);
    await act(async () => finish(catalog ? { models: imported, defaults } : { models: {} }));
    expect(patch).toHaveBeenCalledTimes(catalog ? 1 : 0);
    expect(localStorage.getItem(legacyKey)).toBe(legacy);
    expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
  }
);

it('does not replay a successful patch on readback failure', async () => {
  localStorage.setItem(legacyKey, legacy);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices({ models: {}, defaults });
  read.mockRejectedValueOnce(new Error('failed')).mockResolvedValue({ models: imported, defaults });
  fireEvent.click(button(text.import_legacy_prices));
  await screen.findByRole('table', { name: text.saved_prices });
  expect(patch).toHaveBeenCalledOnce();
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    text.legacy_prices_unverified,
    'warning'
  );
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
});

it.each<UsagePricesResponse>([
  { models: {} },
  { models: { alpha: rate(9, 12, 0.1) } },
  { models: { ...imported, concurrent: zero } },
  { defaults },
])('retains local prices if the readback differs from the import %j', async (response) => {
  localStorage.setItem(legacyKey, legacy);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices({ models: {}, defaults });
  read.mockResolvedValue(response);
  fireEvent.click(button(text.import_legacy_prices));
  await waitFor(() =>
    expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
      text.legacy_prices_unverified,
      'warning'
    )
  );
  expect(patch).toHaveBeenCalledOnce();
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
});

it('preserves a newer browser copy even after a matching readback', async () => {
  localStorage.setItem(legacyKey, legacy);
  const next = JSON.stringify({ beta: { prompt: 7 } });
  vi.spyOn(usageApi, 'patchUsagePrices').mockImplementation(async () => {
    localStorage.setItem(legacyKey, next);
    return {};
  });
  const read = await renderPrices({ models: {}, defaults });
  read.mockResolvedValue({ models: imported, defaults });
  fireEvent.click(button(text.import_legacy_prices));
  await screen.findByRole('table', { name: text.saved_prices });
  expect(localStorage.getItem(legacyKey)).toBe(next);
});

it('keeps local prices when the import fails and rejects duplicate normalized IDs', async () => {
  localStorage.setItem(legacyKey, legacy);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockRejectedValue(new Error('failed'));
  await renderPrices({ models: {}, defaults });
  fireEvent.click(button(text.import_legacy_prices));
  await waitFor(() => expect(model().disabled).toBe(false));
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
  const duplicate = JSON.stringify({ ALPHA: { prompt: 2 }, alpha: { prompt: 3 } });
  localStorage.setItem(legacyKey, duplicate);
  fireEvent.click(button(text.import_legacy_prices));
  expect(patch).toHaveBeenCalledOnce();
  expect(localStorage.getItem(legacyKey)).toBe(duplicate);
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    text.legacy_prices_invalid,
    'error'
  );
});

it('keeps manual editing on a legacy server and never replaces existing custom prices on import', async () => {
  localStorage.setItem(legacyKey, JSON.stringify({ alpha: { prompt: 1 } }));
  await renderPrices({ models: { other: rate(8, 11, 0.02) } });
  expect(screen.queryByText(text.import_legacy_prices)).toBeNull();
  expect(screen.queryByText(text.price_scope)).toBeNull();
  expect(screen.queryByRole('button', { name: /官方/ })).toBeNull();
  fireEvent.click(button(cn.common.edit));
  expect(model().value).toBe('other');
  expect(values()).toEqual(['8', '11', '0.02']);
  change(model(), 'new');
  expect(values()).toEqual(['', '', '']);
});

it('keeps unsaved edits after a failed override and sends all three rates for just that ID', async () => {
  const patch = vi
    .spyOn(usageApi, 'patchUsagePrices')
    .mockRejectedValueOnce(new Error('failed'))
    .mockResolvedValue({});
  const read = await renderPrices({ models: { other: zero }, defaults });
  change(model(), ' beta/pro ');
  change(fields()[1], '1.5');
  fireEvent.click(button(cn.common.save));
  await waitFor(() => expect(model().disabled).toBe(false));
  expect(model().value).toBe(' beta/pro ');
  expect(values()).toEqual(['3', '1.5', '0.0000125']);
  expect(read).toHaveBeenCalledOnce();
  const override = rate(3, 1.5, 0.0000125);
  read.mockResolvedValue({ models: { other: zero, 'beta/pro': override }, defaults });
  fireEvent.click(button(cn.common.save));
  await screen.findByText(text.price_restore);
  expect(patch).toHaveBeenCalledTimes(2);
  expect(patch).toHaveBeenLastCalledWith({ 'beta/pro': override }, request);
  expect(table(text.saved_prices).getByText('other')).toBeTruthy();
});
