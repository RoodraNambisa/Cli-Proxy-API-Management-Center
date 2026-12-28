import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usageApi } from '@/services/api/usage';
import { normalizeUsageDetail, useUsageStatsStore } from '@/stores/useUsageStatsStore';
import { RequestEventsDetailsCard } from './RequestHistory';
import type { RequestEventsDetailsCardProps } from './rows';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const auth = '1234567890abcdef';
const caller = 'abcdef1234567890abcdef1234567890';
const callerLabel = 'Team Blue · ••••1234';
const props: RequestEventsDetailsCardProps = {
  active: true,
  availabilityStatus: 'ready',
  loading: false,
  range: {},
  availableModels: ['north', 'south'],
  availableSources: [],
  authSummaries: [{ auth_index: auth, label: 'Upstream' }],
  geminiKeys: [],
  interactionsKeys: [],
  claudeConfigs: [],
  codexConfigs: [],
  vertexConfigs: [],
  openaiProviders: [],
};
const supported = {
  search_supported: true,
  request_id_supported: true,
  caller_filter_supported: true,
  execution_filters_supported: true,
  request_path_supported: true,
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const textbox = (name = 'detail_desk.search') =>
  screen.getByRole<HTMLInputElement>('textbox', { name });
const change = (value: string, name?: string) =>
  fireEvent.change(textbox(name), { target: { value } });
const click = (name: string) => fireEvent.click(button(name));
const pick = (name: string) => fireEvent.click(screen.getByRole('option', { name }));
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const requests = () => vi.mocked(usageApi.getUsageDetails);
const last = () => requests().mock.lastCall?.[0];
const exact = () =>
  fireEvent.click(screen.getByRole('checkbox', { name: 'detail_desk.only_request' }));
const draw = async () => {
  render(<RequestEventsDetailsCard {...props} />);
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({
    kind: 'caller',
    items: [{ value: caller, label: callerLabel, total_requests: 1 }],
    total: 1,
  });
  vi.spyOn(usageApi, 'getUsageAuths').mockResolvedValue({ auths: [] });
  vi.spyOn(usageApi, 'getUsageDetails').mockImplementation(async (query) => ({
    ...supported,
    search_applied: !!query?.search,
    caller_filter_applied: !!query?.caller_id,
    items: [
      {
        model: query?.search ? 'found' : 'original',
        auth_index: auth,
        request_id: query?.request_id,
        client_ip: query?.client_ip,
      },
    ],
  }));
});
afterEach(() => vi.useRealTimers());

it('submits a single composed term, hides stale rows, and supports Enter and Escape', async () => {
  await draw();
  expect(usageApi.getUsageFacets).not.toHaveBeenCalled();
  expect(screen.getByText('original')).toBeTruthy();
  fireEvent.compositionStart(textbox());
  change('cheng');
  await settle(501);
  expect(requests()).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('original')).toBeNull();
  expect(button('usage_stats.export_json').disabled).toBe(true);
  change('  城市  ');
  fireEvent.compositionEnd(textbox());
  await settle(299);
  expect(requests()).toHaveBeenCalledTimes(1);
  await settle(1);
  expect(last()?.search).toBe('城市');
  expect(screen.getByText('found')).toBeTruthy();
  change('client-184');
  fireEvent.keyDown(textbox(), { key: 'Enter' });
  await settle(350);
  expect(requests()).toHaveBeenCalledTimes(3);
  expect(last()?.search).toBe('client-184');
  fireEvent.keyDown(textbox(), { key: 'Escape' });
  await settle();
  expect(last()).not.toHaveProperty('search');
  expect(textbox().value).toBe('');
});

it('intersects a path and keyword with model, caller, upstream credential and result', async () => {
  await draw();
  change('Example');
  change('/v1/responses', 'usage_stats.request_path_filter');
  await settle(310);
  expect(requests()).toHaveBeenCalledTimes(2);
  click('usage_stats.request_events_filter_model');
  pick('north');
  await settle();
  click('detail_desk.caller');
  await settle(10);
  expect(document.body.textContent).not.toContain(caller);
  pick(callerLabel);
  await settle();
  const chosen = screen.getByRole('button', { name: 'detail_desk.caller' });
  expect(chosen.title).toBe(callerLabel);
  expect(chosen.textContent).toBe(callerLabel);
  expect(chosen.querySelector('span:last-child')?.textContent).toContain('••••1234');
  click('usage_stats.request_events_filter_auth_index');
  pick('Upstream');
  await settle();
  click('usage_stats.request_events_filter_result');
  pick('stats.failure');
  await settle();
  expect(last()).toMatchObject({
    search: 'Example',
    model: 'north',
    request_path: '/v1/responses',
    caller_id: caller,
    auth_index: auth,
    failed: true,
    offset: 0,
  });
  expect(last()).not.toHaveProperty('source');
  click('usage_stats.clear_filters');
  await settle(601);
  expect(last()).toEqual({ limit: 200, offset: 0, sort_by: 'created_at', sort_order: 'desc' });
});

it('intersects an exact IP with search, blocks invalid inputs and removes a collapsed filter', async () => {
  await draw();
  click('detail_desk.more');
  const label = 'network_settings.client_ip';
  change('case');
  change('192.0.2.999', label);
  await settle(400);
  expect(requests()).toHaveBeenCalledTimes(1);
  expect(screen.getByText('detail_desk.invalid_ip')).toBeTruthy();
  expect(button('usage_stats.export_json').disabled).toBe(true);
  change(' 2001:0DB8:0:0:0::9 ', label);
  await settle(299);
  expect(requests()).toHaveBeenCalledTimes(1);
  await settle(1);
  expect(last()).toMatchObject({ client_ip: '2001:db8::9', search: 'case' });
  expect(screen.getByText('found')).toBeTruthy();
  change('::ffff:192.0.2.9', label);
  fireEvent.keyDown(textbox(label), { key: 'Enter' });
  await settle();
  expect(last()?.client_ip).toBe('192.0.2.9');
  click('detail_desk.more');
  fireEvent.click(screen.getByText(/network_settings.client_ip · ::ffff:192/));
  await settle();
  expect(last()?.search).toBe('case');
  expect(last()).not.toHaveProperty('client_ip');
});

it('blocks rows from servers that silently ignore the client IP until the filter is cleared', async () => {
  await draw();
  click('detail_desk.more');
  for (const client_ip of ['192.0.2.2', undefined]) {
    requests().mockResolvedValueOnce({ ...supported, items: [{ model: 'unfiltered', client_ip }] });
    change('192.0.2.1', 'network_settings.client_ip');
    await settle(300);
    expect(screen.queryByText('unfiltered')).toBeNull();
    expect(screen.getByText('detail_desk.search_not_applied')).toBeTruthy();
    expect(button('usage_stats.export_csv').disabled).toBe(true);
    click('usage_stats.clear_filters');
    await settle();
    expect(screen.getByText('original')).toBeTruthy();
  }
});

it('exits indexed mode on an older server without replaying the ID in an unsupported mode', async () => {
  requests().mockResolvedValue({
    request_id_supported: true,
    items: [{ model: 'legacy', request_id: 'Legacy.A1' }],
  });
  await draw();
  expect(textbox().disabled).toBe(true);
  click('detail_desk.more');
  exact();
  await settle();
  change('Legacy.A1', 'detail_desk.exact_request');
  await settle(310);
  expect(last()?.request_id).toBe('Legacy.A1');
  exact();
  expect(textbox().disabled).toBe(true);
  await settle(310);
  expect(textbox().value).toBe('');
  expect(screen.getByText('legacy')).toBeTruthy();
  expect(last()).not.toHaveProperty('request_id');
  expect(requests().mock.calls.every(([q]) => !q?.search)).toBe(true);
});

it('blocks invalid UTF-8 byte lengths and unverified responses from exporting stale data', async () => {
  await draw();
  change('测'.repeat(86));
  await settle(400);
  expect(requests()).toHaveBeenCalledTimes(1);
  expect(button('usage_stats.export_csv').disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('detail_desk.invalid_search');
  requests().mockResolvedValueOnce({ ...supported, items: [{ model: 'unverified' }] });
  change('trace');
  await settle(301);
  expect(screen.queryByText('unverified')).toBeNull();
  expect(screen.queryByText('original')).toBeNull();
  expect(button('usage_stats.export_json').disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('detail_desk.search_not_applied');
  click('usage_stats.clear_filters');
  await settle();
  expect(screen.getByText('original')).toBeTruthy();
});

it('keeps private keywords out of the indexed URL even when they resemble an ID', async () => {
  await draw();
  change('thread-fixture-12');
  await settle(310);
  click('detail_desk.more');
  exact();
  await settle();
  expect(textbox('detail_desk.exact_request').value).toBe('');
  expect(last()).not.toHaveProperty('request_id');
  change('CPA.123', 'detail_desk.exact_request');
  await settle(310);
  expect(last()?.request_id).toBe('CPA.123');
  exact();
  await settle();
  expect(last()?.search).toBe('thread-fixture-12');
  expect(requests().mock.calls.some(([q]) => q?.request_id === 'thread-fixture-12')).toBe(false);
  click('usage_stats.clear_filters');
  exact();
  await settle();
  expect(textbox('detail_desk.exact_request').value).toBe('');
});

it('rejects private identifiers before constructing an exact search URL', async () => {
  await draw();
  click('detail_desk.more');
  exact();
  for (const value of [
    'AIzaFixture',
    'rk-example',
    'ghp_fixture',
    'Authorization:private',
    'access_token:private',
    'Bearer:private',
    'refresh-token:private',
    'hf_fixture',
    'sha256:01234567',
    'sk-test',
    'eyJexample.abc',
    'a'.repeat(64),
  ]) {
    change(value, 'detail_desk.exact_request');
    await settle(310);
    expect(screen.getByRole('alert').textContent).toContain('detail_desk.invalid_exact');
    expect(requests()).toHaveBeenCalledTimes(1);
  }
  change('Legacy.42:A-1', 'detail_desk.exact_request');
  await settle(310);
  expect(last()?.request_id).toBe('Legacy.42:A-1');
});

it('keeps the current page when switching between two empty search fields', async () => {
  requests()
    .mockResolvedValueOnce({
      ...supported,
      items: [{ model: 'first' }],
      next_offset: 200,
      has_more: true,
    })
    .mockResolvedValueOnce({
      ...supported,
      items: [{ model: 'last' }],
      offset: 200,
      has_more: false,
    });
  await draw();
  click('usage_stats.request_events_load_more');
  await settle();
  expect(last()?.offset).toBe(200);
  click('detail_desk.more');
  exact();
  await settle(310);
  expect(textbox('detail_desk.exact_request').value).toBe('');
  exact();
  await settle(310);
  expect(requests()).toHaveBeenCalledTimes(2);
  expect(screen.getByText('last')).toBeTruthy();
});

it('blocks the whole result and both exports if a proxy drops the exact ID', async () => {
  await draw();
  click('detail_desk.more');
  exact();
  requests().mockResolvedValueOnce({
    ...supported,
    items: [
      { model: 'matching', request_id: 'local.1' },
      { model: 'other', request_id: 'local.2' },
      { model: 'missing', client_request_id: 'local.1' },
    ],
  });
  change('local.1', 'detail_desk.exact_request');
  await settle(310);
  expect(last()?.request_id).toBe('local.1');
  expect(screen.getByRole('alert').textContent).toContain('detail_desk.search_not_applied');
  expect(button('usage_stats.export_csv').disabled).toBe(true);
  expect(button('usage_stats.export_json').disabled).toBe(true);
  expect(useUsageStatsStore.getState().usageDetails).toHaveLength(0);
});

it('keeps a display-only label out of the exact source filter', () => {
  expect(
    normalizeUsageDetail({ source: callerLabel, source_masked: true }, 0).__sourceFilterValue
  ).toBeUndefined();
  expect(normalizeUsageDetail({ source: 'old-account.json' }, 0).__sourceFilterValue).toBe(
    'old-account.json'
  );
});

it('requires confirmation of a private source header before displaying any rows', async () => {
  const source = 'team@example.invalid';
  requests().mockResolvedValue({
    ...supported,
    source_header_supported: true,
    items: [{ model: 'private-test', source }],
  });
  render(<RequestEventsDetailsCard {...props} availableSources={[source]} />);
  await settle();
  click('detail_desk.more');
  click('usage_stats.request_events_filter_source');
  pick(source);
  await settle();
  expect(last()?.source_header).toBe(source);
  expect(last()).not.toHaveProperty('source');
  expect(screen.getByRole('alert').textContent).toContain('detail_desk.search_not_applied');
  expect(screen.queryByText('private-test')).toBeNull();
  expect(button('usage_stats.export_json').disabled).toBe(true);
});

it('allows clearing an in-flight search and ignores its late completion', async () => {
  await draw();
  let finish!: () => void;
  requests().mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ ...supported, search_applied: true, items: [{ model: 'stale' }] });
      })
  );
  change('server-id-55');
  await settle(310);
  expect(last()?.search).toBe('server-id-55');
  const signal = requests().mock.lastCall?.[1]?.signal;
  expect(button('usage_stats.clear_filters').disabled).toBe(false);
  click('usage_stats.clear_filters');
  await settle();
  expect(signal?.aborted).toBe(true);
  finish();
  await settle();
  expect(screen.getByText('original')).toBeTruthy();
  expect(screen.queryByText('stale')).toBeNull();
});
