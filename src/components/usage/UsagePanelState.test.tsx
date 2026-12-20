import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UsagePage } from '@/pages/UsagePage';
import i18n from '@/i18n';
import { providersApi } from '@/services/api';
import { usageApi } from '@/services/api/usage';
import { useAuthStore, useConfigStore } from '@/stores';
import type { OpenAIProviderConfig, UsagePricesResponse } from '@/types';
import { effectiveUsageModelPrices } from '@/utils/usage';
import { PriceSettingsCard } from './PriceSettingsCard';

vi.mock('@/features/traffic/TrafficCards', () => ({ TrafficCards: () => null }));
vi.mock('./RequestEventsDetailsCard', () => ({
  RequestEventsDetailsCard: ({
    active,
    openaiProviders,
  }: {
    active: boolean;
    openaiProviders: OpenAIProviderConfig[];
  }) => (
    <output data-testid="event-providers" data-active={active}>
      {openaiProviders.map((provider) => provider.name).join(',')}
    </output>
  ),
}));

const originalAuth = useAuthStore.getState();
const originalConfig = useConfigStore.getState().config;
const t = (key: string) => i18n.t('usage_stats.' + key);
const rate = (input: number, output: number, cached: number) => ({
  'input-per-million': input,
  'output-per-million': output,
  'cached-input-per-million': cached,
});
const prices: UsagePricesResponse = {
  models: { custom: rate(2, 4, 1) },
  defaults: { alpha: rate(1, 5, 0.1) },
  fast_defaults: { alpha: rate(4, 9, 1) },
};
const provider = (name: string): OpenAIProviderConfig => ({ name, baseUrl: '', apiKeyEntries: [] });
const change = (node: HTMLElement, value: string) => fireEvent.change(node, { target: { value } });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tab = (key: string) => screen.getByRole('tab', { name: i18n.t('usage_workspace.' + key) });
const model = () => screen.getByLabelText<HTMLInputElement>(t('model_name'));
const fields = () => screen.getAllByRole<HTMLInputElement>('spinbutton');
const amounts = () => fields().map((field) => field.value);
const priceCard = (data: UsagePricesResponse, active = true) => (
  <PriceSettingsCard
    active={active}
    modelNames={['alpha', 'custom']}
    modelPrices={effectiveUsageModelPrices(data)}
    resource={{ status: 'ready', data, error: '' }}
    legacyImportAvailable={false}
    onChanged={vi.fn()}
  />
);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  localStorage.clear();
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'fixture' });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(usageApi, 'getUsageMeta').mockResolvedValue({ usage: { enabled: false } });
  vi.spyOn(usageApi, 'getUsagePrices').mockResolvedValue(prices);
  vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({});
  vi.spyOn(providersApi, 'getOpenAIProviders').mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useAuthStore.setState(originalAuth);
  useConfigStore.setState({ config: originalConfig });
  localStorage.clear();
});

it('restores an unsaved form after hiding the price tool but resets the catalog search and speed', () => {
  const view = render(priceCard(prices));
  const catalog = new RegExp(t('price_catalog'));
  fireEvent.click(button(catalog));
  fireEvent.click(button('Fast'));
  change(screen.getByRole('searchbox', { name: t('price_search') }), 'alp');
  fireEvent.click(button(t('price_use_official')));
  expect(amounts()).toEqual(['4', '9', '1']);
  change(fields()[1], '12');
  view.rerender(priceCard(prices, false));
  expect(screen.queryByLabelText(t('model_name'))).toBeNull();
  view.rerender(priceCard(prices));
  expect(model().value).toBe('alpha');
  expect(amounts()).toEqual(['4', '12', '1']);
  expect(button(catalog).getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button(catalog));
  expect(button('Standard').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole<HTMLInputElement>('searchbox', { name: t('price_search') }).value).toBe(
    ''
  );
  expect(usageApi.patchUsagePrices).not.toHaveBeenCalled();
});

it('keeps a changed zero while refreshing untouched fields and clears the form on a new connection', () => {
  const view = render(priceCard(prices));
  change(model(), ' ALPHA ');
  change(fields()[1], '0');
  view.rerender(priceCard({ ...prices, defaults: { alpha: rate(3, 10, 0.25) } }));
  expect(amounts()).toEqual(['3', '0', '0.25']);
  act(() =>
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
  );
  expect(model().value).toBe('');
  expect(amounts()).toEqual(['', '', '']);
  expect(usageApi.patchUsagePrices).not.toHaveBeenCalled();
});

it('opens event providers only on demand, retains their panel and rejects a stale provider response', async () => {
  let finish!: (value: OpenAIProviderConfig[]) => void;
  const lookup = vi
    .mocked(providersApi.getOpenAIProviders)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    )
    .mockResolvedValueOnce([provider('new lookup')]);
  useConfigStore.setState({ config: { openaiCompatibility: [provider('initial')] } });
  render(<UsagePage />);
  await screen.findByText(t('state_disabled'));
  expect(lookup).not.toHaveBeenCalled();
  fireEvent.keyDown(tab('trends'), { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(tab('failures'));
  fireEvent.keyDown(tab('failures'), { key: 'Home' });
  expect(document.activeElement).toBe(tab('trends'));
  expect(lookup).not.toHaveBeenCalled();
  fireEvent.keyDown(tab('trends'), { key: 'ArrowRight' });
  const events = screen.getByTestId('event-providers');
  expect(events.textContent).toBe('initial');
  expect(events.dataset.active).toBe('true');
  fireEvent.keyDown(tab('events'), { key: 'End' });
  expect(events.dataset.active).toBe('false');
  await act(async () =>
    useConfigStore.setState({ config: { openaiCompatibility: [provider('next')] } })
  );
  expect(events.textContent).toBe('new lookup');
  await act(async () => finish([provider('old lookup')]));
  fireEvent.click(tab('events'));
  expect(screen.getByTestId('event-providers')).toBe(events);
  expect(events.textContent).toBe('new lookup');
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(usageApi.getUsageMeta).toHaveBeenCalledTimes(1);
  expect(usageApi.getUsagePrices).toHaveBeenCalledTimes(1);
});

it('normalizes saved chart lines, preserves the nine-line limit and falls back from invalid ranges', async () => {
  const linesKey = 'cli-proxy-usage-chart-lines-v1';
  const rangeKey = 'cli-proxy-usage-time-range-v1';
  const names = Array.from({ length: 11 }, (_, index) => 'model-' + index);
  localStorage.setItem(linesKey, JSON.stringify([null, ' ', ' model-0 ', 4, ...names]));
  localStorage.setItem(rangeKey, 'unsupported');
  render(<UsagePage />);
  await screen.findByText(t('state_disabled'));
  expect(JSON.parse(localStorage.getItem(linesKey)!)).toEqual(names.slice(0, 9));
  expect(localStorage.getItem(rangeKey)).toBe('24h');
  expect(button(t('range_24h')).getAttribute('aria-pressed')).toBe('true');
  expect(providersApi.getOpenAIProviders).not.toHaveBeenCalled();
});

it('performs one provider lookup when opening the events tab in StrictMode', async () => {
  render(
    <StrictMode>
      <UsagePage />
    </StrictMode>
  );
  await screen.findByText(t('state_disabled'));
  expect(providersApi.getOpenAIProviders).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(tab('events'));
  });
  expect(providersApi.getOpenAIProviders).toHaveBeenCalledTimes(1);
  fireEvent.click(tab('models'));
  fireEvent.click(tab('events'));
  expect(providersApi.getOpenAIProviders).toHaveBeenCalledTimes(1);
});
