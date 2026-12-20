import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PAGE_TRANSITION_LAYER_CONTEXT_VALUES,
  PageTransitionLayerContext,
} from '@/components/common/PageTransitionLayer';
import { UsagePage } from '@/pages/UsagePage';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import i18n from '@/i18n';
import { providersApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { usageApi } from '@/services/api/usage';
import { useAuthStore, useNotificationStore, useUsageStatsStore } from '@/stores';
import * as sourceResolver from '@/utils/sourceResolver';
import * as execution from '@/utils/usage/execution';
import { downloadBlob } from '@/utils/download';
import { buildChartDataFromSeries } from '@/utils/usage';
import { bucketTimeline, formatCost } from '@/utils/usage/trend';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import cn from '@/i18n/locales/zh-CN.json';
import tw from '@/i18n/locales/zh-TW.json';

vi.mock('@/utils/download', () => ({ downloadBlob: vi.fn() }));
vi.mock('react-chartjs-2', () => ({ Line: () => <canvas aria-hidden="true" /> }));

const rangeKey = 'cli-proxy-usage-time-range-v1';
const linesKey = 'cli-proxy-usage-chart-lines-v1';
const hour = 3_600_000;
const timestamp = '2026-07-16T12:35:00.000Z';
const snapshot = {
  active: 3,
  queued: 2,
  requests: 105,
  rpm: 3.5,
  as_of: timestamp,
  started_at: timestamp,
  items: [{ from: '2026-07-16T12:05:00Z', to: timestamp, requests: 105, rpm: 3.5 }],
};

function mockUsage() {
  const traffic = vi
    .spyOn(apiClient, 'getAtConnection')
    .mockResolvedValueOnce({ features: { admission: true } })
    .mockResolvedValue(snapshot);
  const meta = vi
    .spyOn(usageApi, 'getUsageMeta')
    .mockResolvedValue({ usage: { enabled: true, available: true, oldest_at: timestamp } });
  const summary = vi.spyOn(usageApi, 'getUsageSummary').mockResolvedValue({
    usage: {
      total_requests: 8,
      success_count: 7,
      failure_count: 1,
      total_tokens: 45,
      apis: {
        endpoint: { total_requests: 8, models: { alpha: { total_requests: 8, total_tokens: 45 } } },
      },
    },
  });
  const auths = vi.spyOn(usageApi, 'getUsageAuths').mockImplementation(async (query) => ({
    auths: [{ name: 'Demo ' + query?.page, auth_index: 'demo', total_requests: 1 }],
    total: 55,
    pagination: { enabled: true, page: query?.page, page_size: 50, total_pages: 2 },
  }));
  const models = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockResolvedValue({ models: [{ model: 'alpha' }] });
  const health = vi.spyOn(usageApi, 'getUsageHealth').mockResolvedValue({
    items: [
      {
        bucket: '2026-07-16T12:00:00Z',
        requests: 2,
        success_count: 1,
        failure_count: 1,
        success_rate: 0.5,
      },
      {
        bucket: '2026-07-16T12:15:00Z',
        requests: 2,
        success_count: 2,
        failure_count: 0,
        success_rate: 1,
      },
    ],
  });
  vi.spyOn(usageApi, 'getUsageFailureSummary').mockResolvedValue({
    failures: {
      total: 0,
      main: 0,
      auxiliary: 0,
      as_of: timestamp,
      boundaries: { credential_selected: 0, upstream_committed: 0, auth_request_slot_consumed: 0 },
      by_error_code: [],
      by_failure_stage: [],
      by_model: [],
      by_source: [],
      by_hour: [],
    },
  });
  vi.spyOn(usageApi, 'getUsagePrices').mockResolvedValue({ models: {} });
  vi.spyOn(usageApi, 'getUsageRates').mockResolvedValue({
    rpm: 1,
    tpm: 55,
    request_count: 30,
    token_count: 1650,
    as_of: timestamp,
    items: [{ bucket: timestamp, requests: 2, total_tokens: 80, rpm: 2, tpm: 80 }],
  });
  const series = vi.spyOn(usageApi, 'getUsageSeries').mockImplementation(async (query) => {
    const step = query?.bucket === 'day' ? hour * 24 : hour;
    const bucket = new Date(Math.floor((Date.parse(query!.to!) - 1) / step) * step).toISOString();
    return { items: [{ bucket, requests: 8, total_tokens: 45, group: 'alpha' }] };
  });
  const tokens = vi.spyOn(usageApi, 'getUsageTokens').mockImplementation(async (query) => {
    const step = query?.bucket === 'day' ? hour * 24 : hour;
    const bucket = new Date(Math.floor((Date.parse(query!.to!) - 1) / step) * step).toISOString();
    const tokens = {
      input_tokens: 31,
      output_tokens: 14,
      cache_tokens: 5,
      reasoning_tokens: 2,
      cache_creation_tokens: 1,
    };
    return { bucket: query?.bucket, total_tokens: 45, tokens, items: [{ bucket, tokens }] };
  });
  const costs = vi.spyOn(usageApi, 'getUsageCosts').mockImplementation(async (query) => {
    const step = query?.bucket === 'day' ? hour * 24 : hour;
    const bucket = new Date(Math.floor((Date.parse(query!.to!) - 1) / step) * step).toISOString();
    return {
      bucket: query?.bucket,
      total: { amount_micros: 310 },
      coverage: { token_coverage: 0.9 },
      unpriced_models: [{ model: 'beta' }],
      series: [{ bucket, cost: { amount_micros: 310 } }],
    };
  });
  const providers = vi.spyOn(providersApi, 'getOpenAIProviders').mockResolvedValue([]);
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({ items: [] });
  const details = vi.spyOn(usageApi, 'getUsageDetails').mockImplementation(async (query) => ({
    items: [
      {
        timestamp,
        model: 'result-' + query?.offset,
        auth_index: 'demo',
        request_service_tier: 'auto',
        effective_service_tier: 'flex',
        service_tier_source: 'credential',
        response_service_tier: 'standard',
      },
    ],
    offset: query?.offset,
    total: 2,
    has_more: !query?.offset,
    next_offset: query?.offset ? null : 1,
  }));
  return {
    traffic,
    meta,
    summary,
    series,
    tokens,
    costs,
    auths,
    health,
    details,
    providers,
    models,
  };
}

function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const originalAuth = useAuthStore.getState();
const scopedRequest = expect.objectContaining({
  signal: expect.any(AbortSignal),
  connection: expect.any(Object),
});
const zeroPrice = {
  'input-per-million': 0,
  'output-per-million': 0,
  'cached-input-per-million': 0,
};
const reconnect = () => {
  act(() =>
    useAuthStore.setState((state) => ({ connectionGeneration: state.connectionGeneration + 1 }))
  );
};

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tab = (name: string) => screen.getByRole('tab', { name });
const history = () => within(screen.getByRole('region', { name: '历史用量' }));

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(downloadBlob).mockClear();
  useAuthStore.setState({
    connectionStatus: 'connected',
    apiBase: 'fixture',
    connectionGeneration: 1,
  });
  useUsageStatsStore.getState().clearUsageStats();
  useNotificationStore.getState().hideConfirmation();
  localStorage.removeItem(rangeKey);
  localStorage.removeItem(linesKey);
});
afterEach(() => {
  cleanup();
  useAuthStore.setState(originalAuth);
  vi.unstubAllGlobals();
});

describe('usage workspace', () => {
  it('separates the RPM basis and window from history and keeps live controls on empty history', async () => {
    const { traffic, summary, series } = mockUsage();
    summary.mockResolvedValue({ usage: { total_requests: 0 } });
    render(<UsagePage />);
    await screen.findByText(cn.usage_stats.state_empty);
    expect(history().queryByRole('slider')).toBeNull();
    expect(series).not.toHaveBeenCalled();
    expect(await screen.findByText('3.50')).toBeTruthy();
    fireEvent.click(button(cn.traffic.basis));
    fireEvent.click(screen.getByRole('option', { name: cn.traffic.completed }));
    await waitFor(() =>
      expect(traffic.mock.lastCall?.[1]).toContain('basis=completed&window_minutes=30')
    );
    fireEvent.click(button(cn.traffic.range));
    fireEvent.click(screen.getByRole('option', { name: cn.traffic.custom }));
    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '1500' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(traffic.mock.lastCall?.[1]).toContain('window_minutes=1440'));
    fireEvent.click(button(cn.traffic.range));
    fireEvent.click(screen.getByRole('option', { name: cn.traffic.current_minute }));
    expect(await screen.findByText('本分钟累计')).toBeTruthy();
    expect(traffic.mock.lastCall?.[1]).toContain(
      'mode=current_minute&basis=completed&window_minutes=1'
    );
    expect(summary).toHaveBeenCalledTimes(1);
    fireEvent.click(button(cn.usage_stats.range_7d));
    await waitFor(() => expect(summary).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem(rangeKey)).toBe('7d');
    expect(traffic).toHaveBeenCalledTimes(5);
    const { from, to } = summary.mock.calls[1][0]!;
    expect(Date.parse(to!) - Date.parse(from!)).toBe(7 * 24 * hour);
    expect(screen.getByText('本分钟累计')).toBeTruthy();
  });

  it('keeps traffic live while history is disabled and recovers from a stale snapshot', async () => {
    const { traffic, meta, summary, series } = mockUsage();
    meta.mockResolvedValue({ usage: { enabled: false } });
    render(<UsagePage />);
    await screen.findByText(cn.usage_stats.state_disabled);
    await screen.findByText('3.50');
    traffic.mockRejectedValueOnce(new Error('offline'));
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText(cn.traffic.stale);
    expect(screen.getByText('3.50')).toBeTruthy();
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(screen.queryByText(cn.traffic.stale)).toBeNull());
    expect(summary).not.toHaveBeenCalled();
    expect(series).not.toHaveBeenCalled();
  });

  it('shares the snapshot across totals, chart and tabs, reuses buckets and exposes keyboard values', async () => {
    const { summary, series, costs, tokens, health, auths } = mockUsage();
    render(<UsagePage />);
    const chart = await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    const { from, to } = summary.mock.calls[0][0]!;
    expect(Date.parse(to!) - Date.parse(from!)).toBe(24 * hour);
    for (const query of [series, costs, tokens, auths])
      expect(query.mock.calls[0][0]).toMatchObject({ from, to });
    expect(series.mock.calls[0][0]?.bucket).toBe('hour');
    expect(Date.parse(to!) - Date.parse(health.mock.calls[0][0]!.from!)).toBe(7 * 24 * hour);
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart.getAttribute('aria-valuenow')).toBe('1');
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(chart.getAttribute('aria-valuenow')).toBe('2');
    fireEvent.keyDown(chart, { key: 'End' });
    expect(chart.getAttribute('aria-valuetext')).toContain('全部模型 8');
    fireEvent.click(button('对比模型'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'alpha' }));
    expect(localStorage.getItem(linesKey)).toBe('["all","alpha"]');
    expect(series).toHaveBeenCalledTimes(1);
    fireEvent.click(button(/按天 UTC/));
    await waitFor(() => expect(series).toHaveBeenCalledTimes(2));
    expect(series.mock.calls[1][0]?.bucket).toBe('day');
    fireEvent.click(button(/Token 总量/));
    expect(
      screen
        .getByRole('slider', { name: cn.usage_stats.tokens_trend })
        .getAttribute('aria-valuetext')
    ).toContain('alpha 45');
    fireEvent.click(button(cn.usage_stats.token_breakdown));
    expect(
      screen
        .getByRole('slider', { name: cn.usage_stats.token_breakdown })
        .getAttribute('aria-valuetext')
    ).toContain('缓存 Tokens 5');
    fireEvent.click(button(/预估费用/));
    expect(
      screen.getByRole('slider', { name: cn.usage_stats.cost_trend }).getAttribute('aria-valuetext')
    ).toContain('0.00031');
    expect(screen.getByText(/未定价模型.*beta/)).toBeTruthy();
    fireEvent.click(button(/总请求数/));
    expect(series).toHaveBeenCalledTimes(2);
    expect(button(/按天 UTC/).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText(cn.service_health.title));
    const healthGrid = await screen.findByRole('slider', { name: cn.service_health.title });
    fireEvent.keyDown(healthGrid, { key: 'Home' });
    expect(healthGrid.getAttribute('aria-valuetext')).toContain('50.0%');
  });

  it('shows the window average without fetching request pages and bounds the all-time model drilldown', async () => {
    localStorage.setItem(rangeKey, 'all');
    const { summary, auths, models, details } = mockUsage();
    summary.mockResolvedValue({
      usage: { total_requests: 5, performance: { tps: 99.55, tps_samples: 2 } },
    });
    render(<UsagePage />);
    expect(await screen.findByText('99.55')).toBeTruthy();
    expect(screen.getByText('99.55').title).toContain(i18n.t('throughput.samples', { count: 2 }));
    fireEvent.click(tab('凭证'));
    await screen.findByText('Demo 1');
    fireEvent.click(button(cn.usage_stats.credential_models_show));
    await screen.findByText('alpha');
    const { from, to } = auths.mock.lastCall?.[0] ?? {};
    expect(from).toBe(new Date(0).toISOString());
    expect(to).toBeTruthy();
    expect(models.mock.lastCall?.[2]).toEqual({ from, to });
    expect(screen.queryByText(cn.throughput.current_range)).toBeNull();
    expect(details).not.toHaveBeenCalled();
  });

  it('sorts a full legacy response even when only the next page has measured speed', async () => {
    const { auths } = mockUsage();
    auths.mockResolvedValue({
      auths: [
        ...Array.from({ length: 50 }, (_, i) => ({
          auth_index: 'row-' + i,
          name: 'Unmeasured ' + i,
          total_requests: 10,
        })),
        { auth_index: 'extra', name: 'Measured', total_requests: 1, performance: { tps: 55.52 } },
      ],
    });
    render(<UsagePage />);
    fireEvent.click(tab('凭证'));
    await screen.findByText('Unmeasured 0');
    expect(screen.queryByText('Measured')).toBeNull();
    fireEvent.click(button(cn.usage_stats.credential_sort_label));
    fireEvent.click(screen.getByRole('option', { name: cn.throughput.highest }));
    await screen.findByText('Measured');
    expect(screen.getAllByRole('row')[1].textContent).toContain('55.52');
  });

  it('searches hidden file names and old IDs on legacy pages and keeps index sorting exact', async () => {
    const { auths } = mockUsage();
    const first = '000123456789abcd';
    const last = 'ffff23456789abcd';
    auths.mockResolvedValue({
      auths: [
        { auth_index: last, label: 'Alpha', name: 'other.json' },
        { auth_index: first, label: 'Zebra', name: 'staff.json' },
      ],
    });
    render(<UsagePage />);
    fireEvent.click(tab('凭证'));
    await screen.findByText('Zebra');
    fireEvent.click(button(cn.usage_stats.credential_sort_label));
    fireEvent.click(screen.getByRole('option', { name: cn.usage_stats.credential_sort_index }));
    await waitFor(() =>
      expect(auths.mock.lastCall?.[0]).toMatchObject({ sort_by: 'auth_index', sort_order: 'asc' })
    );
    expect(screen.getAllByRole('row')[1].textContent).toContain('Zebra');
    const input = screen.getByRole('textbox', { name: cn.usage_stats.credential_search_label });
    fireEvent.change(input, { target: { value: 'staff.json' } });
    await waitFor(() => expect(screen.queryByText('Alpha')).toBeNull());
    expect(screen.getByText('Zebra')).toBeTruthy();
    fireEvent.change(input, { target: { value: last } });
    await waitFor(() => expect(screen.queryByText('Zebra')).toBeNull());
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(auths.mock.lastCall?.[0]).toMatchObject({ q: last, page: 1, paged: true });
  });

  it('opens request details on demand, retains pages, and exports service tier provenance', async () => {
    const { providers, details, summary, models, auths } = mockUsage();
    const normalize = vi.spyOn(execution, 'normalizeExecution');
    const resolveSource = vi.spyOn(sourceResolver, 'resolveSourceDisplay');
    const buildSource = vi.spyOn(sourceResolver, 'buildSourceInfoMap');
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(providers).not.toHaveBeenCalled();
    expect(details).not.toHaveBeenCalled();
    fireEvent.keyDown(tab('趋势'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('请求明细'));
    await screen.findByText('result-0');
    expect(providers).toHaveBeenCalledTimes(1);
    const { from, to } = summary.mock.calls[0][0]!;
    expect(details.mock.calls[0][0]).toMatchObject({ from, to, offset: 0, limit: 200 });
    expect(screen.getByText(cn.tier_policy.source_credential)).toBeTruthy();
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    await screen.findByText('result-1');
    for (const spy of [normalize, resolveSource, buildSource]) {
      expect(spy).toHaveBeenCalled();
      spy.mockClear();
    }
    fireEvent.click(tab('凭证'));
    expect(screen.getByText('Demo 1')).toBeTruthy();
    fireEvent.click(button(cn.usage_stats.credential_page_next));
    await screen.findByText('Demo 2');
    expect(auths.mock.calls[1][0]).toMatchObject({ page: 2, paged: true, from, to });
    expect(models).not.toHaveBeenCalled();
    fireEvent.click(button(cn.usage_stats.credential_models_show));
    await screen.findByText('alpha');
    expect(screen.getByText(cn.usage_workspace.auth_models_all)).toBeTruthy();
    for (const spy of [normalize, resolveSource, buildSource]) expect(spy).not.toHaveBeenCalled();
    fireEvent.click(tab('请求明细'));
    expect(screen.getByText('result-0')).toBeTruthy();
    expect(screen.getByText('result-1')).toBeTruthy();
    expect(details).toHaveBeenCalledTimes(2);
    fireEvent.click(button(cn.usage_stats.export_json));
    fireEvent.click(button(cn.usage_stats.export_csv));
    const files = vi.mocked(downloadBlob).mock.calls;
    const read = (blob: Blob) =>
      new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(blob);
      });
    expect(JSON.parse(await read(files[0][0].blob))).toEqual([
      expect.objectContaining({ service_tier_source: 'credential' }),
      expect.objectContaining({ service_tier_source: 'credential' }),
    ]);
    const csv = await read(files[1][0].blob);
    expect(csv).toContain('effective_service_tier,service_tier_source,response_service_tier');
    expect(csv).toContain('"flex","credential","standard"');
    details.mockRejectedValueOnce(new Error('new range unavailable'));
    fireEvent.click(button(cn.usage_stats.range_7h));
    await screen.findByText('new range unavailable');
    expect(screen.queryByText('result-1')).toBeNull();
    expect(button(cn.usage_stats.export_csv).hasAttribute('disabled')).toBe(true);
    const retryAt = Date.parse(summary.mock.calls[1][0]!.to!) + hour;
    vi.spyOn(Date, 'now').mockReturnValue(retryAt);
    fireEvent.click(button(cn.usage_stats.refresh));
    await screen.findByText('result-0');
    expect(details.mock.calls[3][0]).toMatchObject({
      from: new Date(retryAt - 7 * hour).toISOString(),
      to: new Date(retryAt).toISOString(),
      offset: 0,
    });
  });

  it('moves the details window on refresh and pins it while loading more', async () => {
    const { details, summary } = mockUsage();
    const start = Date.parse(timestamp);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    const at = (hours: number) => new Date(start + hours * hour).toISOString();
    const records = [
      { timestamp: at(1), model: 'at-upper-bound' },
      { timestamp: at(0.5), model: 'new-arrival' },
      { timestamp: at(-1), model: 'previous-first' },
      { timestamp: at(-24), model: 'expired' },
    ];
    details.mockImplementation(async ({ from, to, offset = 0 } = {}) => {
      const matches = records.filter((row) => row.timestamp >= from! && row.timestamp < to!);
      return {
        items: matches.slice(offset, offset + 1),
        offset,
        has_more: offset + 1 < matches.length,
        next_offset: offset + 1,
        total: matches.length,
      };
    });
    render(<UsagePage />);
    fireEvent.click(tab(cn.usage_workspace.events));
    await screen.findByText('previous-first');
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    await screen.findByText('expired');

    clock.mockReturnValue(start + hour);
    fireEvent.click(button(cn.usage_stats.refresh));
    await waitFor(() => expect(details).toHaveBeenCalledTimes(3));
    const refreshed = { from: at(-23), to: at(1) };
    expect(details.mock.lastCall?.[0]).toMatchObject({ ...refreshed, offset: 0, limit: 200 });
    await screen.findByText('new-arrival');
    expect(screen.queryByText('previous-first')).toBeNull();
    expect(screen.queryByText('expired')).toBeNull();
    const historyRegion = screen.getByRole('region', { name: cn.usage_workspace.history });
    const visibleEnd = () =>
      historyRegion.querySelector<HTMLTimeElement>('time:last-of-type')?.dateTime;
    expect(visibleEnd()).toBe(at(1));
    expect(summary).toHaveBeenCalledOnce();

    clock.mockReturnValue(start + 2 * hour);
    fireEvent.click(tab(cn.usage_workspace.models));
    expect(visibleEnd()).toBe(at(0));
    fireEvent.click(tab(cn.usage_workspace.events));
    expect(visibleEnd()).toBe(at(1));
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    await screen.findByText('previous-first');
    expect(details.mock.lastCall?.[0]).toMatchObject({ ...refreshed, offset: 1 });
    expect(screen.getByText('new-arrival')).toBeTruthy();
    expect(screen.queryByText('at-upper-bound')).toBeNull();
    expect(details).toHaveBeenCalledTimes(4);
  });

  it('invalidates retained pages on page and header refresh even in the same millisecond', async () => {
    const { details, summary } = mockUsage();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(timestamp));
    render(<UsagePage />);
    fireEvent.click(tab(cn.usage_workspace.events));
    await screen.findByText('result-0');
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    await screen.findByText('result-1');
    fireEvent.click(button(cn.usage_workspace.refresh));
    await waitFor(() => expect(details).toHaveBeenCalledTimes(3));
    expect(screen.queryByText('result-1')).toBeNull();
    fireEvent.click(tab(cn.usage_workspace.models));
    await act(triggerHeaderRefresh);
    expect(summary).toHaveBeenCalledTimes(3);
    expect(details).toHaveBeenCalledTimes(3);
    fireEvent.click(tab(cn.usage_workspace.events));
    await waitFor(() => expect(details).toHaveBeenCalledTimes(4));
    expect(details.mock.calls.map(([query]) => query?.offset)).toEqual([0, 1, 0, 0]);
  });

  it('keeps filters across refreshes and discards a late append after header refresh', async () => {
    localStorage.setItem(rangeKey, 'all');
    const { details, summary } = mockUsage();
    const start = Date.parse(timestamp);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    const row = { timestamp, model: 'alpha', source: 'sample', auth_index: 'a1', failed: false };
    details.mockResolvedValue({
      items: [{ ...row, request_path: '/test/first' }],
      request_path_supported: true,
      has_more: true,
      next_offset: 1,
    });
    render(<UsagePage />);
    fireEvent.click(tab(cn.usage_workspace.events));
    await screen.findByText('/test/first');
    fireEvent.click(button(cn.detail_desk.more));
    for (const [label, name] of [
      [cn.usage_stats.request_events_filter_model, 'alpha'],
      [cn.usage_stats.request_events_filter_source, 'sample'],
      [cn.usage_stats.request_events_filter_auth_index, 'a1'],
      [cn.usage_stats.request_events_filter_result, cn.stats.success],
    ]) {
      fireEvent.click(button(label));
      fireEvent.click(screen.getByRole('option', { name }));
      await screen.findByText('/test/first');
    }
    fireEvent.change(screen.getByRole('textbox', { name: cn.usage_stats.request_path_filter }), {
      target: { value: ' /test ' },
    });
    clock.mockReturnValue(start + hour);
    fireEvent.click(button(cn.usage_stats.refresh));
    await screen.findByText('/test/first');
    const range = { from: new Date(0).toISOString(), to: new Date(start + hour).toISOString() };
    const filters = {
      model: 'alpha',
      source: 'sample',
      auth_index: 'a1',
      failed: false,
      request_path: '/test',
    };
    expect(details.mock.lastCall?.[0]).toMatchObject({ ...range, ...filters, offset: 0 });
    await waitFor(() =>
      expect(vi.mocked(usageApi.getUsageFacets).mock.lastCall?.[0]).toMatchObject(range)
    );
    expect(details).toHaveBeenCalledTimes(6);

    const late = pending<Awaited<ReturnType<typeof usageApi.getUsageDetails>>>();
    details.mockReturnValueOnce(late.promise).mockResolvedValueOnce({
      items: [{ ...row, request_path: '/test/fresh' }],
      request_path_supported: true,
    });
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    expect(details.mock.lastCall?.[0]).toMatchObject({ ...range, ...filters, offset: 1 });
    const signal = details.mock.lastCall?.[1]?.signal;
    clock.mockReturnValue(start + 2 * hour);
    await act(triggerHeaderRefresh);
    await screen.findByText('/test/fresh');
    expect(signal?.aborted).toBe(true);
    const latest = { ...range, to: new Date(start + 2 * hour).toISOString() };
    expect(summary.mock.lastCall?.[0]).toMatchObject(latest);
    expect(details.mock.lastCall?.[0]).toMatchObject({ ...latest, ...filters, offset: 0 });
    await act(async () => late.resolve({ items: [{ ...row, request_path: '/test/stale' }] }));
    expect(screen.queryByText('/test/stale')).toBeNull();
    expect(screen.queryByText('/test/first')).toBeNull();
    expect(screen.getByText('/test/fresh')).toBeTruthy();
    expect(details).toHaveBeenCalledTimes(8);
  });

  it('uses the first page snapshot on append and restarts once if history changed', async () => {
    const { details } = mockUsage();
    const snapshot = '18446744073709551614.0.1200';
    details.mockResolvedValueOnce({
      items:[{ timestamp, model:'first-page' }], has_more:true, next_offset:1, snapshot,
    }).mockRejectedValueOnce(Object.assign(new Error('usage_detail_snapshot_expired'),{status:409}))
      .mockResolvedValueOnce({items:[{timestamp,model:'after-reload'}]});
    render(<UsagePage/>);
    fireEvent.click(tab(cn.usage_workspace.events));
    await screen.findByText('first-page');
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    await screen.findByText('after-reload');
    expect(screen.queryByText('first-page')).toBeNull();
    expect(details).toHaveBeenCalledTimes(3);
    expect(details.mock.calls.map(([q])=>[q?.offset,q?.snapshot])).toEqual([
      [0,undefined],[1,snapshot],[0,undefined],
    ]);
  });

  it('waits for a pending path filter when refreshing the 7-day history', async () => {
    localStorage.setItem(rangeKey, '7d');
    const { details, summary } = mockUsage();
    const start = Date.parse(timestamp);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    details.mockImplementation(async (query) => ({
      request_path_supported: true,
      items: [{ timestamp, model: query?.request_path ? 'filtered' : 'initial' }],
    }));
    render(<UsagePage />);
    fireEvent.click(tab(cn.usage_workspace.events));
    await screen.findByText('initial');
    fireEvent.change(screen.getByRole('textbox', { name: cn.usage_stats.request_path_filter }), {
      target: { value: '/new' },
    });
    for (const action of [cn.usage_stats.export_csv, cn.usage_stats.export_json]) {
      expect((button(action) as HTMLButtonElement).disabled).toBe(true);
    }
    clock.mockReturnValue(start + hour);
    fireEvent.click(button(cn.usage_workspace.refresh));
    await screen.findByText('filtered');
    const range = {
      from: new Date(start + hour - 7 * 24 * hour).toISOString(),
      to: new Date(start + hour).toISOString(),
    };
    expect(summary.mock.lastCall?.[0]).toMatchObject(range);
    expect(details.mock.lastCall?.[0]).toMatchObject({ ...range, offset: 0, request_path: '/new' });
    expect(details).toHaveBeenCalledTimes(2);
  });

  it('appends to the retained details even if another view uses the shared store', async () => {
    const { details } = mockUsage();
    render(<UsagePage />);
    fireEvent.click(tab(cn.usage_workspace.events));
    await screen.findByText('result-0');
    fireEvent.click(tab(cn.usage_workspace.models));
    const readOtherView = () =>
      act(async () => {
        details.mockResolvedValueOnce({ items: [{ timestamp, model: 'unrelated' }] });
        await useUsageStatsStore.getState().loadUsageDetails({ query: { limit: 1000 } });
      });
    await readOtherView();
    fireEvent.click(tab(cn.usage_workspace.events));
    const next = pending<Awaited<ReturnType<typeof usageApi.getUsageDetails>>>();
    details.mockReturnValueOnce(next.promise);
    fireEvent.click(button(cn.usage_stats.request_events_load_more));
    await readOtherView();
    expect(button(cn.usage_stats.export_csv).hasAttribute('disabled')).toBe(true);
    await act(async () => next.resolve({ items: [{ timestamp, model: 'result-1' }], offset: 1 }));
    expect(screen.getByText('result-1')).toBeTruthy();
    expect(screen.queryByText('unrelated')).toBeNull();
    expect(screen.getByText('result-0')).toBeTruthy();
    expect(useUsageStatsStore.getState().usageDetails[0].__modelName).toBe('unrelated');

    const failure = pending<void>();
    details.mockImplementationOnce(async () => {
      await failure.promise;
      throw new Error('refresh failed');
    });
    fireEvent.click(button(cn.usage_stats.refresh));
    await waitFor(() => expect(details).toHaveBeenCalledTimes(5));
    await readOtherView();
    await act(async () => failure.resolve());
    expect(screen.queryByText('unrelated')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('refresh failed');
    expect(useUsageStatsStore.getState().detailsError).toBeNull();
  });

  it('keeps the path editable while loading and after a failed filter without leaking older results', async () => {
    const { details } = mockUsage();
    const slow = pending<Awaited<ReturnType<typeof usageApi.getUsageDetails>>>();
    const response = (model: string) => ({
      request_path_supported: true,
      items: [{ timestamp, model, request_path: '/v1/test' }],
    });
    details
      .mockResolvedValueOnce(response('initial'))
      .mockReturnValueOnce(slow.promise)
      .mockRejectedValueOnce(Object.assign(new Error('filter failed'), { status: 500 }))
      .mockResolvedValueOnce(response('recovered'));
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(tab('请求明细'));
    await screen.findByText('initial');
    const path = screen.getByRole('textbox', {
      name: cn.usage_stats.request_path_filter,
    }) as HTMLInputElement;
    fireEvent.change(path, { target: { value: '/slow' } });
    await waitFor(() => expect(details.mock.lastCall?.[0]?.request_path).toBe('/slow'));
    expect(path.disabled).toBe(false);
    expect(screen.queryByText('initial')).toBeNull();
    expect(button(cn.usage_stats.export_json).hasAttribute('disabled')).toBe(true);
    fireEvent.change(path, { target: { value: '/error' } });
    await screen.findByText('filter failed');
    expect(details.mock.calls[1][1]!.signal!.aborted).toBe(true);
    expect(path.disabled).toBe(false);
    expect(screen.queryByText(cn.usage_stats.request_path_unsupported)).toBeNull();
    fireEvent.change(path, { target: { value: ' /fixed ' } });
    await screen.findByText('recovered');
    await act(async () => slow.resolve(response('stale result')));
    expect(screen.queryByText('stale result')).toBeNull();
    expect(screen.queryByText('filter failed')).toBeNull();
    expect(details.mock.lastCall?.[0]).toMatchObject({ offset: 0, request_path: '/fixed' });
    expect(button(cn.usage_stats.export_json).hasAttribute('disabled')).toBe(false);
  });

  it('uses calculated request coverage and server media subtotals without loading details', async () => {
    const { costs, summary, details } = mockUsage();
    const models = { video: { total_requests: 1 }, image: { total_requests: 1 } };
    summary.mockResolvedValue({
      usage: { total_requests: 2, apis: { endpoint: { total_requests: 2, models } } },
    });
    costs.mockResolvedValue({
      total: { amount_micros: 123456 },
      coverage: {
        estimated: true,
        total_requests: 2,
        priced_requests: 2,
        calculated_requests: 1,
        request_coverage: 1,
        calculation_request_coverage: 0.5,
        token_coverage: 1,
        calculation_token_coverage: 0.75,
      },
      by_model: [
        { model: 'video', media_status: 'estimated', cost: { amount_micros: 123456 } },
        { model: 'image', media_status: 'unknown', priced: true, cost: { amount_micros: 0 } },
      ],
      uncalculated_models: [{ model: 'image', requests: 1 }],
    });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    const stat = button(/预估费用/);
    expect(stat.textContent).toContain(formatCost(0.123456, 'zh-CN'));
    expect(stat.textContent).toContain('请求覆盖率 50.0%');
    expect(stat.textContent).toContain(cn.usage_stats.media_billing.cost_partial);
    expect(stat.textContent).toContain(cn.usage_workspace.estimated);
    fireEvent.click(stat);
    expect(history().getByText('Token 覆盖率 75.0%')).toBeTruthy();
    expect(history().getByText(cn.usage_stats.media_billing.estimate_hint)).toBeTruthy();
    expect(history().getByText(cn.usage_stats.media_billing.cost_hint)).toBeTruthy();
    expect(history().queryByText(cn.usage_workspace.estimated_hint)).toBeNull();
    fireEvent.click(tab('模型与 API'));
    const table = within(history().getByRole('table'));
    expect(table.getByText(cn.usage_stats.media_billing.cost_unknown)).toBeTruthy();
    expect(table.getByText(/0.123456（部分估算）/)).toBeTruthy();
    expect(table.queryByText(formatCost(0, 'zh-CN'))).toBeNull();
    expect(details).not.toHaveBeenCalled();
  });

  it('describes reported usage as the basis for an estimate even with full coverage', async () => {
    const { costs } = mockUsage();
    const amount = { amount_micros: 7040 };
    costs.mockResolvedValue({
      total: amount,
      coverage: { calculated_requests: 8, calculation_request_coverage: 1 },
      by_model: [{ model: 'alpha', media_status: 'reported', cost: amount }],
    });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(tab('模型与 API'));
    const labels = cn.usage_stats.media_billing;
    expect(history().getByText(labels.estimate_hint)).toBeTruthy();
    expect(history().queryByText(labels.cost_hint)).toBeNull();
    expect(history().getByRole('table').textContent).toContain(
      formatCost(0.00704, 'zh-CN') + ' · ' + labels.cost_reported
    );
  });

  it('labels truncated costs separately from full-range counts and sorts unknown costs last', async () => {
    const { costs, summary } = mockUsage();
    localStorage.setItem(rangeKey, 'all');
    summary.mockResolvedValue({
      usage: {
        total_requests: 813,
        apis: {
          endpoint: {
            total_requests: 812,
            models: {
              free: { total_requests: 804, total_tokens: 150 },
              paid: { total_requests: 5 },
              unknown: { total_requests: 2 },
              unpriced: { total_requests: 1 },
            },
          },
          other: { total_requests: 1, models: { missing: { total_requests: 1 } } },
        },
      },
    });
    costs.mockResolvedValue({
      truncated: true,
      from: '2024-05-04T12:00:00Z',
      to: '2026-07-16T13:00:00.000000001Z',
      total: { amount_micros: 1250000 },
      by_model: [
        {
          model: 'free',
          cost: { amount_micros: 0 },
          priced: true,
          calculated_requests: 2,
          requests: 2,
        },
        { model: 'paid', cost: { amount: 1.25 } },
        { model: 'unpriced', cost: { amount_micros: 0 }, priced: false },
        {
          model: 'unknown',
          cost: { amount_micros: 0 },
          priced: true,
          requests: 1,
          calculated_requests: 0,
        },
      ],
      by_api: [
        {
          api: 'endpoint',
          requests: 6,
          coverage: { calculated_requests: 3 },
          cost: { amount_micros: 1250000 },
        },
      ],
    });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(tab('模型与 API'));
    expect(history().getByText(/费用仅统计.*2024.*2026.*所选范围/)).toBeTruthy();
    const column = (name: string) => within(screen.getByText(name).closest('tr')!);
    expect(column('free').getByText('804')).toBeTruthy();
    expect(column('free').getByText(formatCost(0, 'zh-CN'))).toBeTruthy();
    expect(column('paid').getByText(formatCost(1.25, 'zh-CN'))).toBeTruthy();
    expect(column('unknown').getByText('—')).toBeTruthy();
    expect(column('missing').getByText('—')).toBeTruthy();
    expect(column('unpriced').getByText(cn.usage_workspace.unpriced)).toBeTruthy();
    expect(button(/endpoint/).textContent).toContain('1.25（部分）');
    expect(button(/other/).textContent).toContain('—');
    const table = within(screen.getByRole('table'));
    const sort = table.getByRole('button', { name: cn.usage_stats.total_cost });
    fireEvent.click(sort);
    expect(table.getAllByRole('row')[1].textContent).toContain('paid');
    fireEvent.click(sort);
    expect(table.getAllByRole('row')[1].textContent).toContain('free');
    expect(table.getAllByRole('row')[2].textContent).toContain('paid');
    fireEvent.click(tab('趋势'));
    fireEvent.click(button(/预估费用/));
    expect(history().getByText(/费用仅统计.*2024.*2026.*所选范围/)).toBeTruthy();
  });

  it('does not borrow old cost bounds while a new range loads or invent missing bounds', async () => {
    const { costs } = mockUsage();
    const next = pending<Awaited<ReturnType<typeof usageApi.getUsageCosts>>>();
    costs
      .mockResolvedValueOnce({
        truncated: true,
        by_api: [{ api: 'endpoint', cost: { amount_micros: 0 } }],
        total: { amount_micros: 0 },
      })
      .mockReturnValueOnce(next.promise);
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(tab('模型与 API'));
    expect(screen.getByText(cn.usage_workspace.cost_truncated)).toBeTruthy();
    expect(button(/endpoint/).textContent).toContain(formatCost(0, 'zh-CN'));
    fireEvent.click(button(cn.usage_stats.range_7d));
    await screen.findByText('alpha');
    expect(screen.queryByText(cn.usage_workspace.cost_truncated)).toBeNull();
    await act(async () => next.resolve({ by_model: [{ model: 'alpha', cost: { amount: 2 } }] }));
    expect(screen.getByText(formatCost(2, 'zh-CN'))).toBeTruthy();
    expect(screen.queryByText(cn.usage_workspace.cost_truncated)).toBeNull();
  });

  it('plots calculated zero costs and excludes missing, unpriced or invalid buckets', async () => {
    const { costs } = mockUsage();
    const zero = { amount_micros: 0 };
    const bucket = new Date(Math.floor((Date.now() - 1) / hour) * hour).toISOString();
    const coverage = { calculated_requests: 8 };
    costs
      .mockResolvedValueOnce({ total: zero, coverage, series: [{ bucket, cost: zero }] })
      .mockResolvedValueOnce({
        total: zero,
        coverage: { calculated_requests: 0 },
        series: [{ bucket, cost: zero }],
        unpriced_models: [{ model: 'unknown' }],
      })
      .mockResolvedValueOnce({
        total: zero,
        coverage,
        series: [
          { bucket, cost: {} },
          { bucket: 'invalid', cost: zero },
        ],
      });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button(/预估费用/));
    const chart = { name: cn.usage_stats.cost_trend };
    expect(screen.getByRole('slider', chart).getAttribute('aria-valuetext')).toContain(
      formatCost(0, 'zh-CN')
    );
    await act(async () => triggerHeaderRefresh());
    expect(screen.queryByRole('slider', chart)).toBeNull();
    expect(history().getByText(cn.usage_stats.cost_need_price)).toBeTruthy();
    await act(async () => triggerHeaderRefresh());
    expect(screen.queryByRole('slider', chart)).toBeNull();
    expect(history().getByText(cn.usage_stats.cost_no_data)).toBeTruthy();
  });

  it('uses billable token coverage for zero-price totals even without primary requests', async () => {
    const { costs } = mockUsage();
    const total = { amount_micros: 0 };
    costs
      .mockResolvedValueOnce({
        total,
        coverage: { calculated_requests: 0, total_tokens: 48, calculated_tokens: 48 },
      })
      .mockResolvedValueOnce({
        total,
        coverage: { calculated_requests: 1, total_tokens: 48, calculated_tokens: 0 },
        uncalculated_models: [{ model: 'legacy', total_tokens: 48 }],
      });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(button(/预估费用/).textContent).toContain(formatCost(0, 'zh-CN'));
    await act(async () => triggerHeaderRefresh());
    expect(button(/预估费用/).textContent).toContain('—');
  });

  it('keeps the exact total available when the cost headline rounds to cents', async () => {
    const { costs } = mockUsage();
    costs.mockResolvedValue({ total: { amount_micros: 14007260 } });
    render(<UsagePage />);
    const total = await screen.findByTitle(formatCost(14.00726, 'zh-CN'));
    expect(total.textContent).toBe(formatCost(14.01, 'zh-CN'));
  });

  it('keeps missing amounts distinct from real zero and supports older cost servers', async () => {
    const { costs } = mockUsage();
    costs
      .mockResolvedValueOnce({ total: {}, by_model: [{ model: 'alpha', cost: {} }] })
      .mockRejectedValueOnce(Object.assign(new Error('older server'), { status: 404 }));
    vi.mocked(usageApi.getUsagePrices).mockResolvedValue({ models: { alpha: zeroPrice } });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(button(/预估费用/).textContent).toContain('—');
    fireEvent.click(tab('模型与 API'));
    expect(within(screen.getByRole('table')).getByText('—')).toBeTruthy();
    fireEvent.click(button(cn.usage_stats.range_7d));
    await screen.findByText(new RegExp(cn.usage_stats.state_unsupported));
    expect(screen.getByText('alpha')).toBeTruthy();
    expect(button(/endpoint/).textContent).toContain('—');
    expect(history().queryByText(formatCost(0, 'zh-CN'))).toBeNull();
  });

  it('shows dates on both sides of local midnight and years at New Year for traffic', async () => {
    const { traffic } = mockUsage();
    const point = (month: number, day: number) => ({
      from: new Date(2026, month, day, 23, 59, 30).toISOString(),
      to: new Date(2026, month, day + 1, 0, 0, 0).toISOString(),
      requests: 7,
      rpm: 14,
    });
    traffic.mockResolvedValue({ ...snapshot, items: [point(11, 30), point(11, 31)] });
    render(<UsagePage />);
    const chart = await screen.findByRole('slider', { name: /平均 RPM/ });
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart.getAttribute('aria-valuetext')).toMatch(/12.30.*23:59:30.*12.31.*00:00:00/);
    fireEvent.keyDown(chart, { key: 'End' });
    expect(chart.getAttribute('aria-valuetext')).toMatch(/2026.*23:59:30.*2027.*00:00:00/);
    expect(chart.getAttribute('aria-valuetext')).toContain(cn.traffic.requests + ' 7');
  });

  it('gates all-history actions behind management and confirms clearing separately', async () => {
    mockUsage();
    useUsageStatsStore.setState({ authsRefreshedAt: 1 });
    const clear = vi.spyOn(usageApi, 'clearUsage').mockResolvedValue({ cleared: true });
    const backup = vi.spyOn(usageApi, 'exportUsage').mockResolvedValue({ exported_at: timestamp });
    const merge = vi.spyOn(usageApi, 'importUsage').mockResolvedValue({ added: 2 });
    const { container } = render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(screen.queryByRole('button', { name: cn.usage_stats.clear_usage })).toBeNull();
    fireEvent.click(button('数据管理'));
    fireEvent.click(button(cn.usage_stats.export));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(backup).toHaveBeenCalledOnce();
    expect(useUsageStatsStore.getState().authsRefreshedAt).toBe(1);
    expect(vi.mocked(downloadBlob).mock.calls[0][0].filename).toMatch(/^usage-export-.*\.json$/);
    const input = container.querySelector('input[type=file]')!;
    const payload = { version: 1, usage: {} };
    fireEvent.change(input, { target: { files: [{ text: async () => JSON.stringify(payload) }] } });
    await waitFor(() => expect(merge).toHaveBeenCalledWith(payload, scopedRequest));
    expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
    useUsageStatsStore.setState({ authsRefreshedAt: 2 });
    fireEvent.click(button(cn.usage_stats.clear_usage));
    const { confirmation } = useNotificationStore.getState();
    expect(confirmation.isOpen).toBe(true);
    expect(confirmation.options?.variant).toBe('danger');
    expect(confirmation.options?.message).toBe(cn.usage_workspace.clear_confirm);
    expect(clear).not.toHaveBeenCalled();
    await act(async () => {
      await confirmation.options!.onConfirm();
    });
    expect(clear).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledWith(scopedRequest);
    expect(useUsageStatsStore.getState().authsRefreshedAt).toBeNull();
  });

  it('invalidates both pending confirmations on reconnect and on unmount', async () => {
    mockUsage();
    vi.mocked(usageApi.getUsagePrices).mockResolvedValue({ models: { alpha: zeroPrice } });
    const clear = vi.spyOn(usageApi, 'clearUsage').mockResolvedValue({ cleared: true });
    const clearPrices = vi.spyOn(usageApi, 'clearUsagePrices').mockResolvedValue({ status: 'ok' });
    const view = render(<UsagePage />);
    for (const invalidate of [reconnect, view.unmount]) {
      await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
      fireEvent.click(button('数据管理'));
      fireEvent.click(button(cn.usage_stats.clear_usage));
      const clearHistory = useNotificationStore.getState().confirmation.options!.onConfirm;
      useNotificationStore.getState().hideConfirmation();
      fireEvent.click(button(cn.usage_stats.model_price_title));
      fireEvent.click(button(cn.usage_stats.price_clear_all));
      const clearAllPrices = useNotificationStore.getState().confirmation.options!.onConfirm;
      invalidate();
      await act(async () => {
        await clearHistory();
        await clearAllPrices();
      });
      expect(clear).not.toHaveBeenCalled();
      expect(clearPrices).not.toHaveBeenCalled();
    }
  });

  it('keeps old confirmation callbacks invalid after leaving and re-entering a mounted layer', async () => {
    mockUsage();
    const clear = vi.spyOn(usageApi, 'clearUsage').mockResolvedValue({ cleared: true });
    const page = (layer: 'current' | 'stacked') => (
      <PageTransitionLayerContext.Provider value={PAGE_TRANSITION_LAYER_CONTEXT_VALUES[layer]}>
        <UsagePage />
      </PageTransitionLayerContext.Provider>
    );
    const { rerender } = render(page('current'));
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button('数据管理'));
    fireEvent.click(button(cn.usage_stats.clear_usage));
    const stale = useNotificationStore.getState().confirmation.options!.onConfirm;
    rerender(page('stacked'));
    rerender(page('current'));
    await act(async () => stale());
    expect(clear).not.toHaveBeenCalled();
    fireEvent.click(button(cn.usage_stats.clear_usage));
    await act(async () => useNotificationStore.getState().confirmation.options!.onConfirm());
    expect(clear).toHaveBeenCalledOnce();
  });

  it('drops a late file read and cancels a pending download when leaving its connection', async () => {
    mockUsage();
    const file = pending<string>();
    const response = pending<{ exported_at: string }>();
    const merge = vi.spyOn(usageApi, 'importUsage').mockResolvedValue({ added: 1 });
    const backup = vi.spyOn(usageApi, 'exportUsage').mockReturnValue(response.promise);
    const { container, unmount } = render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button('数据管理'));
    const text = vi.fn(() => file.promise);
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: { files: [{ text }] },
    });
    expect(text).toHaveBeenCalledOnce();
    reconnect();
    await act(async () => file.resolve('{"usage":{}}'));
    expect(merge).not.toHaveBeenCalled();
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button('数据管理'));
    fireEvent.click(button(cn.usage_stats.export));
    const signal = backup.mock.calls[0][0]!.signal;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => response.resolve({ exported_at: timestamp }));
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it('refreshes server costs and credential usage after billing changes without fetching details', async () => {
    const { summary, costs, auths, details } = mockUsage();
    const billing = { 'long-context': true, accelerated: false };
    const prices = { models: {}, billing, billing_revision: 'v1' };
    vi.mocked(usageApi.getUsagePrices).mockResolvedValue(prices);
    const next = { ...billing, accelerated: true };
    const put = vi.spyOn(usageApi, 'putUsageBilling').mockResolvedValue({
      ...prices, billing: next, billing_revision: 'v2',
    });
    const total = { amount_micros: 123456 };
    costs.mockResolvedValueOnce({ total: { amount: 1 } }).mockResolvedValue({
      total,
      coverage: { estimated: true, calculated_requests: 8 },
      by_model: [{ model: 'alpha', cost: total, estimated: true }],
      by_api: [{ api: 'endpoint', cost: total, coverage: { estimated: true } }],
    });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button(cn.usage_stats.model_price_title));
    fireEvent.click(button(cn.usage_stats.billing_title));
    fireEvent.click(screen.getByRole('checkbox', { name: cn.usage_stats.billing_accelerated }));
    fireEvent.click(button(cn.usage_stats.billing_save));
    const formatted = formatCost(0.123456, 'zh-CN');
    await screen.findByTitle(formatted);
    expect(put).toHaveBeenCalledExactlyOnceWith({ billing: next, billing_revision: 'v1' }, scopedRequest);
    expect(usageApi.getUsagePrices).toHaveBeenCalledOnce();
    for (const api of [summary, costs, auths]) expect(api).toHaveBeenCalledTimes(2);
    expect(details).not.toHaveBeenCalled();
    expect(button(/预估费用/).textContent).toContain(cn.usage_workspace.estimated);
    fireEvent.click(button(/预估费用/));
    expect(history().getByText(cn.usage_workspace.estimated_hint)).toBeTruthy();
    fireEvent.click(tab('模型与 API'));
    expect(history().getByText(cn.usage_workspace.estimated_hint)).toBeTruthy();
    const label = formatted + '（部分估算）';
    expect(within(history().getByRole('table')).getByText(label)).toBeTruthy();
    expect(button(/endpoint/).textContent).toContain(label);
  });

  it('shows server costs after restoring an official price and keeps missing breakdowns distinct from zero', async () => {
    const { costs } = mockUsage();
    const defaults = { alpha: { ...zeroPrice, 'input-per-million': 2.5 } };
    vi.mocked(usageApi.getUsagePrices)
      .mockResolvedValueOnce({ models: { alpha: zeroPrice }, defaults })
      .mockResolvedValue({ models: {}, defaults });
    vi.spyOn(usageApi, 'deleteUsagePrice').mockResolvedValue({});
    const amount = { amount_micros: 123456 };
    costs
      .mockResolvedValueOnce({ total: { amount_micros: 0 }, coverage: { calculated_requests: 8 } })
      .mockResolvedValueOnce({
        total: amount,
        by_model: [{ model: 'alpha', priced: true, cost: amount }],
        by_api: [{ api: 'endpoint', cost: amount }],
      })
      .mockResolvedValue({ total: amount });
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(button(/预估费用/).textContent).toContain(formatCost(0, 'zh-CN'));
    fireEvent.click(button(cn.usage_stats.model_price_title));
    fireEvent.click(button(cn.usage_stats.price_restore));
    const cost = formatCost(0.123456, 'zh-CN');
    await screen.findByTitle(cost);
    fireEvent.click(tab('模型与 API'));
    expect(within(history().getByRole('table')).getByText(cost)).toBeTruthy();
    expect(button(/endpoint/).textContent).toContain(cost);
    fireEvent.click(button(cn.usage_stats.range_7d));
    await history().findByText('alpha');
    const table = within(history().getByRole('table'));
    expect(table.getByRole('button', { name: cn.usage_stats.total_cost })).toBeTruthy();
    expect(table.getByText('—')).toBeTruthy();
    expect(button(/endpoint/).textContent).toContain('—');
  });

  it('refreshes the latest range when a price write finishes after a switch', async () => {
    const { summary, costs, tokens, auths } = mockUsage();
    const write = pending<{ status: string }>();
    const save = vi.spyOn(usageApi, 'patchUsagePrices').mockReturnValue(write.promise);
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button(cn.usage_stats.model_price_title));
    fireEvent.change(screen.getByLabelText(cn.usage_stats.model_name), {
      target: { value: 'alpha' },
    });
    fireEvent.click(button(cn.common.save));
    expect(save).toHaveBeenCalledOnce();
    fireEvent.click(button(cn.usage_stats.range_7d));
    await waitFor(() => expect(summary).toHaveBeenCalledTimes(2));
    await act(async () => write.resolve({ status: 'ok' }));
    await waitFor(() => expect(summary).toHaveBeenCalledTimes(3));
    expect(button(cn.usage_stats.range_7d).getAttribute('aria-pressed')).toBe('true');
    expect(
      summary.mock.calls.map(
        ([query]) => (Date.parse(query!.to!) - Date.parse(query!.from!)) / hour
      )
    ).toEqual([24, 168, 168]);
    const { from, to } = summary.mock.calls[2][0]!;
    for (const query of [costs, tokens, auths])
      expect(query.mock.lastCall?.[0]).toMatchObject({ from, to });
    expect(costs.mock.lastCall?.[0]?.bucket).toBe('day');
  });

  it('cancels a pending price write and ignores late success on a new connection', async () => {
    const { summary } = mockUsage();
    const write = pending<{ status: string }>();
    const save = vi.spyOn(usageApi, 'patchUsagePrices').mockReturnValue(write.promise);
    const notify = vi.spyOn(useNotificationStore.getState(), 'showNotification');
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    fireEvent.click(button(cn.usage_stats.model_price_title));
    fireEvent.change(screen.getByLabelText(cn.usage_stats.model_name), {
      target: { value: 'alpha' },
    });
    fireEvent.click(button(cn.common.save));
    const signal = save.mock.calls[0][1]!.signal;
    reconnect();
    expect(signal.aborted).toBe(true);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    await act(async () => write.resolve({ status: 'ok' }));
    expect(summary).toHaveBeenCalledTimes(2);
    expect(notify).not.toHaveBeenCalledWith(cn.usage_stats.price_saved, 'success');
    fireEvent.click(button(cn.usage_stats.model_price_title));
    expect((screen.getByLabelText(cn.usage_stats.model_name) as HTMLInputElement).value).toBe('');
  });

  it('retains editing and recovering prices when no history is available', async () => {
    const { summary } = mockUsage();
    summary.mockResolvedValue({ usage: { total_requests: 0 } });
    vi.mocked(usageApi.getUsagePrices).mockRejectedValueOnce(new Error('price read failed'));
    const save = vi.spyOn(usageApi, 'patchUsagePrices').mockResolvedValue({ status: 'ok' });
    render(<UsagePage />);
    await screen.findByText(cn.usage_stats.state_empty);
    fireEvent.click(button(cn.usage_stats.model_price_title));
    expect(button(cn.common.save).hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('重试'));
    await waitFor(() => expect(button(cn.common.save).hasAttribute('disabled')).toBe(false));
    fireEvent.change(screen.getByLabelText(cn.usage_stats.model_name), {
      target: { value: 'alpha' },
    });
    fireEvent.change(screen.getByLabelText(/^输入价格/), { target: { value: '0.25' } });
    fireEvent.click(button(cn.common.save));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        {
          alpha: {
            'input-per-million': 0.25,
            'output-per-million': 0,
            'cached-input-per-million': 0,
          },
        },
        scopedRequest
      )
    );
  });

  it('retries chart and summary failures without showing a misleading zero', async () => {
    const { summary, series } = mockUsage();
    summary.mockRejectedValueOnce(new Error('totals failed'));
    series.mockRejectedValueOnce(new Error('series failed'));
    render(<UsagePage />);
    await screen.findByText('totals failed');
    expect(history().queryByText('0')).toBeNull();
    fireEvent.click(button('重试'));
    await screen.findByText('series failed');
    fireEvent.click(button('重试'));
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(series).toHaveBeenCalledTimes(2);
    expect(summary).toHaveBeenCalledTimes(2);
  });

  it('shows scoped totals only and allows unaffected resources to open after a summary error', async () => {
    const { meta, summary } = mockUsage();
    meta.mockResolvedValue({
      usage: { enabled: true, available: true, total_tokens: 918273645, failure_count: 453 },
    });
    summary
      .mockResolvedValueOnce({ usage: { total_requests: 3 } })
      .mockRejectedValueOnce(new Error('missing summary'));
    render(<UsagePage />);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(history().queryByText('453')).toBeNull();
    expect(history().queryByText('918.3M')).toBeNull();
    fireEvent.click(button('刷新历史用量'));
    await screen.findByText('missing summary');
    fireEvent.click(tab('凭证'));
    await screen.findByText('Demo 1');
    fireEvent.click(tab('失败分析'));
    await screen.findByText(cn.usage_stats.failure_summary_empty);
  });

  it('keeps the legacy rates fallback and uses only recorded dates for all history', async () => {
    const { traffic, series } = mockUsage();
    traffic.mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 404 }));
    localStorage.setItem(rangeKey, 'all');
    render(<UsagePage />);
    await screen.findByText(cn.traffic.unsupported);
    await screen.findByRole('slider', { name: cn.usage_stats.requests_trend });
    expect(series.mock.calls[0][0]?.bucket).toBe('day');
    expect(history().queryByText(/1970/)).toBeNull();
    expect(screen.queryByRole('button', { name: cn.traffic.range })).toBeNull();
    fireEvent.click(screen.getByText(/历史记录均值/));
    expect(await screen.findByRole('slider', { name: 'TPM' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'RPM' })).toBeTruthy();
  });

  it('keeps translations and interpolation variables in sync', () => {
    const entries = (bundle: Record<string, string>) =>
      Object.entries(bundle).map(([key, value]) => [key, value.match(/{{\w+}}/g) ?? []]);
    for (const locale of [en, ru, tw]) {
      expect(entries(locale.usage_workspace)).toEqual(entries(cn.usage_workspace));
      expect(entries(locale.usage_stats.media_billing)).toEqual(
        entries(cn.usage_stats.media_billing)
      );
      expect(locale.usage_stats.media_realtime).toBeTruthy();
      expect(locale.usage_stats.media_live).toBeTruthy();
    }
  });
});

describe('usage timeline', () => {
  it('orders across years and fills only missing time buckets within the exact interval', () => {
    const range = { from: '2025-12-31T22:15:00Z', to: '2026-01-01T02:00:00Z' };
    const response = {
      items: [
        { bucket: '2026-01-01T01:00:00Z', group: 'a', requests: 3 },
        { bucket: '2025-12-31T23:00:00Z', group: 'a', requests: 7 },
        { bucket: '2025-12-31T23:00:00Z', group: 'b', requests: 1 },
      ],
    };
    const data = buildChartDataFromSeries(response, 'hour', 'requests', ['all', 'a'], range);
    expect(data.datasets[0].data).toEqual([0, 8, 0, 3]);
    expect(data.datasets[1].data).toEqual([0, 7, 0, 3]);
    const clipped = buildChartDataFromSeries(
      { ...response, truncated: true },
      'hour',
      'requests',
      ['all'],
      range
    );
    expect(clipped.datasets[0].data).toEqual([8, 0, 3]);
    expect(
      bucketTimeline([Date.parse(timestamp)], 'hour', {
        from: new Date(0).toISOString(),
        to: timestamp,
      })
    ).toHaveLength(1);
  });
});
