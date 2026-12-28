import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import cn from '@/i18n/locales/zh-CN.json';
import { apiClient } from '@/services/api/client';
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
const longRate = { ...rate(16, 60, 0.8), 'min-input-tokens': 272001 };
const tieredCatalog = { defaults, long_context_defaults: { ' ALPHA ': longRate } };
const legacy = JSON.stringify({ ' ALPHA ': { prompt: 9, completion: 12, cache: 0 } });
const imported = { alpha: rate(9, 12, 0) };
const request = expect.objectContaining({
  signal: expect.any(AbortSignal),
  connection: expect.any(Object),
});

function Pricing({ timeRange = '24h' }: { timeRange?: '24h' | '7d' }) {
  const { modelPrices, pricesResource, legacyPriceImportAvailable, loadUsage } = useUsageData({
    timeRange,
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

it('shows both official tiers, saves just three fixed prices and restores both tiers', async () => {
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const remove = vi.spyOn(usageApi, 'deleteUsagePrice').mockResolvedValue({});
  const read = await renderPrices({ models: {}, ...tieredCatalog });
  expect(button(/官方标准价 \(2\)/)).toBeTruthy();
  openCatalog();
  const official = table(text.price_official);
  expect(official.getByText(text.price_tier_hint)).toBeTruthy();
  expect(official.getByText(text.price_all_contexts)).toBeTruthy();
  const group = within(official.getByText('alpha').closest('tbody')!);
  const [short, long] = group.getAllByRole('row');
  expect(within(short).getByText('短上下文 ≤ 272,000')).toBeTruthy();
  expect(within(long).getByText('长上下文 ≥ 272,001')).toBeTruthy();
  const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
  expect(cells(short).slice(0, 3)).toEqual(['1', '2', '0.1']);
  expect(cells(long)).toEqual(['16', '60', '0.8']);
  change(screen.getByRole('searchbox'), ' ALPH ');
  expect(table(text.price_official).getAllByRole('row')).toHaveLength(3);
  fireEvent.click(button(text.price_use_short));
  expect(values()).toEqual(['1', '2', '0.1']);
  expect(screen.getByText(/当前使用官方分档价.*≥ 272,001/)).toBeTruthy();
  expect(read).toHaveBeenCalledOnce();

  read.mockResolvedValue({ models: { alpha: zero }, ...tieredCatalog });
  fields().forEach((field) => change(field, '0'));
  fireEvent.click(button(cn.common.save));
  await screen.findByText(text.price_overridden);
  expect(patch).toHaveBeenCalledExactlyOnceWith({ alpha: zero }, request);
  expect(table(text.saved_prices).getAllByRole('row')).toHaveLength(2);
  expect(table(text.price_official).getByText('长上下文 ≥ 272,001')).toBeTruthy();
  change(model(), 'Alpha');
  expect(screen.getByText(text.price_active_custom)).toBeTruthy();
  expect(values()).toEqual(['0', '0', '0']);

  read.mockResolvedValue({ models: {}, ...tieredCatalog });
  fireEvent.click(button(text.price_restore));
  await screen.findByText(text.model_price_empty);
  expect(remove).toHaveBeenCalledExactlyOnceWith('alpha', request);
  expect(read).toHaveBeenCalledTimes(3);
  change(model(), 'alpha');
  expect(screen.getByText(/当前使用官方分档价.*≥ 272,001/)).toBeTruthy();
  expect(values()).toEqual(['1', '2', '0.1']);
  expect(screen.queryByText(text.price_overridden)).toBeNull();
  expect(localStorage.getItem(legacyKey)).toBeNull();
});

const billing = { 'long-context': true, accelerated: false };
const priced = {
  ...tieredCatalog,
  models: {},
  billing,
  billing_revision: 'r1',
  fast_defaults: {
    ALPHA: { ...rate(4, 12, 0.5), 'long-context': { ...rate(8, 24, 1), 'min-input-tokens': 1001 } },
  },
  ultrafast_defaults: { alpha: rate(10, 40, 0.75) },
};

const mediaCatalog = {
  media_defaults_as_of: '2026-12-16',
  media_defaults: {
    ' ALPHA ': {
      kind: 'image',
      text_input: 1.5,
      image_input: 3,
      cached_image: 0,
      image_output: 8,
      audio_input: 0,
      cached_audio: 0,
      audio_output: 0,
      active: 0,
      minimum_seconds: 0,
    },
    'voice/realtime': {
      kind: 'realtime',
      reference: true,
      image_input: 5,
      image_output: 0,
      audio_input: 4,
      cached_audio: 0.05,
    },
    'voice/live': {
      kind: 'live',
      active: 0.1,
      standby: 0.01,
      video: 0.15,
      minimum_seconds: 30,
      text_input: 0,
    },
    'gpt-live-1.1-codex': {
      kind: 'live',
      reference: true,
      active: 0.05,
      standby: 0.02,
      video: 0,
      minimum_seconds: 0,
    },
  },
} as const;

it('lists speech prices per minute', async () => {
  const read = await renderPrices({
    models: {},
    media_defaults: {
      'gpt-live-transcribe': { kind: 'speech', active: 0.017 },
      'gpt-realtime-translate': { kind: 'speech', active: 0.034 },
    },
  });
  fireEvent.click(button(new RegExp(text.media_billing.catalog)));
  const rates = table(text.media_billing.minute_unit);
  expect(rates.getByText('0.017')).toBeTruthy();
  expect(rates.getByText('0.034')).toBeTruthy();
  read.mockRestore();
});

it('searches read-only media prices without filling, saving or falling back to legacy text tiers', async () => {
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices({ ...priced, ...mediaCatalog });
  const labels = text.media_billing;
  const expand = button(new RegExp(labels.catalog));
  expect(expand.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText(/2026-12-16/).getAttribute('datetime')).toBe('2026-12-16');
  expect(Array.from(model().list!.options, (item) => item.value)).toContain('voice/live');
  change(model(), ' Alpha ');
  expect(values()).toEqual(['', '', '']);
  expect(screen.getByText(labels.default)).toBeTruthy();
  expect(button(cn.common.save).hasAttribute('disabled')).toBe(true);
  fireEvent.submit(model().form!);
  fireEvent.click(button(new RegExp(text.price_catalog)));
  for (const tier of ['Standard', 'Fast', 'Ultrafast']) {
    fireEvent.click(button(tier));
    expect(table(text.price_catalog).queryByText('alpha')).toBeNull();
  }
  fireEvent.click(expand);
  expect(screen.getByText(labels.estimate_hint)).toBeTruthy();
  const search = screen.getByRole('searchbox', { name: labels.search });
  const tokens = table(text.price_unit);
  const tokenRows = within(tokens.getByText('alpha').closest('tbody')!);
  expect(tokenRows.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    '1.5',
    '—',
    '—',
    '3',
    '—',
    '8',
  ]);
  expect(tokens.queryByText('0')).toBeNull();
  expect(tokens.queryByText('voice/live')).toBeNull();
  expect(tokens.queryByText('项目 WebRTC 初始化 0 秒')).toBeNull();
  expect(tokens.queryByRole('button')).toBeNull();
  expect(tokens.getByText(new RegExp(labels.reference))).toBeTruthy();
  expect(tokens.getByText('0.05')).toBeTruthy();
  change(search, ' VOICE/Li ');
  expect(screen.queryByRole('table', { name: text.price_unit })).toBeNull();
  const live = table(labels.minute_unit);
  expect(live.getByText('voice/live')).toBeTruthy();
  expect(live.getByText('项目 WebRTC 初始化 30 秒')).toBeTruthy();
  expect(live.getByText(labels.video)).toBeTruthy();
  expect(live.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    '0.1',
    '0.01',
    '0.15',
  ]);
  expect(live.queryByRole('button')).toBeNull();
  change(search, 'codex');
  const alias = table(labels.minute_unit);
  expect(alias.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['0.05', '0.02', '—']);
  expect(alias.queryByText(/项目 WebRTC 初始化/)).toBeNull();
  change(search, 'gateway/GPT-LIVE-1.1-CODEX');
  expect(table(labels.minute_unit).getByText('gpt-live-1.1-codex')).toBeTruthy();
  change(model(), 'gateway/GPT-LIVE-1.1-CODEX');
  expect(screen.getByText(labels.default)).toBeTruthy();
  expect(button(cn.common.save).hasAttribute('disabled')).toBe(true);
  change(search, 'absent');
  expect(screen.getByText(text.price_no_match)).toBeTruthy();
  expect(patch).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledOnce();
});

it('sends only explicit fixed prices and restores the server media rates after a zero override', async () => {
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const remove = vi.spyOn(usageApi, 'deleteUsagePrice').mockResolvedValue({});
  const read = await renderPrices({ models: {}, ...mediaCatalog });
  const labels = text.media_billing;
  fireEvent.click(button(new RegExp(labels.catalog)));
  change(model(), 'VOICE/live');
  fields().forEach((field) => change(field, '0'));
  read.mockResolvedValue({ ...mediaCatalog, models: { 'voice/live': zero } });
  fireEvent.click(button(cn.common.save));
  await screen.findByText(labels.restore);
  expect(patch).toHaveBeenCalledExactlyOnceWith({ 'voice/live': zero }, request);
  expect(table(labels.minute_unit).getByText(text.price_overridden)).toBeTruthy();
  change(model(), 'voice/live');
  expect(values()).toEqual(['0', '0', '0']);
  expect(screen.getByText(labels.custom)).toBeTruthy();
  read.mockResolvedValue({ models: {}, ...mediaCatalog });
  fireEvent.click(button(labels.restore));
  await screen.findByText(text.model_price_empty);
  expect(remove).toHaveBeenCalledExactlyOnceWith('voice/live', request);
  expect(screen.queryByText(text.price_overridden)).toBeNull();
  expect(table(labels.minute_unit).getByText('0.15')).toBeTruthy();
});

it('only enables billing save for a real override or switch change', async () => {
  await renderPrices(priced);
  fireEvent.click(button(text.billing_title));
  const fast = screen.getByRole('checkbox', { name: text.billing_accelerated });
  fireEvent.click(fast);
  expect(screen.getByText(text.billing_unsaved)).toBeTruthy();
  fireEvent.click(fast);
  expect(screen.queryByText(text.billing_unsaved)).toBeNull();
  change(screen.getByRole('spinbutton', { name: text.billing_priority }), '0');
  fireEvent.click(button(cn.common.add));
  const row = within(screen.getByRole('group', { name: '优先级 0' }));
  const menu = row.getByRole('combobox', { name: text.billing_accelerated });
  expect(button(text.billing_save).hasAttribute('disabled')).toBe(true);
  change(menu, 'off');
  expect(button(text.billing_save).hasAttribute('disabled')).toBe(false);
  change(menu, '');
  expect(button(text.billing_save).hasAttribute('disabled')).toBe(true);
  expect(screen.queryByText(text.billing_unsaved)).toBeNull();
});

it('switches catalogs, preserves the search and identifies both kinds of Standard fallback', async () => {
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices(priced);
  fireEvent.click(button(new RegExp(text.price_catalog)));
  expect(button('Standard').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(button('Fast'));
  const catalog = () => table(text.price_catalog);
  expect(catalog().getByText(text.price_fallback).closest('tbody')?.textContent).toContain('beta/pro');
  change(screen.getByRole('searchbox'), 'alpha');
  expect(catalog().getByText('短上下文 ≤ 1,000')).toBeTruthy();
  expect(catalog().getByText('长上下文 ≥ 1,001')).toBeTruthy();
  expect(catalog().getByText('24')).toBeTruthy();
  fireEvent.click(button('Ultrafast'));
  expect(catalog().queryByText('beta/pro')).toBeNull();
  expect(catalog().getByText('40')).toBeTruthy();
  expect(catalog().getByText(text.price_fallback).closest('tr')?.textContent).toContain('60');
  expect(read).toHaveBeenCalledOnce();
  fireEvent.click(button(text.price_use_short));
  expect(values()).toEqual(['10', '40', '0.75']);
  fireEvent.click(button(cn.common.save));
  await waitFor(() => expect(model().value).toBe(''));
  expect(patch).toHaveBeenCalledExactlyOnceWith({ alpha: rate(10, 40, 0.75) }, request);
});

it('edits independent priority and credential overrides, removes rules and submits the current revision', async () => {
  const directory = vi
    .spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({
      names: { a: { name: 'Fixture A', priority: 5, provider: 'test' } },
    })
    .mockResolvedValue({
      names: { a: { name: 'Fixture A updated', priority: 5, provider: 'test' } },
    });
  const initial = {
    ...billing,
    priorities: { 5: { accelerated: true }, 8: { 'long-context': false } },
    credentials: { a: { 'long-context': false } },
  };
  const next = {
    ...billing,
    'long-context': false,
    priorities: { 5: { accelerated: true }, 0: { 'long-context': true } },
    credentials: { a: { accelerated: false } },
  };
  const put = vi.spyOn(apiClient, 'putAtConnection').mockResolvedValue({
    ...priced, billing: next, billing_revision: 'r2',
  });
  const read = await renderPrices({ ...priced, billing: initial });
  expect(directory).not.toHaveBeenCalled();
  fireEvent.click(button(text.billing_title));
  const group = (name: string) => within(screen.getByRole('group', { name }));
  await screen.findByText('Fixture A');
  expect(group('Fixture A').getByText('开启 · 来源为优先级 5')).toBeTruthy();
  expect(group('Fixture A').getByTitle('a').textContent).toBe('Fixture A');
  expect(group('Fixture A').getByText('test · 优先级 5')).toBeTruthy();
  expect(group('Fixture A').getByText('关闭 · 来源为本凭证或渠道')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: text.billing_long }));
  fireEvent.click(group('优先级 8').getByText(text.billing_remove));
  change(screen.getByRole('spinbutton', { name: text.billing_priority }), '0');
  fireEvent.click(button(cn.common.add));
  change(group('优先级 0').getByRole('combobox', { name: text.billing_long }), 'on');
  change(group('Fixture A').getByRole('combobox', { name: text.billing_long }), '');
  expect(group('Fixture A').getByText('关闭 · 来源为全局')).toBeTruthy();
  change(group('Fixture A').getByRole('combobox', { name: text.billing_accelerated }), 'off');
  seedCosts();
  expect(directory).toHaveBeenCalledOnce();
  fireEvent.click(button(text.billing_save));
  await waitFor(() => expect(screen.queryByText(text.billing_unsaved)).toBeNull());
  expect(put).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ timeout: 60000 }),
    '/usage/billing',
    { billing: next, billing_revision: 'r1' },
    { signal: expect.any(AbortSignal) }
  );
  expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
  expect(read).toHaveBeenCalledOnce();
  // The saved rules render before the effect loads the new directory.
  // Wait for evidence from that read, even when the index is unchanged.
  await screen.findByText('Fixture A updated');
  expect(directory).toHaveBeenCalledTimes(2);
  for (const call of directory.mock.calls) expect(call[2]).toEqual({ indexes: ['a'] });
  fireEvent.click(group('Fixture A updated').getByText(text.billing_remove));
  fireEvent.click(button(text.billing_save));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect(put.mock.calls[1][2]).toEqual({
    billing: { ...billing, 'long-context': false, priorities: next.priorities },
    billing_revision: 'r2',
  });
});

it('keeps a conflicted draft until explicit reload and never replays the write', async () => {
  const read = await renderPrices(priced);
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockRejectedValue({ status: 409 });
  fireEvent.click(button(text.billing_title));
  const accelerated = () => screen.getByRole<HTMLInputElement>('checkbox', { name: text.billing_accelerated });
  expect(accelerated().checked).toBe(false);
  fireEvent.click(accelerated());
  fireEvent.click(button(text.billing_save));
  await screen.findByText(text.billing_conflict);
  expect(accelerated().checked).toBe(true);
  expect(read).toHaveBeenCalledOnce();
  read.mockResolvedValue({ ...priced, billing_revision: 'new' });
  fireEvent.click(button(text.billing_reload));
  await waitFor(() => expect(accelerated().checked).toBe(false));
  expect(put).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledTimes(2);
});

it('uses fresh priorities after a reload and never labels missing priority data as global', async () => {
  const server = {
    ...priced,
    billing: {
      ...billing,
      priorities: { 5: { accelerated: true } },
      credentials: { a: { 'long-context': false } },
    },
  };
  const post = vi.spyOn(apiClient, 'postAtConnection')
    .mockResolvedValueOnce({ names: { a: { name: 'Current', priority: 5, provider: 'fixture' } } })
    .mockRejectedValueOnce(new Error('missing'));
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockResolvedValue({
    ...server, billing_revision: 'r2', billing: { ...server.billing, 'long-context': false },
  });
  await renderPrices(server);
  fireEvent.click(button(text.billing_title));
  await screen.findByText('Current');
  fireEvent.click(screen.getByRole('checkbox', { name: text.billing_long }));
  fireEvent.click(button(text.billing_save));
  await screen.findByText(text.billing_unknown);
  expect(put).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledTimes(2);
  expect(screen.getByText('关闭 · 来源为本凭证或渠道')).toBeTruthy();
});

it('ignores a late billing result after changing connections', async () => {
  let finish!: (response: UsagePricesResponse) => void;
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockImplementation(
    () => new Promise((resolve) => { finish = resolve; })
  );
  const read = await renderPrices(priced);
  fireEvent.click(button(text.billing_title));
  fireEvent.click(screen.getByRole('checkbox', { name: text.billing_long }));
  fireEvent.click(button(text.billing_save));
  const signal = put.mock.calls[0][1].signal;
  expect(read).toHaveBeenCalledOnce();
  await act(async () => {
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }));
  });
  expect(signal.aborted).toBe(true);
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => finish({ ...priced, billing_revision: 'other' }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(useNotificationStore.getState().showNotification).not.toHaveBeenCalled();
});

it('only requests visible rule names and lets the picker add a single channel by index', async () => {
  const ids = Array.from({ length: 11 }, (_, i) => 'fixture' + String(i).padStart(2, '0'));
  const credentials = Object.fromEntries(ids.map((id) => [id, { accelerated: false }]));
  const channel = { name: 'Channel A', provider: 'fixture', priority: 0 };
  const post = vi.spyOn(apiClient, 'postAtConnection').mockResolvedValue({ names: {} });
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockResolvedValue(priced);
  await renderPrices({ ...priced, billing: { ...billing, credentials } });
  fireEvent.click(button(text.billing_title));
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(post.mock.calls[0].slice(1, 3)).toEqual([
    '/routing/credential-options', { indexes: ids.slice(0, 10) },
  ]);
  fireEvent.click(button(cn.pagination.next));
  await waitFor(() => expect(post.mock.calls[1]?.[2]).toEqual({ indexes: [ids[10]] }));
  post.mockResolvedValue({ names: { zz: channel }, indexes: ['zz'], total: 1 });
  fireEvent.click(button(text.billing_pick));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(await dialog.findByRole('button', { name: /Channel A/ }));
  const row = within(await screen.findByRole('group', { name: 'Channel A' }));
  change(row.getByRole('combobox', { name: text.billing_accelerated }), 'on');
  expect(post.mock.lastCall?.[2]).toEqual({ indexes: [ids[10], 'zz'] });
  fireEvent.click(button(text.billing_save));
  await waitFor(() => expect(put).toHaveBeenCalledExactlyOnceWith({
    billing: { ...billing, credentials: { ...credentials, zz: { accelerated: true } } },
    billing_revision: 'r1',
  }, request));
});

it('keeps all fields editable after a failed billing write and removes empty overrides', async () => {
  await renderPrices({ ...priced, billing: { ...billing, priorities: { 5: { accelerated: true } } } });
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockRejectedValueOnce({ status: 500 })
    .mockResolvedValue(priced);
  fireEvent.click(button(text.billing_title));
  const group = within(screen.getByRole('group', { name: '优先级 5' }));
  change(group.getByRole('combobox', { name: text.billing_accelerated }), '');
  fireEvent.click(button(text.billing_save));
  await waitFor(() => expect(useNotificationStore.getState().showNotification)
    .toHaveBeenCalledWith(text.billing_failed, 'error'));
  expect(put).toHaveBeenCalledExactlyOnceWith({ billing, billing_revision: 'r1' }, request);
  expect(screen.getByText(text.billing_unsaved)).toBeTruthy();
  fireEvent.click(button(text.billing_save));
  await waitFor(() => expect(screen.queryByText(text.billing_unsaved)).toBeNull());
  expect(put).toHaveBeenCalledTimes(2);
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
    const catalog = hasDefaults ? tieredCatalog : {};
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
    if (hasDefaults) {
      openCatalog();
      expect(table(text.price_official).getByText('长上下文 ≥ 272,001')).toBeTruthy();
    }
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
  { models: {}, defaults, long_context_defaults: { alpha: zero } },
  { models: {}, defaults, long_context_defaults: { alpha: { ...longRate, 'min-input-tokens': 0 } } },
  { models: {}, defaults, long_context_defaults: { alpha: longRate, ALPHA: longRate } },
  { models: {}, media_defaults: { alpha: { kind: 'live', video: -1 } } },
  { models: {}, media_defaults: { alpha: { kind: 'image' }, ' ALPHA ': { kind: 'live' } } },
  { models: {}, media_defaults: { alpha: { kind: 'image', reference: 'false' } } },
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

const billingSwitch = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });

it('never submits a pending draft to a different connection with the same revision', async () => {
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockResolvedValue(priced);
  const patch = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  const read = await renderPrices(priced);
  change(model(), 'alpha');
  change(fields()[0], '123');
  seedCosts();
  fireEvent.click(button(text.billing_title));
  fireEvent.click(billingSwitch(text.billing_accelerated));
  expect(screen.getByText(text.billing_unsaved)).toBeTruthy();

  let finish!: (value: UsagePricesResponse) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  await act(async () => {
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }));
  });
  expect(screen.queryByRole('button', { name: text.billing_save })).toBeNull();
  fireEvent.click(button(cn.common.save));
  expect(put).not.toHaveBeenCalled();
  expect(screen.queryByText(text.billing_unsaved)).toBeNull();
  expect(model().value).toBe('');
  expect(model().disabled).toBe(true);
  expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
  expect(patch).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => finish({ ...priced, billing: { ...billing, 'long-context': false } }));
  fireEvent.click(button(text.billing_title));
  expect(billingSwitch(text.billing_long).checked).toBe(false);
  expect(billingSwitch(text.billing_accelerated).checked).toBe(false);
  expect(button(text.billing_save).hasAttribute('disabled')).toBe(true);
});

it('does not acknowledge a billing write when the server returns the old rules', async () => {
  const read = await renderPrices(priced);
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockResolvedValue(priced);
  fireEvent.click(button(text.billing_title));
  fireEvent.click(billingSwitch(text.billing_accelerated));
  fireEvent.click(button(text.billing_save));
  await waitFor(() => expect(model().disabled).toBe(false));
  expect(useNotificationStore.getState().showNotification).toHaveBeenCalledWith(
    text.price_invalid_response,
    'error'
  );
  expect(screen.getByText(text.billing_unsaved)).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
  expect(put).toHaveBeenCalledOnce();
});

it('invalidates cached credential costs on a billing conflict and retains the draft on read errors', async () => {
  const read = await renderPrices(priced);
  seedCosts();
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockRejectedValue({ status: 409 });
  fireEvent.click(button(text.billing_title));
  fireEvent.click(billingSwitch(text.billing_accelerated));
  fireEvent.click(button(text.billing_save));
  await screen.findByText(text.billing_conflict);
  read.mockRejectedValueOnce(new Error('fixture error'));
  fireEvent.click(button(text.billing_reload));
  await screen.findByText('fixture error');
  expect(screen.getByText(text.billing_unsaved)).toBeTruthy();
  expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
  read.mockResolvedValue({ ...priced, billing_revision: 'r2' });
  fireEvent.click(button(cn.usage_workspace.retry));
  await waitFor(() => expect(screen.queryByText(text.billing_conflict)).toBeNull());
  expect(screen.queryByText(text.billing_unsaved)).toBeNull();
  expect(put).toHaveBeenCalledOnce();
});

it('shows the standard tier boundary with the default billing switches', async () => {
  await renderPrices(priced);
  change(model(), 'alpha');
  expect(screen.getByText(/当前使用官方分档价.*≥ 272,001/)).toBeTruthy();
});

it('keeps an untouched override row from conflicting with a later revision', async () => {
  const read = await renderPrices(priced);
  change(model(), 'alpha');
  fireEvent.click(button(text.billing_title));
  change(screen.getByRole('spinbutton', { name: text.billing_priority }), '0');
  fireEvent.click(button(cn.common.add));
  expect(screen.queryByText(text.billing_unsaved)).toBeNull();
  vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  read.mockResolvedValue({
    ...priced,
    billing_revision: 'r2',
    billing: { ...billing, accelerated: true },
  });
  fireEvent.click(button(cn.common.save));
  await waitFor(() => expect(model().value).toBe(''));
  expect(screen.queryByText(text.billing_conflict)).toBeNull();
  expect(screen.queryByText(text.billing_unsaved)).toBeNull();
  expect(billingSwitch(text.billing_accelerated).checked).toBe(true);
});

it('does not overwrite a newer catalog read with a delayed successful billing response', async () => {
  const read = vi.spyOn(usageApi, 'getUsagePrices').mockResolvedValue(priced);
  const next = { ...priced, billing_revision: 'r2', billing: { ...billing, accelerated: true } };
  const newer = { ...next, billing_revision: 'r3', models: { concurrent: zero }, billing };
  let finish!: (value: UsagePricesResponse) => void;
  const put = vi.spyOn(usageApi, 'putUsageBilling').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const { rerender } = render(<Pricing />);
  fireEvent.click(await screen.findByRole('button', { name: text.billing_title }));
  fireEvent.click(billingSwitch(text.billing_accelerated));
  fireEvent.click(button(text.billing_save));
  read.mockResolvedValue(newer);
  rerender(<Pricing timeRange="7d" />);
  await screen.findByText('concurrent');
  await act(async () => finish(next));
  expect(screen.getByText('concurrent')).toBeTruthy();
  expect(billingSwitch(text.billing_accelerated).checked).toBe(false);
  expect(put).toHaveBeenCalledOnce();
});

it('forgets unsupported price endpoints and old reads on a different connection', async () => {
  const read = vi
    .spyOn(usageApi, 'getUsagePrices')
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValue(priced);
  render(<Pricing />);
  await screen.findByText(text.state_unsupported);
  act(() => useAuthStore.setState({ apiBase: 'fixture-next' }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('button', { name: text.billing_title })).toBeTruthy();
});

it('offers the speed-only rate without suggesting a free standard price', async () => {
  const speedOnly = {
    ...priced,
    defaults: {},
    long_context_defaults: {},
    ultrafast_defaults: {},
  };
  const read = await renderPrices(speedOnly);
  change(model(), 'alpha');
  expect(values()).toEqual(['', '', '']);
  expect(screen.queryByText(text.price_active_official)).toBeNull();
  fireEvent.click(button(new RegExp(text.price_catalog)));
  fireEvent.click(button('Fast'));
  fireEvent.click(button(text.price_use_short));
  expect(values()).toEqual(['4', '12', '0.5']);
  vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  read.mockResolvedValue({ ...speedOnly, models: { alpha: rate(4, 12, 0.5) } });
  fireEvent.click(button(cn.common.save));
  await screen.findByText(text.price_overridden);
  expect(button(text.price_restore)).toBeTruthy();
});

it('ignores the original price read when switching connections during loading', async () => {
  let finish!: (value: UsagePricesResponse) => void;
  const read = vi
    .spyOn(usageApi, 'getUsagePrices')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValue({ ...priced, models: { next: zero } });
  render(<Pricing />);
  const signal = read.mock.calls[0][0]?.signal;
  act(() =>
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
  );
  expect(signal?.aborted).toBe(true);
  await screen.findByText('next');
  await act(async () => finish({ ...priced, models: { old: zero } }));
  expect(screen.queryByText('old')).toBeNull();
  expect(screen.getByText('next')).toBeTruthy();
});

it('preserves pending edits on a transient status change within the same connection', async () => {
  await renderPrices(priced);
  fireEvent.click(button(text.billing_title));
  fireEvent.click(billingSwitch(text.billing_long));
  act(() => useAuthStore.setState({ connectionStatus: originalAuth.connectionStatus }));
  await act(async () => {
    useAuthStore.setState({ connectionStatus: 'connected' });
  });
  expect(screen.getByText(text.billing_unsaved)).toBeTruthy();
});

it.each([
  ['a new billing revision', { billing_revision: 'r2', billing: { ...billing, accelerated: true } }],
  ['a remote custom price edit on the same revision', { models: { alpha: zero } }],
  ['a new official catalog', { defaults_as_of: '2026-12-15', defaults: { alpha: zero } }],
  ['a new media catalog', mediaCatalog],
] as const)('invalidates cached credential costs after observing %s', async (_, change) => {
  const first = { ...priced, defaults_as_of: '2026-12-14' };
  const read = vi.spyOn(usageApi, 'getUsagePrices').mockResolvedValue(first);
  const { rerender } = render(<Pricing />);
  await screen.findByRole('button', { name: text.billing_title });
  seedCosts();
  rerender(<Pricing timeRange="7d" />);
  await waitFor(() => expect(model().disabled).toBe(false));
  expect(useUsageStatsStore.getState().authsRefreshedAt).not.toBeNull();
  read.mockResolvedValue({ ...first, ...change });
  rerender(<Pricing timeRange="24h" />);
  await waitFor(() => expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull());
  expect(read).toHaveBeenCalledTimes(3);
});

it('keeps file audio token, minute and character prices separate', async () => {
  const read = await renderPrices({
    models: {},
    media_defaults: {
      'gpt-transcribe': { kind: 'speech', active: 0.0045 },
      'tts-1': { kind: 'audio', character_input: 15 },
      'gpt-4o-mini-tts': { kind: 'audio', text_input: 0.6, audio_output: 12 },
    },
  });
  fireEvent.click(button(new RegExp(text.media_billing.catalog)));
  expect(table(text.media_billing.character_unit).getByText('15')).toBeTruthy();
  expect(table(text.media_billing.minute_unit).getByText('0.0045')).toBeTruthy();
  expect(table(text.price_unit).getByText('12')).toBeTruthy();
  expect(table(text.price_unit).queryByText('tts-1')).toBeNull();
  read.mockRestore();
});
