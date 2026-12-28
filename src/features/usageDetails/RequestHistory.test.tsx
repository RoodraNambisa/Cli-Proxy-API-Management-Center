import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/i18n';
import { useAuthStore } from '@/stores/useAuthStore';
import { apiClient } from '@/services/api/client';
import { usageApi } from '@/services/api/usage';
import { normalizeUsageDetail, useUsageStatsStore } from '@/stores/useUsageStatsStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { copyToClipboard } from '@/utils/clipboard';
import { downloadBlob } from '@/utils/download';
import { tierFields, normalizeEvidence } from '@/utils/usage/execution';
import { formatTps } from '@/utils/usage/throughput';
import { formatCost } from '@/utils/usage/trend';
import { RequestEventsDetailsCard } from './RequestHistory';
import {
  allColumns,
  groups,
  commonColumns,
  compactColumns,
  columnLabel,
  initialColumns,
  transportColumns,
  visibleColumns,
} from './columns';
import type { RequestEventsDetailsCardProps } from './rows';

vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn().mockResolvedValue(true) }));
vi.mock('@/utils/download', () => ({ downloadBlob: vi.fn() }));
const props: RequestEventsDetailsCardProps = {
  active: true,
  loading: false,
  range: {},
  availabilityStatus: 'ready',
  geminiKeys: [],
  interactionsKeys: [],
  claudeConfigs: [],
  codexConfigs: [],
  vertexConfigs: [],
  openaiProviders: [],
  authSummaries: [],
  availableModels: [],
  availableSources: [],
};
const localId = '84f99a2a-fdf7-49ca-b359-009ec670f113';
const first = '123456789abcdef0',
  last = 'fedcba0987654321';
const masked = 'sha256:' + 'a'.repeat(32);
const base = {
  timestamp: '2026-12-14T00:00:00Z',
  model: 'astra',
  auth_index: last,
  session_id: masked,
  request_id: localId,
  request_service_tier: 'default',
  effective_service_tier: 'priority',
  service_tier_source: 'priority',
  response_service_tier: 'priority',
  execution: {
    client_effort: 'low',
    client_update: 'high',
    outbound_effort: 'low',
    outbound_update: 'high',
    effort_source: 'update',
    response_effort: 'low',
    attempts: 1,
    status: 'completed',
  },
  tokens: { input_tokens: 10, cached_tokens: 7, output_tokens: 4, reasoning_tokens: 1 },
};
const measured = {
  ...base,
  latency_ms: 16_000,
  ttft_ms: 650,
  tps: 12.3125,
  tokens: { ...base.tokens, output_tokens: 197, reasoning_tokens: 91 },
};
const excluded = { ...measured, tps: null };
const slow = { ...base, latency_ms: 1_000_000, tps: 0.004 };
const workColumns = [
  'persistent_protocol',
  'client_work_mode',
  'outbound_work_mode',
  'response_work_mode',
  'confirmation',
  'renewal_status',
  'deadline_at',
] as const;
const paged = (items: unknown[]) => ({
  items,
  execution_filters_supported: true,
  request_path_supported: true,
  total: items.length,
});
const columns = (fields: string[]) =>
  useConfigStore.setState({
    config: {
      raw: {
        'usage-correlation-id-mode': 'masked',
        'config-fields-supported': true,
        'usage-detail-columns-supported': true,
        'management-ui': { 'usage-detail-columns': fields },
      },
    },
  });
const body = () => within(screen.getByRole('table'));
const open = async () => {
  fireEvent.click(body().getAllByText('astra')[0]);
  return within(await screen.findByRole('dialog'));
};
const fileContents = () =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    const calls = vi.mocked(downloadBlob).mock.calls;
    reader.readAsText(calls[calls.length - 1][0].blob);
  });
beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  useUsageStatsStore.getState().clearUsageStats();
  columns([]);
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({ items: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test('keeps a single ordered set of column IDs, four independent tier columns and seven compact columns', () => {
  const ids = groups.flatMap<string>(([, fields]) => [...fields]);
  expect(new Set(ids)).toEqual(new Set(allColumns));
  expect(new Set(ids).size).toBe(allColumns.length);
  expect(new Set(allColumns).size).toBe(allColumns.length);
  expect(allColumns.length).toBeLessThanOrEqual(64);
  expect(visibleColumns(workColumns, commonColumns)).toEqual(workColumns);
  for (const fields of [allColumns, initialColumns(false, []), initialColumns(true, [])]) {
    expect(fields[fields.indexOf('latency') + 1]).toBe('tps');
  }
  for (const defaults of [initialColumns(false, []), initialColumns(true, []), compactColumns]) {
    for (const key of [...workColumns, ...transportColumns]) expect(defaults).not.toContain(key);
  }
  expect(compactColumns).toHaveLength(7);
  expect(commonColumns.filter((c) => tierFields.some((k) => k === c))).toEqual([...tierFields]);
  expect(
    visibleColumns(['future_id', 'response_service_tier', 'model', 'model'], commonColumns)
  ).toEqual(['model', 'response_service_tier']);
  expect(visibleColumns(['future_id'], commonColumns)).toEqual(commonColumns);
  for (const lang of ['en', 'zh-CN', 'zh-TW', 'ru']) {
    for (const k of [...allColumns.map(columnLabel), 'throughput.unit', 'throughput.hint']) {
      expect(i18n.getResource(lang, 'translation', k), k + ' ' + lang).toBeTruthy();
    }
    const desk = i18n.getResource('zh-CN', 'translation', 'detail_desk');
    for (const key of Object.keys(desk)) {
      if (
        /^(proof_|protocol_|mode_|issue_|renewal_|check_work_mode)/.test(key) ||
        /^(group_transport|ws_|filter_ws|filter_websocket)/.test(key)
      ) {
        expect(
          i18n.getResource(lang, 'translation', 'detail_desk.' + key),
          key + ' ' + lang
        ).toBeTruthy();
      }
    }
  }
});

test('keeps the requested WebRTC mode separate from the observed media path', async () => {
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        model: 'astra',
        request_method: 'POST',
        request_path: '/v1/realtime/calls',
        media_usage: {
          kind: 'live',
          status: 'unknown',
          webrtc_mode: 'auto',
          webrtc_transport: 'relay',
          webrtc_control: 'none',
          webrtc_fallback: 'control_unavailable',
          webrtc_gap: 'no_final',
        },
      },
      {
        model: 'live',
        media_usage: {
          kind: 'live',
          status: 'reported',
          seconds: 4.4,
          webrtc_mode: 'auto',
          webrtc_transport: 'direct',
          webrtc_control: 'shared',
          webrtc_reconnects: 1,
        },
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  const dialog = await open();
  expect(dialog.getByText('CPA 中继')).toBeTruthy();
  expect(dialog.getByText('控制连接建立失败')).toBeTruthy();
  expect(dialog.getByText('未收到最终结算')).toBeTruthy();
  expect(dialog.queryByText(/session\.closed/)).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.getByText('CPA 与客户端共用')).toBeTruthy();
  expect(dialog.getByText('控制连接重连次数').nextElementSibling?.textContent).toBe('1');
  read.mockRestore();
});

test('explains missing WebRTC settlement separately from estimated speech', async () => {
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        model: 'gpt-live-1.2',
        request_method: 'POST',
        request_path: '/v1/realtime/calls',
        media_usage: { kind: 'live', status: 'unknown' },
      },
      {
        model: 'gpt-realtime-translate',
        media_usage: { kind: 'speech', status: 'estimated', seconds: 3 },
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  fireEvent.click(body().getAllByText('gpt-live-1.2')[0]);
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(/session\.closed/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.queryByText(/session\.closed/)).toBeNull();
  expect(dialog.getByText(/PCM16/)).toBeTruthy();
  expect(dialog.getByText('转写与翻译')).toBeTruthy();
  read.mockRestore();
});

test('shows independent media evidence on the request, including sessions without tokens', async () => {
  columns(['model', 'media_usage', 'media_cost']);
  const usage = {
    kind: 'live',
    status: 'reported',
    seconds: 60,
    active_seconds: 45.25,
    standby_seconds: 0,
    video_seconds: 8,
    project: true,
  };
  const cost = { status: 'estimated', amount_micros: 123456 };
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { model: 'astra', media_usage: usage, media_cost: cost },
      {
        model: 'image',
        media_usage: { kind: 'image', status: 'partial' },
        media_cost: { status: 'unknown', amount_micros: 0 },
        tokens: { image_output_tokens: 217 },
      },
      { model: 'free', media_cost: { status: 'reported', amount_micros: 0 } },
      { model: 'missing', media_cost: { status: 'partial' } },
      { model: 'legacy' },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  const amounts = Array.from(
    table.querySelectorAll('td[data-field="media_cost"]'),
    (el) => el.textContent
  );
  expect(amounts).toEqual([
    formatCost(0.123456, 'zh-CN') + '估算金额',
    '—金额未知',
    formatCost(0, 'zh-CN') + '按上报用量估算',
    '—仅部分可计算',
    '—',
  ]);
  const dialog = await open();
  const value = (label: string) => dialog.getByText(label).nextElementSibling?.textContent;
  const next = () => fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(value('用量来源')).toBe('上游上报');
  expect(value('金额依据')).toBe('估算金额');
  expect(value('多模态预估费用')).toBe(formatCost(0.123456, 'zh-CN'));
  expect(dialog.getByText(/OAuth.*公开 API.*上游上报.*实际扣费/)).toBeTruthy();
  expect(value('时长')).toBe('60 秒');
  expect(value('活跃时长')).toBe('45.25 秒');
  expect(value('视频时长')).toBe('8 秒');
  expect(value('待机时长')).toBe('0 秒');
  expect(value('项目初始化')).toBe('是');
  next();
  expect(value('用量来源')).toBe('部分用量');
  expect(value('金额依据')).toBe('金额未知');
  expect(value('多模态预估费用')).toBe('—');
  expect(dialog.getByText('217')).toBeTruthy();
  expect(dialog.queryByText('活跃时长')).toBeNull();
  next();
  expect(dialog.queryByText('用量来源')).toBeNull();
  expect(value('多模态预估费用')).toBe(formatCost(0, 'zh-CN'));
  expect(value('金额依据')).toBe('按上报用量估算');
  next();
  expect(value('多模态预估费用')).toBe('—');
  next();
  expect(dialog.queryByText('多模态计费')).toBeNull();
  expect(read).toHaveBeenCalledOnce();
});

test('keeps server audio-duration estimates and one-way scenarios inside the inspector', async () => {
  columns(['model', 'input_tokens', 'output_tokens', 'total_tokens', 'media_cost']);
  const cost = {
    status: 'estimated',
    estimate_method: 'audio_duration',
    amount_micros: 48000,
    estimated_input_tokens: 300,
    estimated_output_tokens: 600,
    input_only_micros: 19200,
    output_only_micros: 76800,
  };
  const usage = { kind: 'realtime', status: 'reported', seconds: 60 };
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { model: 'gpt-realtime', media_usage: usage, media_cost: cost },
      {
        model: 'gpt-realtime',
        tokens: { input_tokens: 4, output_tokens: 3, total_tokens: 7 },
        media_usage: { kind: 'realtime', status: 'partial', active_seconds: 12 },
        media_cost: {
          ...cost,
          status: 'partial',
          amount_micros: 9,
          estimated_input_tokens: 0,
          estimated_output_tokens: 81,
          input_only_micros: -2,
          output_only_micros: undefined,
        },
      },
      { model: 'older', media_usage: usage, media_cost: { status: 'estimated' } },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  const cells = (key: string) =>
    Array.from(table.querySelectorAll('td[data-field="' + key + '"]'), (cell) => cell.textContent);
  expect(cells('input_tokens')).toEqual(['0', '4', '0']);
  expect(cells('output_tokens')).toEqual(['0', '3', '0']);
  expect(cells('total_tokens')).toEqual(['0', '7', '0']);
  expect(cells('media_cost')[0]).toContain('估算金额');
  expect(cells('media_cost')[1]).toContain('仅部分可估算');
  expect(screen.queryByText('预计输入 Token')).toBeNull();
  expect(table.textContent).not.toContain(formatCost(0.0192, 'zh-CN'));
  fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));
  const records = JSON.parse(await fileContents());
  expect(records[0].media_cost).toEqual(cost);
  expect(records[0].tokens).toMatchObject({ input_tokens: 0, output_tokens: 0, total_tokens: 0 });
  fireEvent.click(body().getAllByText('gpt-realtime')[0]);
  const dialog = within(await screen.findByRole('dialog'));
  const value = (label: string) => dialog.getByText(label).nextElementSibling?.textContent;
  const next = () => fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(value('用量来源')).toBe('上游上报');
  expect(value('预计输入 Token')).toBe('300');
  expect(value('预计输出 Token')).toBe('600');
  expect(value('预估音频费')).toBe(formatCost(0.048, 'zh-CN'));
  expect(value('仅输入场景')).toBe(formatCost(0.0192, 'zh-CN'));
  expect(value('仅输出场景')).toBe(formatCost(0.0768, 'zh-CN'));
  expect(
    dialog.getByText(/50%.*10 Token.*50%.*20 Token.*历史、文字、缓存和静音.*上下限/)
  ).toBeTruthy();
  next();
  expect(value('活跃时长')).toBe('12 秒');
  expect(value('预计输入 Token')).toBe('0');
  expect(value('预计输出 Token')).toBe('81');
  expect(value('预估音频费')).toBe(formatCost(0.000009, 'zh-CN'));
  expect(value('仅输入场景')).toBe('—');
  expect(value('仅输出场景')).toBe('—');
  next();
  expect(dialog.queryByText('预计输入 Token')).toBeNull();
  expect(dialog.queryByText('仅输入场景')).toBeNull();
  expect(read).toHaveBeenCalledOnce();
});

test('keeps optional media exports separate and drops invalid or unknown amounts', async () => {
  const usage = { kind: 'realtime', status: 'estimated', project: false, seconds: 0.5 };
  const cost = { status: 'partial', amount_micros: 17 };
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        model: 'astra',
        media_usage: { ...usage, active_seconds: -1, video_seconds: '9', private: true },
        media_cost: { ...cost, private: true },
      },
      { media_cost: { status: 'unknown', amount_micros: 0 } },
      { media_cost: { status: 'reported', amount_micros: -4 } },
      { media_usage: { kind: 'image', status: 'unknown' } },
      { model: 'legacy' },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  expect(table.querySelector('[data-field="media_cost"],[data-field="media_usage"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));
  const json = JSON.parse(await fileContents());
  expect(json[0].media_usage).toEqual(usage);
  expect(json[0].media_cost).toEqual(cost);
  expect(json[1].media_cost).toEqual({ status: 'unknown' });
  expect(json[2].media_cost).toEqual({ status: 'reported' });
  expect(json[3]).not.toHaveProperty('media_cost');
  expect(json[4]).not.toHaveProperty('media_usage');
  fireEvent.click(screen.getByRole('button', { name: '导出 CSV' }));
  const [fields, firstRow, unknown] = (await fileContents())
    .split('\n')
    .map((line) => line.split(','));
  expect(firstRow[fields.indexOf('media_usage_status')]).toBe('"estimated"');
  expect(firstRow[fields.indexOf('media_usage_project')]).toBe('"false"');
  expect(firstRow[fields.indexOf('media_cost_status')]).toBe('"partial"');
  expect(firstRow[fields.indexOf('media_cost_amount_micros')]).toBe('"17"');
  expect(unknown[fields.indexOf('media_cost_amount_micros')]).toBe('""');
});

test('only accepts observed WebSocket fields and keeps ordinary HTTP and retries separate', () => {
  const legacy = { attempts: 2, credential_switches: 1, status: 'disconnected' };
  expect(
    normalizeEvidence({
      stream: true,
      upstream_transport: 'sse',
      ws_recovery: 'switched',
      execution: {
        ...legacy,
        client_transport: 'http',
        upstream_transport: 'http',
        ws_transfer: ['replay'],
        ws_connection: 'unknown',
        ws_recovery: { type: 'switched' },
      },
    })
  ).toEqual({ upstream_transport: 'sse', execution: legacy });
  expect(normalizeEvidence({ execution: { client_transport: 'http' } })).toEqual({});
  for (const execution of [
    { client_transport: 'websocket' },
    { upstream_transport: 'websocket' },
    { ws_connection: 'reused' },
    { ws_transfer: 'incremental' },
    { ws_recovery: 'reconnected' },
    { client_transport: 'http', upstream_transport: 'http', ws_recovery: 'fallback' },
  ]) {
    expect(normalizeEvidence({ execution })).toEqual({ execution });
  }
});

test('shows the two protocols once and only reports observed transfer, connection and recovery', async () => {
  columns(['model', ...transportColumns]);
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        model: 'astra',
        upstream_transport: 'sse',
        execution: {
          client_transport: 'http',
          upstream_transport: 'websocket',
          ws_transfer: 'replay',
          ws_connection: 'new',
          ws_recovery: 'switched',
        },
      },
      { execution: { ws_transfer: 'replay_required', ws_recovery: 'replay_requested' } },
      { upstream_transport: 'sse', execution: { attempts: 2, credential_switches: 1 } },
      {
        upstream_transport: 'sse',
        execution: {
          client_transport: 'websocket',
          upstream_transport: 'http',
          ws_recovery: 'fallback',
        },
      },
      {
        execution: {
          ws_transfer: 'incremental',
          ws_connection: 'reused',
          ws_recovery: 'reconnected',
        },
      },
      { execution: { ws_transfer: 'full' } },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  expect(body().getByRole('columnheader', { name: '上游协议' })).toBeTruthy();
  const cells = Array.from(table.querySelectorAll('tbody tr'), (row) =>
    transportColumns.map((key) => row.querySelector(`td[data-field="${key}"]`)?.textContent)
  );
  expect(cells).toEqual([
    ['HTTP', 'WebSocket', 'CPA 补全历史后重发', '新建', '已切换凭证'],
    ['—', '—', '需客户端重发', '—', '等待客户端完整重发'],
    ['—', 'SSE', '—', '—', '—'],
    ['WebSocket', 'HTTP (SSE)', '—', '—', '回退 HTTP'],
    ['—', '—', '增量', '复用', '上游重连'],
    ['—', '—', '全量', '—', '—'],
  ]);
  const dialog = await open();
  const next = () => fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.getByText('上游协议').nextElementSibling?.textContent).toBe('WebSocket');
  expect(dialog.getByText('WebSocket')).toBeTruthy();
  expect(dialog.queryByText('SSE')).toBeNull();
  expect(dialog.getByText('已切换凭证')).toBeTruthy();
  next();
  expect(dialog.getByText('等待客户端完整重发')).toBeTruthy();
  expect(dialog.queryByText('需客户端重发')).toBeNull();
  for (const label of ['客户端协议', '上游协议', '上游 WS 连接']) {
    expect(dialog.queryByText(label)).toBeNull();
  }
  next();
  expect(dialog.queryByText('传输与 WebSocket')).toBeNull();
  expect(dialog.getByText('SSE')).toBeTruthy();
  next();
  expect(dialog.getByText('上游协议').nextElementSibling?.textContent).toBe('HTTP (SSE)');
  expect(dialog.getByText('回退 HTTP')).toBeTruthy();
});

test('exports only the reported WS enums, leaving legacy protocols in their original location', async () => {
  const execution = {
    client_transport: 'websocket',
    upstream_transport: 'http',
    ws_transfer: 'replay',
    ws_connection: 'reused',
    ws_recovery: 'fallback',
    ws_recovery_reason: 'upgrade_rejected',
    ws_interrupt: 'local_cancel',
  };
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { execution: { ...execution, connection_id: 'private-id', input: 'private-content' } },
      {
        upstream_transport: 'sse',
        execution: {
          upstream_transport: 'sse',
          ws_transfer: 'private-text',
          ws_recovery_reason: 'private-reason',
          ws_interrupt: 'private-control',
        },
      },
      { upstream_transport: 'sse', execution },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  for (const key of transportColumns)
    expect(table.querySelector(`[data-field="${key}"]`)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '导出 CSV' }));
  const csv = await fileContents();
  expect(csv).not.toContain('private-');
  const [fields, current, legacy, both] = csv.split('\n').map((line) => line.split(','));
  expect(new Set(fields).size).toBe(fields.length);
  expect(current[fields.indexOf('upstream_transport')]).toBe('""');
  expect(legacy[fields.indexOf('upstream_transport')]).toBe('"sse"');
  expect(both[fields.indexOf('upstream_transport')]).toBe('"sse"');
  expect(both[fields.indexOf('execution_upstream_transport')]).toBe('"http"');
  for (const key of [...transportColumns, 'ws_interrupt', 'ws_recovery_reason'] as const) {
    const i = fields.indexOf('execution_' + key);
    expect(current[i]).toBe('"' + execution[key] + '"');
    expect(legacy[i]).toBe('""');
  }
  fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));
  const json = JSON.parse(await fileContents());
  expect(json[0].execution).toEqual(execution);
  expect(json[0]).not.toHaveProperty('upstream_transport');
  expect(json[1].upstream_transport).toBe('sse');
  expect(json[1]).not.toHaveProperty('execution');
  expect(json[2]).toMatchObject({ upstream_transport: 'sse', execution });
});

async function openExecutionOptions() {
  fireEvent.click(screen.getByRole('button', { name: '更多筛选' }));
  fireEvent.click(await screen.findByRole('button', { name: '执行情况' }));
}

test('uses one server execution filter for WS pagination, export and switching filters', async () => {
  columns(['model']);
  const supported = { execution_filters_supported: true, websocket_filters_supported: true };
  const snapshot = '100.0.201';
  const read = vi
    .spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ ...supported, items: [{ model: 'ordinary' }], total: 400 })
    .mockResolvedValueOnce({
      ...supported,
      items: Array.from({ length: 200 }, () => ({ model: 'first' })),
      total: 201,
      next_offset: 200,
      snapshot,
    })
    .mockResolvedValueOnce({ ...supported, items: [{ model: 'last' }], total: 201 })
    .mockResolvedValueOnce({ ...supported, items: [], total: 0 })
    .mockResolvedValueOnce({ ...supported, items: [{ model: 'reset' }] });
  render(<RequestEventsDetailsCard {...props} />);
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const choose = async (name: string) => {
    await openExecutionOptions();
    fireEvent.click(screen.getByRole('option', { name }));
  };
  await screen.findByText('ordinary');
  await choose('WebSocket 请求');
  await screen.findByText('第 1–200 条，共 201 条');
  click('下一页');
  await screen.findByText('last');
  expect(screen.getByText('第 201–201 条，共 201 条')).toBeTruthy();
  click('导出 JSON');
  expect(JSON.parse(await fileContents())).toMatchObject([{ model: 'last' }]);
  await choose('WS 中断与恢复');
  await screen.findByText('没有匹配结果');
  expect(screen.getByText('WS 中断与恢复')).toBeTruthy();
  click('全部');
  await screen.findByText('reset');
  const params = read.mock.calls.map(([, config]) => config?.params);
  expect(params[1]).toMatchObject({ execution_filter: 'websocket', offset: 0 });
  expect(params[2]).toMatchObject({ execution_filter: 'websocket', offset: 200, snapshot });
  expect(params[3]).toMatchObject({ execution_filter: 'ws_recovery', offset: 0 });
  expect(params[3]).not.toHaveProperty('snapshot');
  expect(params[4]).not.toHaveProperty('execution_filter');
});

test.each([undefined, false, 'true'])('hides WS filters for flag %j', async (flag) => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({
    ...paged([{ execution: { ws_recovery: 'fallback' } }, { model: 'ordinary' }]),
    websocket_filters_supported: flag,
  });
  render(<RequestEventsDetailsCard {...props} />);
  await openExecutionOptions();
  expect(screen.getByRole('option', { name: '兼容转换' })).toBeTruthy();
  expect(screen.queryByRole('option', { name: /WebSocket|WS 中断与恢复/ })).toBeNull();
});

test('blocks unverified rows and exports when only the WS capability disappears', async () => {
  const read = vi
    .spyOn(usageApi, 'getUsageDetails')
    .mockResolvedValueOnce({ items: [], websocket_filters_supported: true })
    .mockResolvedValueOnce(paged([{ model: 'unfiltered' }]))
    .mockResolvedValueOnce(paged([{ model: 'reset' }]));
  render(<RequestEventsDetailsCard {...props} />);
  await openExecutionOptions();
  fireEvent.click(screen.getByRole('option', { name: 'WS 中断与恢复' }));
  await screen.findByRole('alert');
  expect(screen.queryByRole('table')).toBeNull();
  expect(useUsageStatsStore.getState().usageDetails).toEqual([]);
  for (const name of ['导出 JSON', '导出 CSV']) {
    expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
  }
  fireEvent.click(screen.getByRole('button', { name: '清空筛选' }));
  await screen.findByText('reset');
  expect(read.mock.calls[2][0]).not.toHaveProperty('execution_filter');
});

test('keeps local transport columns across legacy pages without offering execution filters', async ({
  onTestFinished,
}) => {
  const { isAuthenticated, connectionStatus, serverIdMismatch } = useAuthStore.getState();
  onTestFinished(() => {
    useAuthStore.setState({ isAuthenticated, connectionStatus, serverIdMismatch });
    localStorage.clear();
  });
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    serverIdMismatch: false,
  });
  useConfigStore.setState({ config: { raw: {} } });
  const firstPage = {
    items: [{ model: 'first', upstream_transport: 'http' }],
    total: 3,
    next_offset: 2,
  };
  const read = vi
    .spyOn(usageApi, 'getUsageDetails')
    .mockResolvedValueOnce(firstPage)
    .mockResolvedValueOnce({
      items: [{ model: 'second', upstream_transport: 'websocket' }],
      total: 3,
    })
    .mockResolvedValueOnce(firstPage);
  const view = render(<RequestEventsDetailsCard {...props} />);
  await screen.findByText('first');
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  click('更多筛选');
  expect(screen.queryByRole('button', { name: '执行情况' })).toBeNull();
  expect(screen.queryByRole('group', { name: '执行筛选' })).toBeNull();
  click('更多筛选');
  click('切换列');
  expect(screen.getByText('仅此浏览器')).toBeTruthy();
  for (const name of ['上游协议', 'WS 中断与恢复']) {
    fireEvent.click(screen.getByRole('checkbox', { name }));
  }
  click('完成');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(body().getByText('HTTP')).toBeTruthy();
  click('下一页');
  await screen.findByText('second');
  expect(body().getByText('WebSocket')).toBeTruthy();
  expect(body().getByRole('columnheader', { name: 'WS 中断与恢复' })).toBeTruthy();
  view.unmount();
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByText('first');
  expect(body().getByText('HTTP')).toBeTruthy();
  const recovery = screen.getByRole('table').querySelector('td[data-field="ws_recovery"]');
  expect(recovery?.textContent).toBe('—');
  expect(read.mock.calls.map(([query]) => query?.offset)).toEqual([0, 2, 0]);
  for (const [query] of read.mock.calls) expect(query).not.toHaveProperty('execution_filter');
});

test('distinguishes the baseline, update and previous turn and copies the complete stored ID', async () => {
  const load = vi
    .spyOn(usageApi, 'getUsageDetails')
    .mockResolvedValue(paged([{ ...base, previous_effort: 'medium' }]));
  const { rerender } = render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().getByText('medium → high')).toBeTruthy();
  expect(body().getByText('本轮切换')).toBeTruthy();
  for (const key of tierFields)
    expect(body().getByRole('columnheader', { name: i18n.t(columnLabel(key)) })).toBeTruthy();
  expect(body().getByText('14')).toBeTruthy();
  const dialog = await open();
  expect(dialog.getByText(/上游回报的是顶层强度/)).toBeTruthy();
  expect(dialog.getByText('已脱敏')).toBeTruthy();
  expect(dialog.getByText(masked)).toBeTruthy();
  expect(dialog.getByText(localId)).toBeTruthy();
  expect(dialog.getByRole('link', { name: '记录方式' }).getAttribute('href')).toContain(
    'config-usage-correlation-id-mode'
  );
  fireEvent.click(dialog.getByRole('button', { name: '复制CPA 日志请求 ID' }));
  await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(localId));
  rerender(
    <RequestEventsDetailsCard
      {...props}
      authSummaries={[{ auth_index: last, label: 'Studio', name: 'codex:apikey:fixture' }]}
    />
  );
  expect(body().getByText('Studio')).toBeTruthy();
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(load).toHaveBeenCalledOnce();
});

test('links only the selected local request and leaves existing identifiers intact', async ({
  onTestFinished,
}) => {
  const { isAuthenticated, connectionStatus, serverIdMismatch } = useAuthStore.getState();
  onTestFinished(() => {
    useAuthStore.setState({ isAuthenticated, connectionStatus, serverIdMismatch });
  });
  const raw = { 'usage-correlation-id-mode': 'masked', 'request-capture-supported': true };
  useConfigStore.setState({ config: { raw } });
  useAuthStore.setState({
    isAuthenticated: true,
    connectionStatus: 'connected',
    serverIdMismatch: false,
  });
  const load = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { ...base, source: 'private@example.invalid', upstream_request_id: 'remote' },
      {
        ...base,
        request_id: undefined,
        client_request_id: 'client',
        upstream_request_id: 'remote',
      },
      { ...base, request_id: 'beef1234', auth_index: 'private@example.invalid', model: 'a/b+v2' },
    ])
  );
  render(
    <MemoryRouter>
      <RequestEventsDetailsCard {...props} />
    </MemoryRouter>
  );
  await screen.findByRole('table');
  const dialog = await open();
  const link = (name: string) => dialog.queryByRole('link', { name })?.getAttribute('href');
  const next = () => fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(link('请求抓取')).toBe(
    '/logs?tab=capture&request_id=' + localId + '&auth_index=' + last + '&model=astra'
  );
  expect(link('请求日志')).toBe('/logs?tab=files&request_id=' + localId);
  next();
  expect(dialog.getByText('remote')).toBeTruthy();
  expect(link('请求抓取')).toBeUndefined();
  expect(link('请求日志')).toBeUndefined();
  next();
  expect(link('请求抓取')).toBe('/logs?tab=capture&request_id=beef1234&model=a%2Fb%2Bv2');
  expect(link('请求日志')).toBe('/logs?tab=files&request_id=beef1234');
  act(() => useConfigStore.setState({ config: { raw: {} } }));
  expect(link('请求抓取')).toBeUndefined();
  expect(link('请求日志')).toBe('/logs?tab=files&request_id=beef1234');
  act(() => useAuthStore.setState({ serverIdMismatch: true }));
  expect(link('请求日志')).toBeUndefined();
  act(() => useAuthStore.setState({ serverIdMismatch: false, isAuthenticated: false }));
  expect(link('请求日志')).toBeUndefined();
  act(() => useAuthStore.setState({ isAuthenticated: true }));
  act(() => useConfigStore.setState({ config: { raw, runtimeRole: 'sentinel-solver' } }));
  expect(link('请求抓取')).toBeUndefined();
  expect(link('请求日志')).toBeUndefined();
  expect(link('记录方式')).toContain('config-usage-correlation-id-mode');
  expect(load).toHaveBeenCalledOnce();
  expect(downloadBlob).not.toHaveBeenCalled();
});

test('does not mistake request history replay for a switch and never guesses from the same session', async () => {
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      base,
      { ...base, previous_effort: 'high' },
      {
        ...base,
        execution: { effort_source: 'previous_response', outbound_effort: 'low' },
        reasoning_effort: 'high',
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().getAllByText('会话更新')).toHaveLength(2);
  expect(body().queryByText('本轮切换')).toBeNull();
  expect(body().getByText('沿用前次会话更新')).toBeTruthy();
});

test('shows request TPS with its unit and full-duration hint, omitting unavailable details', async () => {
  const unavailable = [
    excluded,
    { ...measured, tps: 0 },
    { ...base, failed: true, latency_ms: 1500, ttft_ms: 650 },
    { ...base, latency_ms: 0 },
  ];
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(paged([measured, ...unavailable, slow]));
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  const label = i18n.t('throughput.tps');
  const hint = i18n.t('throughput.hint');
  const unit = i18n.t('throughput.unit');
  const formatted = formatTps(measured.tps, i18n.language);
  expect(formatted).not.toBe('—');
  const header = body().getByRole('columnheader', { name: label });
  expect(header.previousElementSibling?.getAttribute('data-field')).toBe('latency');
  expect(header.title).toBe(hint);
  const cells = table.querySelectorAll<HTMLTableCellElement>('td[data-field="tps"]');
  expect(Array.from(cells, (cell) => cell.textContent)).toEqual([
    formatted,
    ...unavailable.map(() => '—'),
    formatTps(slow.tps, i18n.language),
  ]);
  expect(within(cells[0]).getByTitle(unit).textContent).toBe(formatted);
  const notes = screen.getByText(i18n.t('usage_workspace.field_notes'));
  fireEvent.click(notes);
  expect(notes.closest('details')?.open).toBe(true);
  expect(notes.parentElement?.textContent).toContain(hint);
  const dialog = await open();
  expect(dialog.getByText(label)).toBeTruthy();
  expect(dialog.getByTitle('197 Token ÷ 16 s · ' + hint).textContent).toBe(formatted + ' ' + unit);
  fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.queryByText(label)).toBeNull();
});

test('keeps inline timing and cache share while previewing custom columns', async () => {
  columns(['model', 'latency', 'attempts', 'credential_switches', 'total_tokens']);
  const load = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        ...base,
        response_model: 'hidden-model',
        latency_ms: 123,
        ttft_ms: 80,
        tps: 32.52,
        execution: { attempts: 0, credential_switches: 0 },
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().queryByText('hidden-model')).toBeNull();
  expect(body().queryByRole('columnheader', { name: i18n.t('throughput.tps') })).toBeNull();
  const checkSummaries = () => {
    const table = screen.getByRole('table');
    const latency = table.querySelector('td[data-field="latency"]')!;
    expect(latency.textContent).toContain('123');
    expect(latency.querySelector('small')?.textContent).toMatch(/首字 80/);
    const tokens = table.querySelector('td[data-field="total_tokens"]')!;
    expect(tokens.textContent).toContain('14');
    expect(tokens.querySelector('small')?.textContent).toBe('缓存 70%');
  };
  checkSummaries();
  expect(body().getAllByText('0')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: '切换列' }));
  const chooser = within(screen.getByRole('dialog'));
  expect(chooser.getAllByRole('checkbox')).toHaveLength(allColumns.length);
  fireEvent.click(chooser.getByRole('checkbox', { name: '响应 Service Tier' }));
  expect(body().getByText('priority')).toBeTruthy();
  for (const field of ['tps', 'ttft_ms', 'cached_tokens'] as const) {
    fireEvent.click(chooser.getByRole('checkbox', { name: i18n.t(columnLabel(field)) }));
    expect(screen.getByRole('table').querySelector('td[data-field="' + field + '"]')).toBeTruthy();
    checkSummaries();
  }
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(body().queryByText('priority')).toBeNull();
  expect(body().queryByRole('columnheader', { name: i18n.t('throughput.tps') })).toBeNull();
  checkSummaries();
  expect(load).toHaveBeenCalledOnce();
});

test('keeps compound cells alongside separately saved metrics and skips unavailable values', async () => {
  columns(['latency', 'ttft_ms', 'cached_tokens', 'total_tokens']);
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { ...base, latency_ms: 6500, ttft_ms: 650 },
      {
        ...base,
        latency_ms: 100,
        first_packet_ms: 50,
        tokens: { input_tokens: 0, cached_tokens: 5 },
      },
      { ...base, latency_ms: 200, tokens: { input_tokens: 1, cached_tokens: 3 } },
    ])
  );
  const view = render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  expect(table.querySelectorAll('td[data-field="latency"] small')).toHaveLength(1);
  expect(body().getByText(/首字 650/)).toBeTruthy();
  expect(body().getAllByText('缓存 70%')).toHaveLength(1);
  expect(table.querySelectorAll('td[data-field="total_tokens"] small')).toHaveLength(1);
  expect(table.querySelector('td[data-field="cached_tokens"]')?.textContent).toBe('7');
  view.unmount();
  columns(['ttft_ms', 'cached_tokens']);
  render(<RequestEventsDetailsCard {...props} />);
  const only = await screen.findByRole('table');
  expect(only.querySelector('td[data-field="latency"],td[data-field="total_tokens"]')).toBeNull();
  expect(body().queryByText(/首字 |缓存 70%/)).toBeNull();
});

test('exports unrounded numeric TPS even when hidden and leaves missing values empty', async () => {
  columns(['model']);
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(paged([measured, excluded, slow]));
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  expect(table.querySelector('[data-field="tps"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '导出 CSV' }));
  const [header, first, missing, tiny] = (await fileContents())
    .split('\n')
    .map((line) => line.split(','));
  const index = header.indexOf('tps');
  expect(index).toBe(header.indexOf('latency_ms') + 1);
  expect(header[index + 1]).toBe('ttft_ms');
  expect(first).toHaveLength(header.length);
  expect(missing).toHaveLength(header.length);
  expect(first[index]).toBe('"' + measured.tps + '"');
  expect(missing[index]).toBe('""');
  expect(tiny[index]).toBe('"0.004"');
  fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));
  const json = JSON.parse(await fileContents());
  expect(json[0]).toMatchObject({ latency_ms: 16_000, tps: measured.tps, ttft_ms: 650 });
  expect(json[1]).not.toHaveProperty('tps');
  expect(json[2].tps).toBe(slow.tps);
});

test('renders a retry path and round trips only bounded protocol fields on each export', async () => {
  const endpoint = 'wss://[2001:db8::1]:8080/v1/responses';
  const previous = 'https://origin.example.invalid/v1/responses';
  const steps = [
    {
      upstream_target: previous,
      upstream_transport: 'sse',
      ws_recovery: 'fallback',
      ws_connection: 'fixture-auth',
      number: 1,
      outcome: 'failed',
      duration_ms: 0,
      status_code: 503,
      auth_index: first,
      error_code: 'server_error',
      headers: { Authorization: 'fixture-auth' },
      message: 'private payload',
    },
    {
      upstream_target: 'https://example.invalid/?fixture-auth',
      upstream_transport: 'websocket',
      ws_connection: 'reused',
      number: 9,
      outcome: 'success',
      duration_ms: 84,
      status_code: 200,
      auth_index: last,
    },
  ];
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({
    ...paged([
      {
        ...base,
        upstream_target: endpoint,
        upstream_request_id: 'upstream-id',
        error_message: '=formula',
        failure_stage: 'delivery',
        credential_selected: false,
        execution: { ...base.execution, attempts: 9, credential_switches: 1 },
        attempt_details: steps,
      },
    ]),
    attempt_auth_labels: { [first]: 'Studio A', [last]: 'Studio B' },
  });
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().getByText('重试 8 次')).toBeTruthy();
  for (const [label, type] of [
    ['导出 CSV', 'csv'],
    ['导出 JSON', 'json'],
  ]) {
    fireEvent.click(screen.getByRole('button', { name: label }));
    const defaultFile = await fileContents();
    expect(defaultFile).not.toMatch(/upstream_target|origin.example|2001:db8/);
    const optIn = screen.getByRole<HTMLInputElement>('checkbox', { name: '本次导出含上游目标' });
    fireEvent.click(optIn);
    fireEvent.click(screen.getByRole('button', { name: label }));
    const file = await fileContents();
    expect(optIn.checked).toBe(false);
    expect(file).toContain(endpoint);
    expect(file).toContain(previous);
    expect(file).not.toMatch(/private payload|fixture-auth|attempt_auth_labels/);
    if (type === 'json') {
      const [row] = JSON.parse(file);
      expect(row).not.toHaveProperty('tps');
      expect(row.attempt_details).toHaveLength(2);
      expect(row.credential_selected).toBe(false);
      expect(row.attempt_details[0]).toMatchObject({
        duration_ms: 0,
        status_code: 503,
        error_code: 'server_error',
      });
    } else {
      expect(file.split('\n')[0].split(',')).not.toContain('tps');
      expect(file).toContain("'=formula");
      expect(file).toContain('upstream-id');
      for (const key of [
        'attempt_details',
        'failure_stage',
        'credential_selected',
        'error_message',
      ])
        expect(file.split('\n')[0]).toContain(key);
    }
  }
  const dialog = await open();
  expect(dialog.getByText(previous)).toBeTruthy();
  expect(dialog.getAllByText('HTTP (SSE)').length).toBeGreaterThan(0);
  expect(dialog.getAllByText('回退 HTTP').length).toBeGreaterThan(0);
  expect(dialog.getByText(endpoint)).toBeTruthy();
  expect(dialog.getByText('Studio A')).toBeTruthy();
  expect(dialog.getByText('Studio B')).toBeTruthy();
  expect(dialog.getByText('中间省略 7 次尝试')).toBeTruthy();
  expect(dialog.getByText('server_error')).toBeTruthy();
  expect(dialog.getByText('重试 8 次 · 换凭证 1 次')).toBeTruthy();
  expect(read).toHaveBeenCalledOnce();
});

test('shows the exact channel and OAuth account in attempts while retaining the optional index', async () => {
  columns(['model', 'source', 'auth_index', 'attempt_chain']);
  const unknown = 'eeeeeeeeeeeed00d';
  const key = 'sk-test-usage-channel';
  const attempts = [first, unknown, last].map((auth_index, i) => ({
    number: i + 1,
    auth_index,
    outcome: i === 2 ? 'success' : 'failed',
  }));
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({
    ...paged([
      {
        ...base,
        source: 'person@example.invalid',
        execution: { attempts: 3, credential_switches: 2 },
        attempt_details: attempts,
      },
    ]),
    attempt_auth_labels: { [first]: 'Parent', [unknown]: key, [last]: masked },
  });
  render(
    <RequestEventsDetailsCard
      {...props}
      openaiProviders={[
        {
          name: 'Parent',
          prefix: 'legacy',
          baseUrl: 'https://example.invalid',
          apiKeyEntries: [{ apiKey: key, authIndex: first, channelName: 'Fast lane' }],
        },
      ]}
      authSummaries={[
        { auth_index: last, label: last, name: 'person.json', email: 'person@example.invalid' },
      ]}
    />
  );
  const table = await screen.findByRole('table');
  expect(table.querySelector('[data-field="auth_index"] span')?.textContent).toBe(last);
  expect(table.querySelector('[data-field="source"] span')?.textContent).toBe(
    'person@example.invalid'
  );
  expect(table.querySelector('[data-field="attempt_chain"] span')?.textContent).toBe(
    'Fast lane → 凭证 · …d00d → person@example.invalid'
  );
  expect(table.innerHTML).not.toContain(key);
  const trace = (await open()).getByRole('list', { name: i18n.t('detail_desk.attempt_detail') });
  expect(trace.textContent).not.toMatch(
    /123456789abcdef0|fedcba0987654321|eeeeeeeeeeeed00d|sha256/
  );
  expect(trace.innerHTML).not.toContain(key);
  expect(within(trace).getByText('Fast lane').title).toBe(first);
  expect(within(trace).getByText('person@example.invalid').title).toBe(last);
  expect(read).toHaveBeenCalledOnce();
});

test('keeps non-standard API keys out of source cells and both exports', async () => {
  const key = 'tiny/key';
  const other = 'sk-secret-fixture-key';
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { ...base, source: key, auth_index: undefined },
      { ...base, source: other, auth_index: first },
    ])
  );
  render(
    <RequestEventsDetailsCard
      {...props}
      codexConfigs={[{ apiKey: key, channelName: 'Cloud', prefix: 'old' }]}
      authSummaries={[
        { auth_index: first, name: first, label: other, account_type: 'api_key', account: other },
      ]}
    />
  );
  const table = await screen.findByRole('table');
  expect(body().getByText('Cloud')).toBeTruthy();
  expect(table.innerHTML).not.toMatch(/tiny\/key|sk-secret-fixture-key|k:[\da-f]{16}/);
  for (const name of ['导出 CSV', '导出 JSON']) {
    fireEvent.click(screen.getByRole('button', { name }));
    const file = await fileContents();
    expect(file).not.toContain(key);
    expect(file).not.toContain(other);
    expect(file).toContain(first);
  }
});

test('never keeps an oversized, disordered, unrelated, or arbitrary trace', () => {
  const execution = { attempts: 2 };
  for (const steps of [
    new Array(17).fill({}),
    [{ number: 2 }, { number: 1 }],
    [{ number: 1 }, { number: 3 }],
    [{ number: 1 }],
    [null, 1],
    [{ number: 1 }, { number: 1 }],
  ]) {
    expect(
      normalizeEvidence({ execution, attempt_details: steps }).attempt_details
    ).toBeUndefined();
  }
  const out = normalizeEvidence({
    execution,
    attempt_details: [
      {
        number: 1,
        auth_index: 'a@example.invalid',
        duration_ms: -8,
        headers: {},
        outcome: 'injected',
        status_code: 701,
      },
      { number: 2, outcome: 'failed', error_code: '<html/>' },
    ],
  });
  expect(out.attempt_details).toEqual([
    { number: 1, outcome: 'unknown' },
    { number: 2, outcome: 'failed' },
  ]);
  expect(
    normalizeEvidence({ execution: { deadline_at: 253402300800, effort_source: 'future' } })
  ).toEqual({});
  expect(
    normalizeUsageDetail({ tokens: { input_tokens: 10, output_tokens: 4 } }, 0).tokens
  ).not.toHaveProperty('total_tokens');
});

test('persistent mode preserves a separate update level without claiming upstream confirmation', async () => {
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        ...base,
        work_mode: 'persistent',
        execution: {
          outbound_effort: 'persistent',
          outbound_update: 'high',
          effort_source: 'top_level',
        },
      },
      { ...base, execution: { deadline_at: 1800000123, deadline_reason: 'inherited' } },
      {
        ...base,
        execution: {
          response_persistent: true,
          deadline_at: 1800000123,
          deadline_reason: 'activated',
        },
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().getByText('持续工作 · high')).toBeTruthy();
  expect(body().getByText('仅见请求')).toBeTruthy();
  expect(body().getByText('沿用前次截止时间')).toBeTruthy();
  expect(body().getByText('上游已确认')).toBeTruthy();
});

test('shows mode evidence alongside raw effort and reserves the check for a direct deadline', async () => {
  columns(['model', 'response_effort', ...workColumns]);
  const deadline_at = 1800000123;
  const persistent = {
    client: 'responses',
    outbound: 'responses',
    response: 'responses',
    client_clock: true,
    clock: true,
    sent: true,
  };
  const execution = { response_effort: 'high', response_persistent: true };
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { ...base, persistent, execution },
      {
        ...base,
        persistent,
        execution: { ...execution, deadline_at, deadline_reason: 'turn_start' },
      },
      { ...base, persistent, execution: { ...execution, deadline_at, deadline_reason: 'updated' } },
      { ...base, execution: { deadline_at, deadline_reason: 'inherited' } },
      { ...base, execution: { response_persistent: true } },
      { ...base, execution: { response_effort: 'disabled' } },
      { ...base, execution: { response_effort: 'persistent' } },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = await screen.findByRole('table');
  const cells = (row: number) =>
    Object.fromEntries(
      Array.from(table.querySelectorAll('tbody tr')[row].querySelectorAll('td[data-field]')).map(
        (td) => [td.getAttribute('data-field')!, td.textContent ?? '']
      )
    );
  expect(cells(0)).toMatchObject({
    persistent_protocol: '公开 Responses',
    client_work_mode: '24h · clock',
    outbound_work_mode: '24h · clock',
    response_work_mode: '24h',
    response_effort: 'high',
    confirmation: '响应参数一致',
    renewal_status: '—',
    deadline_at: '—',
  });
  expect(cells(1)).toMatchObject({
    confirmation: '上游已确认新回合',
    renewal_status: '—',
    deadline_at: new Date(deadline_at * 1000).toLocaleString('zh-CN'),
  });
  expect(cells(2)).toMatchObject({ confirmation: '已确认续期', renewal_status: '已确认续期' });
  expect(cells(3)).toMatchObject({ confirmation: '沿用前次截止时间', response_work_mode: '—' });
  expect(cells(4)).toMatchObject({ confirmation: '参数回显', persistent_protocol: '—' });
  for (const key of workColumns) expect(cells(5)[key]).toBe('—');
  expect(cells(5).response_effort).toBe('disabled');
  expect(cells(6)).toMatchObject({
    response_effort: 'persistent',
    response_work_mode: 'persistent',
    confirmation: '参数回显',
  });

  const dialog = await open();
  const next = () => fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.getByText('响应参数一致').querySelector('svg')).toBeNull();
  expect(dialog.getByText('high')).toBeTruthy();
  expect(dialog.getByText('CPA 出站 · 已发送')).toBeTruthy();
  next();
  expect(dialog.getByText('上游已确认新回合').querySelector('svg')).toBeTruthy();
  expect(dialog.queryByText(/续期/)).toBeNull();
  expect(dialog.getByText(cells(1).deadline_at).getAttribute('datetime')).toBe(
    new Date(deadline_at * 1000).toISOString()
  );
  next();
  expect(dialog.getByText('已确认续期').querySelector('svg')).toBeTruthy();
  next();
  expect(dialog.getByText('沿用前次截止时间').querySelector('svg')).toBeNull();
  next();
  expect(dialog.getByText('参数回显').querySelector('svg')).toBeNull();
  next();
  expect(dialog.queryByText(/持续工作/)).toBeNull();
  expect(read).toHaveBeenCalledOnce();
});

test('surfaces changes and lost tools without asserting dispatch for unsent requests', async () => {
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        model: 'astra',
        status_code: 200,
        persistent: { client: 'explicit', outbound: 'codex', sent: false },
      },
      {
        ...base,
        failed: true,
        execution: { renewal_requested: true },
        persistent: {
          client: 'conflict',
          outbound: 'responses',
          sent: true,
          client_renewal: true,
          client_clock: true,
        },
      },
      {
        ...base,
        execution: { renewal_requested: true },
        persistent: { client_renewal: true, outbound_renewal: true, sent: true },
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().getByText('无法确认 · 需检查')).toBeTruthy();
  expect(body().getByText('已发送 · 需检查')).toBeTruthy();
  const dialog = await open();
  expect(dialog.getByText('persistent')).toBeTruthy();
  expect(dialog.getByText('disabled')).toBeTruthy();
  expect(dialog.getByText(/Codex 用 disabled 表示持续工作/)).toBeTruthy();
  expect(dialog.getByText('字面 persistent → Codex 原生')).toBeTruthy();
  expect(dialog.getByText('出站工作模式已改写')).toBeTruthy();
  expect(dialog.queryByText(/已发送|已确认/)).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.getByText(/顶层固定档位与 24h 截止设置冲突/)).toBeTruthy();
  expect(dialog.getByText(/出站未保留续期/)).toBeTruthy();
  expect(dialog.getByText(/出站未保留客户端的 clock 工具/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.getByText('续期已发送')).toBeTruthy();
  expect(dialog.queryByText(/clock|已确认/)).toBeNull();
});

test('exports only reported persistent fields on the current page, independent of visibility', async () => {
  columns(['model']);
  const persistent = {
    client: 'explicit',
    outbound: 'responses',
    response: 'responses',
    sent: true,
    client_renewal: true,
    outbound_renewal: true,
    clock: true,
    client_clock: true,
  };
  const execution = { response_effort: 'high', renewal_requested: true, response_persistent: true };
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      { ...base, persistent: { ...persistent, tools: 'private-tool' }, execution },
      {
        ...base,
        persistent: { sent: false, client: 'private-client' },
        work_mode: 'persistent',
        execution: { outbound_update: 'disabled', response_effort: 'disabled' },
      },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  expect(body().queryByText('持续工作协议')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '导出 CSV' }));
  const csv = await fileContents();
  const [header, first, second] = csv.split('\n');
  expect(csv).not.toMatch(/private-tool|private-client/);
  const fields = header.split(',');
  const values = first.split(','),
    legacy = second.split(',');
  expect(values).toHaveLength(fields.length);
  for (const [key, value] of Object.entries(persistent)) {
    const index = fields.indexOf('persistent_' + key);
    expect(values[index]).toBe('"' + value + '"');
    expect(legacy[index]).toBe('""');
  }
  expect(legacy[fields.indexOf('execution_response_effort')]).toBe('"disabled"');
  fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));
  const json = JSON.parse(await fileContents());
  expect(json[0].persistent).toEqual(persistent);
  expect(json[0].execution).toEqual(execution);
  expect(json[1]).not.toHaveProperty('persistent');
  expect(read).toHaveBeenCalledOnce();
});

test('a changed filter cannot reopen a request with the same visible cells from another session', async () => {
  const read = vi
    .spyOn(usageApi, 'getUsageDetails')
    .mockResolvedValueOnce(paged([{ ...base, request_id: '' }]))
    .mockResolvedValueOnce(paged([{ ...base, request_id: '', session_id: 'another' }]));
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByRole('table');
  await open();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '已重试' }));
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(read.mock.calls[1][0]?.execution_filter).toEqual('retried');
});

test('retains previous page on a shrinking legacy list with an empty tail', async () => {
  const load = vi
    .spyOn(usageApi, 'getUsageDetails')
    .mockResolvedValueOnce({
      items: Array.from({ length: 200 }, () => base),
      total: 208,
      next_offset: 200,
    })
    .mockResolvedValueOnce({ items: [], total: 38 })
    .mockResolvedValueOnce(paged([base]));
  render(<RequestEventsDetailsCard {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '下一页' }));
  await waitFor(() => expect(screen.queryByRole('table')).toBeNull());
  fireEvent.click(await screen.findByRole('button', { name: '上一页' }));
  await screen.findByRole('table');
  expect(load.mock.calls.map(([q]) => q?.offset)).toEqual([0, 200, 0]);
});

test('shows interruption receipts and continuation evidence only when reported', async () => {
  columns(['model', 'result', ...transportColumns]);
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue(
    paged([
      {
        model: 'astra',
        execution: {
          status: 'incomplete',
          incomplete_reason: 'interrupted',
          ws_interrupt: 'accepted',
        },
      },
      {
        model: 'child',
        execution: {
          status: 'completed',
          ws_connection: 'reused',
          ws_transfer: 'incremental',
          ws_recovery: 'resumed',
          ws_recovery_reason: 'interrupted',
        },
      },
      {
        model: 'replay',
        execution: {
          ws_connection: 'new',
          ws_transfer: 'client_replay',
          ws_recovery: 'reconnected',
          ws_recovery_reason: 'upstream_disconnected',
        },
      },
      { model: 'legacy', execution: { status: 'incomplete', incomplete_reason: 'interrupted' } },
    ])
  );
  render(<RequestEventsDetailsCard {...props} />);
  const table = within(await screen.findByRole('table'));
  expect(table.getByText('上游已接受中断')).toBeTruthy();
  expect(table.getByText('中断后已续接')).toBeTruthy();
  expect(table.getByText('客户端完整重发')).toBeTruthy();
  expect(table.getByText('上游连接已断开')).toBeTruthy();
  const dialog = await open();
  const next = () => fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
  expect(dialog.getByText('上游已接受中断')).toBeTruthy();
  expect(dialog.getByText('响应被中断')).toBeTruthy();
  next();
  expect(dialog.getByText('中断后已续接')).toBeTruthy();
  expect(dialog.getByText('上一条响应被中断')).toBeTruthy();
  next();
  expect(dialog.getByText('客户端完整重发')).toBeTruthy();
  expect(dialog.getByText('上游连接已断开')).toBeTruthy();
  next();
  expect(dialog.getByText('响应被中断')).toBeTruthy();
  expect(dialog.queryByText('上游已接受中断')).toBeNull();
  expect(dialog.queryByText('WS 中断回执')).toBeNull();
});

test('ignores raw gateway URLs from untrusted records', () => {
  for (const value of [
    'https://example.invalid/private/v1/responses',
    'https://user@example.invalid/v1/responses',
    'wss://a.invalid/realtime?model=custom',
    'ws://sk-secret.test',
    'file:///root',
    'http://host#local',
  ]) {
    expect(normalizeEvidence({ upstream_target: value })).toEqual({});
  }
});

test('sends attempt-aware upstream filters only to supporting servers', async () => {
  columns(['model']);
  const support = { execution_filters_supported: true, upstream_filters_supported: true };
  const read = vi
    .spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ ...support, items: [{ model: 'initial-upstream' }] })
    .mockResolvedValueOnce({ ...support, items: [{ model: 'switched-upstream' }] })
    .mockResolvedValueOnce({
      execution_filters_supported: true,
      items: [{ model: 'incorrect-upstream' }],
    });
  render(<RequestEventsDetailsCard {...props} />);
  await screen.findByText('initial-upstream');
  await openExecutionOptions();
  fireEvent.click(screen.getByRole('option', { name: '重试切换上游目标' }));
  await screen.findByText('switched-upstream');
  expect(read.mock.calls[1]?.[1]?.params).toMatchObject({
    execution_filter: 'target_switch',
    offset: 0,
  });
  await openExecutionOptions();
  fireEvent.click(screen.getByRole('option', { name: '上游 HTTP（SSE）' }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  expect(screen.queryByText('incorrect-upstream')).toBeNull();
});
