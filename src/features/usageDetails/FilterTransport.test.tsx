import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';
import { useUsageStatsStore } from '@/stores/useUsageStatsStore';
import type { UsageAuthsResponse, UsageDetailsResponse } from '@/types';
import { RequestEventsDetailsCard } from './RequestHistory';
import type { RequestEventsDetailsCardProps } from './rows';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const email = 'desk@example.invalid';
const encoded = btoa(email).replace(/=+$/, '');
const props: RequestEventsDetailsCardProps = {
  active: true,
  availabilityStatus: 'ready',
  loading: false,
  range: {},
  availableModels: [],
  availableSources: [email],
  authSummaries: [],
  geminiKeys: [],
  interactionsKeys: [],
  claudeConfigs: [],
  codexConfigs: [],
  vertexConfigs: [],
  openaiProviders: [],
};
const upgraded = { source_header_supported: true, items: [] };
const source = 'usage_stats.request_events_filter_source';
const auth = 'usage_stats.request_events_filter_auth_index';
const authSearch = 'usage_stats.request_events_credential_search';
const more = 'detail_desk.more';
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const get = () => vi.mocked(apiClient.get);
const calls = (path: string) =>
  get().mock.calls.filter(([url]) => url === path).map(([, config]) => config);

function delayDetails() {
  let resolve!: (response: UsageDetailsResponse) => void;
  get().mockReturnValueOnce(
    new Promise<UsageDetailsResponse>((done) => {
      resolve = done;
    })
  );
  return (response: UsageDetailsResponse) => act(async () => resolve(response));
}

const initialGeneration = useAuthStore.getState().connectionGeneration;
beforeEach(() => {
  vi.useFakeTimers();
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
    if (url === '/usage/details') return { ...upgraded, source_header_applied: true };
    if (url === '/usage/auths') return { auths: [] };
    return { items: [] };
  });
});
afterEach(() => {
  cleanup();
  useAuthStore.setState({ connectionGeneration: initialGeneration });
  vi.useRealTimers();
});

it('waits for the first details response before sending picker text or selecting a source', async () => {
  const finish = delayDetails();
  render(<RequestEventsDetailsCard {...props} />, { wrapper: StrictMode });
  await settle();
  click(more);
  expect(button(source).disabled).toBe(true);
  click(auth);
  type(authSearch, email);
  await settle(400);
  expect(calls('/usage/auths')).toHaveLength(0);
  expect(calls('/usage/details')).toHaveLength(1);

  await finish(upgraded);
  await settle(310);
  expect(calls('/usage/auths')).toHaveLength(1);
  expect(calls('/usage/auths')[0]?.headers?.['X-CPA-Usage-Search']).toBe(encoded);
  click(source);
  type('usage_stats.request_events_source_search', email);
  await settle(310);
  expect(calls('/usage/facets').pop()?.headers?.['X-CPA-Usage-Search']).toBe(encoded);
  fireEvent.click(screen.getByRole('option', { name: email }));
  await settle();
  expect(calls('/usage/details').pop()?.headers?.['X-CPA-Usage-Source']).toBe(encoded);
  for (const [, config] of get().mock.calls) {
    expect(config?.params).not.toHaveProperty('q');
    expect(config?.params).not.toHaveProperty('source');
    expect(JSON.stringify(config?.params)).not.toContain(email);
  }
});

it('keeps the legacy query transport only after a successful legacy response', async () => {
  const finish = delayDetails();
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(auth);
  type(authSearch, email);
  await settle(400);
  expect(calls('/usage/auths')).toHaveLength(0);
  await finish({ items: [] });
  await settle(310);
  expect(calls('/usage/auths')[0]?.params).toMatchObject({ q: email });
  click(more);
  click(source);
  type('usage_stats.request_events_source_search', email);
  await settle(310);
  expect(calls('/usage/facets').pop()?.params).toMatchObject({ q: email });
  get().mockResolvedValueOnce({ items: [] });
  fireEvent.click(screen.getByRole('option', { name: email }));
  await settle();
  expect(calls('/usage/details').pop()?.params).toMatchObject({ source: email });
});

it('does not treat failed or still pending reads after a server change as legacy support', async () => {
  get().mockResolvedValueOnce({ items: [] });
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(auth);
  type(authSearch, 'previous');
  await settle(150);
  get().mockRejectedValueOnce(new Error('offline fixture'));
  act(() => useAuthStore.setState({ connectionGeneration: initialGeneration + 1 }));
  await settle();
  expect(screen.getByRole('alert')).toBeTruthy();
  click(more);
  expect(button(source).disabled).toBe(true);
  click(auth);
  type(authSearch, email);
  await settle(310);
  expect(calls('/usage/auths')).toHaveLength(0);
  const finish = delayDetails();
  click('usage_stats.refresh');
  await settle();
  click(auth);
  type(authSearch, email);
  await settle(400);
  expect(calls('/usage/auths')).toHaveLength(0);
  await finish(upgraded);
  await settle(310);
  expect(calls('/usage/auths')).toHaveLength(1);
  expect(calls('/usage/auths')[0]?.headers?.['X-CPA-Usage-Search']).toBe(encoded);
  expect(calls('/usage/auths')[0]?.params).not.toHaveProperty('q');
});

it('upgrades a retained legacy source when the server starts supporting headers', async () => {
  get().mockResolvedValueOnce({ items: [] });
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(more);
  click(source);
  get().mockResolvedValueOnce(upgraded);
  fireEvent.click(screen.getByRole('option', { name: email }));
  await settle();
  expect(calls('/usage/details')[1]?.params).toMatchObject({ source: email });
  click('usage_stats.refresh');
  await settle();
  const subsequent = calls('/usage/details').slice(2);
  expect(subsequent.length).toBeGreaterThan(0);
  for (const request of subsequent) {
    expect(request?.params).not.toHaveProperty('source');
    expect(request?.headers?.['X-CPA-Usage-Source']).toBe(encoded);
  }
});

it('keeps current server matches by parent channel and management ID, ignoring late results', async () => {
  const east = { auth_index: '0123456789abcdef', label: 'Sable Entry' };
  const west = { auth_index: 'fedcba9876543210', label: 'Copper Entry' };
  const local = { auth_index: '2323232323232323', label: 'Unrelated' };
  render(<RequestEventsDetailsCard {...props} authSummaries={[east, local]} />);
  await settle();
  const pagination = { enabled: true };
  get().mockResolvedValueOnce({ auths: [east, west], pagination, search_applied: true });
  click(auth);
  type(authSearch, 'Violet District');
  await settle(310);
  const labels = () => screen.getAllByRole('option').map((option) => option.textContent);
  expect(labels()).toEqual(['usage_stats.filter_all', east.label, west.label]);

  let finish!: (value: UsageAuthsResponse) => void;
  get().mockReturnValueOnce(
    new Promise<UsageAuthsResponse>((resolve) => {
      finish = resolve;
    })
  );
  type(authSearch, 'previous-id');
  await settle(310);
  expect(labels()).toEqual(['usage_stats.filter_all']);
  get().mockResolvedValueOnce({ auths: [west], pagination, search_applied: true });
  type(authSearch, 'management-id');
  expect(calls('/usage/auths')[1]?.signal?.aborted).toBe(true);
  await settle(310);
  await act(async () => finish({ auths: [east], pagination, search_applied: true }));
  expect(labels()).toEqual(['usage_stats.filter_all', west.label]);
  fireEvent.click(screen.getByRole('option', { name: west.label }));
  await settle();
  expect(calls('/usage/details').pop()?.params).toMatchObject({ auth_index: west.auth_index });
  expect(button(auth).textContent).toBe(west.label);
});

it('still filters an unpaged legacy credential list that ignores the search term', async () => {
  get().mockResolvedValueOnce({ items: [] });
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  get().mockResolvedValueOnce({
    auths: [
      { auth_index: 'abc1', label: 'Jade' },
      { auth_index: 'abc2', label: 'Ruby' },
    ],
  });
  click(auth);
  type(authSearch, 'jade');
  await settle(310);
  expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual([
    'usage_stats.filter_all',
    'Jade',
  ]);
});

it('keeps paged legacy matches sent via q without a header confirmation', async () => {
  get().mockResolvedValueOnce({ items: [] });
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  get().mockResolvedValueOnce({
    pagination: { enabled: true },
    auths: [{ auth_index: '0123456789abcdef', label: 'Child' }],
  });
  click(auth);
  type(authSearch, 'parent');
  await settle(310);
  expect(calls('/usage/auths')[0]?.params).toMatchObject({ q: 'parent' });
  expect(screen.getByRole('option', { name: 'Child' })).toBeTruthy();
});

it('rejects an unconfirmed paged credential result while retaining local matches', async () => {
  const local = { auth_index: '0123456789abcdef', label: 'Local team' };
  const remote = { auth_index: 'fedcba9876543210', label: 'Unrelated' };
  render(<RequestEventsDetailsCard {...props} authSummaries={[local]} />);
  await settle();
  click(auth);
  get().mockResolvedValueOnce({ auths: [remote], pagination: { enabled: true } });
  type(authSearch, 'missing-parent');
  await settle(310);
  const field = screen.getByRole('textbox', { name: authSearch });
  fireEvent.keyDown(field, { key: 'Enter' });
  await settle();
  expect(calls('/usage/details')).toHaveLength(1);
  expect(screen.getAllByRole('option')).toHaveLength(1);

  get().mockResolvedValueOnce({ auths: [remote], search_applied: false });
  type(authSearch, 'local');
  await settle(310);
  expect(screen.queryByRole('option', { name: remote.label })).toBeNull();
  fireEvent.keyDown(field, { key: 'Enter' });
  await settle();
  expect(calls('/usage/details').pop()?.params).toMatchObject({ auth_index: local.auth_index });
});

it('verifies caller searches before Enter can select a returned key', async () => {
  const caller = 'detail_desk.caller';
  const field = 'detail_desk.caller_search';
  const item = { value: 'a'.repeat(32), label: 'Indigo · ••••9876', total_requests: 1 };
  const response = { kind: 'caller', items: [item], total: 1 };
  get().mockResolvedValueOnce({ ...upgraded, caller_filter_supported: true });
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
  click(caller);
  get().mockResolvedValueOnce(response);
  type(field, 'unrelated');
  await settle(260);
  const input = screen.getByRole('textbox', { name: field });
  fireEvent.keyDown(input, { key: 'Enter' });
  await settle();
  expect(calls('/usage/details')).toHaveLength(1);
  expect(screen.queryByRole('option', { name: item.label })).toBeNull();
  get().mockResolvedValueOnce({ ...response, search_applied: true });
  type(field, 'indigo');
  await settle(260);
  get().mockResolvedValueOnce({
    ...upgraded,
    caller_filter_supported: true,
    caller_filter_applied: true,
  });
  fireEvent.keyDown(input, { key: 'Enter' });
  await settle();
  expect(calls('/usage/details').pop()?.params).toMatchObject({ caller_id: item.value });
});

it('keeps the initial source page but ignores unconfirmed keyword responses', async () => {
  const field = 'usage_stats.request_events_source_search';
  const remote = 'remote@example.invalid';
  const items = [{ value: remote }];
  render(<RequestEventsDetailsCard {...props} availableSources={[]} />);
  await settle();
  get().mockResolvedValueOnce({ kind: 'source', items: [{ value: email }] });
  click(more);
  await settle(310);
  click(source);
  get().mockResolvedValueOnce({ kind: 'source', items, search_applied: 'true' });
  type(field, 'example');
  await settle(310);
  expect(screen.getByRole('option', { name: email })).toBeTruthy();
  expect(screen.queryByRole('option', { name: remote })).toBeNull();
  get().mockResolvedValueOnce({ kind: 'source', items, search_applied: true });
  type(field, 'remote');
  await settle(310);
  fireEvent.click(screen.getByRole('option', { name: remote }));
  await settle();
  expect(calls('/usage/details').pop()?.headers?.['X-CPA-Usage-Source']).toBe(
    btoa(remote).replace(/=+$/, '')
  );
});
