import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usageApi } from '@/services/api/usage';
import { normalizeUsageDetail, useUsageStatsStore } from '@/stores/useUsageStatsStore';
import type { UsageFacetsResponse } from '@/types';
import { indexSources } from './filterOptions';
import { RequestEventsDetailsCard } from './RequestHistory';
import { useEventRows, type RequestEventsDetailsCardProps } from './rows';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const props: RequestEventsDetailsCardProps = {
  active: true,
  availabilityStatus: 'ready',
  loading: false,
  range: {},
  availableModels: [],
  availableSources: [],
  authSummaries: [],
  geminiKeys: [],
  interactionsKeys: [],
  claudeConfigs: [],
  codexConfigs: [],
  vertexConfigs: [],
  openaiProviders: [],
};
const more = 'detail_desk.more';
const source = 'usage_stats.request_events_filter_source';
const sourceSearch = 'usage_stats.request_events_source_search';
const auth = 'usage_stats.request_events_filter_auth_index';
const caller = 'detail_desk.caller';
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const input = (name: string) => screen.getByRole('textbox', { name });
const option = (name: string) => screen.getByRole('option', { name });
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const key = (name: string, key: string) => fireEvent.keyDown(input(name), { key });
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [] });
  vi.spyOn(usageApi, 'getUsageAuths').mockResolvedValue({ auths: [] });
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({ items: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('retains opaque IDs only for current sources, including distinct originals with the same mask', () => {
  const keep = 'ab***cd';
  const removed = 'ab...cd';
  let ids = indexSources(new Set([keep, removed]));
  const stable = ids.bySource.get(keep);
  const retired = ids.bySource.get(removed);
  expect(stable).not.toBe(retired);
  expect(indexSources(new Set([removed, keep]), ids)).toBe(ids);
  for (let i = 0; i < 500; i++) {
    const incoming = 'fixture-' + i;
    ids = indexSources(new Set([incoming, keep]), ids);
    expect(ids.bySource.size).toBe(2);
    expect(ids.bySource.get(keep)).toBe(stable);
    expect(ids.bySource.get(incoming)).not.toBe(retired);
  }
  expect(ids.bySource.has(removed)).toBe(false);
  expect([...ids.bySource.values()].join()).not.toMatch(/fixture|ab|cd/);
});

it('keeps the highlighted source when remote suggestions move it to another position', async () => {
  const details = vi
    .mocked(usageApi.getUsageDetails)
    .mockResolvedValue({ items: [{ model: 'example', source: 'local.json' }] });
  vi.mocked(usageApi.getUsageFacets).mockImplementation(async (query) => ({
    items: query?.q ? [{ value: 'remote.json' }, { value: 'local.json' }] : [],
  }));
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(more);
  click(source);
  type(sourceSearch, 'json');
  key(sourceSearch, 'ArrowDown');
  const highlighted = () =>
    document.getElementById(input(sourceSearch).getAttribute('aria-activedescendant')!);
  expect(highlighted()).toBe(option('local.json'));
  await settle(310);
  expect(screen.getAllByRole('option')[1]).toBe(option('remote.json'));
  expect(highlighted()).toBe(option('local.json'));
  key(sourceSearch, 'Enter');
  await settle();
  expect(details.mock.lastCall?.[0]?.source).toBe('local.json');
  click(source);
  type(sourceSearch, 'remote');
  await settle(310);
  expect(button(source).textContent).toBe('local.json');
  expect(screen.queryByRole('option', { name: 'local.json' })).toBeNull();
  key(sourceSearch, 'Enter');
  await settle();
  expect(details.mock.lastCall?.[0]?.source).toBe('remote.json');
});

it('keeps the selected credential on the trigger without making it the first search result', async () => {
  const field = 'usage_stats.request_events_credential_search';
  render(
    <RequestEventsDetailsCard
      {...props}
      authSummaries={[
        { auth_index: 'abc1', label: 'Jade' },
        { auth_index: 'abc2', label: 'Ruby' },
      ]}
    />
  );
  await settle();
  click(auth);
  fireEvent.click(option('Jade'));
  await settle();
  click(auth);
  type(field, 'ruby');
  await settle(310);
  expect(button(auth).textContent).toBe('Jade');
  expect(screen.getAllByRole('option').map((el) => el.textContent)).toEqual([
    'usage_stats.filter_all',
    'Ruby',
  ]);
  key(field, 'Enter');
  await settle();
  expect(vi.mocked(usageApi.getUsageDetails).mock.lastCall?.[0]?.auth_index).toBe('abc2');
});

it('never offers masked callers as upstream credentials, even when their index is shared', async () => {
  const id = '1234567890abcdef';
  const labels = ['Coral · ••••1234', 'Indigo · ••••1234'];
  const items = labels.map((name) => ({
    auth_index: id,
    source: name,
    source_masked: true,
    model: 'fixture',
  }));
  const details = vi.mocked(usageApi.getUsageDetails).mockResolvedValue({ items });
  render(
    <RequestEventsDetailsCard {...props} authSummaries={[{ auth_index: id, label: labels[1] }]} />
  );
  await settle();
  click(auth);
  const fallback = 'usage_stats.credential_name · …cdef';
  expect(option(fallback)).toBeTruthy();
  expect(screen.getByRole('listbox').textContent).not.toMatch(/Indigo|Coral/);
  const field = 'usage_stats.request_events_credential_search';
  type(field, 'Indigo');
  await settle(310);
  key(field, 'Enter');
  await settle();
  expect(details).toHaveBeenCalledOnce();
  type(field, id);
  key(field, 'Enter');
  await settle();
  expect(details.mock.lastCall?.[0]?.auth_index).toBe(id);
});

it('uses the exact credential index without resolving a masked source against a channel prefix', () => {
  const id = '1234567890abcdef';
  const masked = normalizeUsageDetail(
    { auth_index: id, source: 'opaque.png', source_masked: true },
    0
  );
  const data = {
    ...props,
    geminiKeys: [{ apiKey: 'fixture-key', prefix: 'opaque.png', channelName: 'Wrong channel' }],
  };
  const { result, rerender } = renderHook(
    (label: string) =>
      useEventRows({ ...data, authSummaries: [{ auth_index: id, label }] }, [masked], true),
    { initialProps: 'Indigo · ••••1234' }
  );
  expect(result.current.rows[0]).toMatchObject({
    authIndex: id,
    source: 'usage_stats.credential_name · …cdef',
    sourceRaw: '-',
    sourceFilterValue: '',
    sourceType: '',
  });
  rerender('Actual channel');
  expect(result.current.rows[0].source).toBe('Actual channel');
});

it('keeps a usable source on another row of the same credential', async () => {
  const id = '1234567890abcdef';
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    items: [
      { auth_index: id, source: 'display-only', source_masked: true },
      { auth_index: id, source: 'actual@example.invalid' },
      { auth_index: id, source: '••••', source_masked: true },
    ],
  });
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(auth);
  expect(screen.getAllByRole('option').map((el) => el.textContent)).toEqual([
    'usage_stats.filter_all',
    'actual@example.invalid',
  ]);
  click(more);
  click(source);
  expect(option('actual@example.invalid')).toBeTruthy();
  expect(screen.getAllByRole('option')).toHaveLength(2);
});

it('shows a failed caller lookup while retaining the applied label and filter', async () => {
  const field = 'detail_desk.caller_search';
  const details = vi.mocked(usageApi.getUsageDetails).mockResolvedValue({
    items: [],
    caller_filter_supported: true,
    caller_filter_applied: true,
  });
  const north = { value: 'a'.repeat(32), label: 'North' };
  vi.mocked(usageApi.getUsageFacets)
    .mockResolvedValueOnce({ kind: 'caller', items: [north], total: 1 })
    .mockRejectedValue(new Error('fixture failure'));
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(caller);
  await settle(1);
  fireEvent.click(option('North'));
  await settle();
  click(caller);
  type(field, 'South');
  await settle(260);
  expect(button(caller).textContent).toBe('North');
  expect(screen.getByText('detail_desk.caller_error')).toBeTruthy();
  expect(screen.getAllByRole('option')).toHaveLength(1);
  key(field, 'Enter');
  await settle();
  expect(screen.getByRole('listbox')).toBeTruthy();
  expect(details).toHaveBeenCalledTimes(2);
  expect(details.mock.lastCall?.[0]?.caller_id).toBe(north.value);
  key(field, 'Escape');
  expect(button(caller).textContent).toBe('North');
  click(caller);
  await settle(1);
  expect(screen.getByText('detail_desk.caller_error')).toBeTruthy();
  key(field, 'Enter');
  expect(button(caller).textContent).toBe('North');
  fireEvent.click(option('usage_stats.filter_all'));
  await settle();
  expect(details.mock.lastCall?.[0]).not.toHaveProperty('caller_id');
});

it('resolves an immediate channel search even when the initial source page arrives last', async () => {
  const fixture = 'sk-only-a-test-fixture';
  let finish!: (value: UsageFacetsResponse) => void;
  const facets = vi.mocked(usageApi.getUsageFacets).mockImplementation(async (query) =>
    query?.q
      ? { items: [] }
      : new Promise<UsageFacetsResponse>((resolve) => {
          finish = resolve;
        })
  );
  render(
    <RequestEventsDetailsCard {...props} geminiKeys={[{ apiKey: fixture, channelName: 'West' }]} />,
    { wrapper: StrictMode }
  );
  await settle(800);
  expect(facets).not.toHaveBeenCalled();
  click(more);
  click(source);
  type(sourceSearch, 'West');
  await settle(310);
  expect(facets.mock.calls.map(([q]) => q?.q)).toEqual(['', 'West']);
  expect(button(source).getAttribute('aria-busy')).toBe('true');
  await act(async () => finish({ items: [{ value: fixture }] }));
  expect(screen.getByRole('listbox').innerHTML).not.toContain(fixture);
  expect(option('West')).toBeTruthy();
  key(sourceSearch, 'Enter');
  await settle();
  expect(vi.mocked(usageApi.getUsageDetails).mock.lastCall?.[0]?.source).toBe(fixture);
  await settle(310);
  expect(facets).toHaveBeenCalledTimes(2);
});

it('cancels only the obsolete lookup while typing and both requests on range change or collapse', async () => {
  const pending: ((response: UsageFacetsResponse) => void)[] = [];
  const facets = vi
    .mocked(usageApi.getUsageFacets)
    .mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
  const aborted = () => facets.mock.calls.map(([, options]) => options?.signal?.aborted);
  const view = render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(more);
  click(source);
  type(sourceSearch, 'old');
  await settle(310);
  type(sourceSearch, 'json');
  expect(aborted()).toEqual([false, true]);
  await settle(310);
  await act(async () => pending[1]({ items: [{ value: 'old.json' }] }));
  expect(screen.queryByRole('option', { name: 'old.json' })).toBeNull();
  view.rerender(<RequestEventsDetailsCard {...props} range={{ from: '2026-10-01T00:00:00Z' }} />);
  expect(aborted()).toEqual([true, true, true]);
  await settle(310);
  await act(async () => {
    pending[0]({ items: [{ value: 'stale.json' }] });
    pending[2]({ items: [{ value: 'stale.json' }] });
  });
  expect(screen.queryByRole('option', { name: 'stale.json' })).toBeNull();
  click(more);
  await settle(310);
  expect(aborted()).toEqual([true, true, true, true, true]);
});
