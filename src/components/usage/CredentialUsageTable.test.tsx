import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usageApi } from '@/services/api/usage';
import { useConfigStore } from '@/stores/useConfigStore';
import i18n from '@/i18n';
import cn from '@/i18n/locales/zh-CN.json';
import type { UsageAuthModelsResponse, UsageAuthSummary, UsageRangeQuery } from '@/types';
import { CredentialStatsCard } from './CredentialStatsCard';
import { CredentialUsageTable } from './CredentialUsageTable';

const range = { from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z' };
const row: UsageAuthSummary = {
  auth_index: 'example',
  label: 'Studio',
  provider: 'codex',
  type: 'codex',
  account_type: 'api_key',
  success_count: 1066,
  failure_count: 23,
  total_requests: 1089,
  tokens: { total_tokens: 505, input_tokens: 499, output_tokens: 6, cached_tokens: 19 },
};
const model = {
  model: 'test-model',
  total_requests: 2000,
  success_count: 1950,
  failure_count: 50,
  total_tokens: 3400,
  tokens: {
    input_tokens: 2800,
    output_tokens: 600,
    cache_tokens: 200,
    cached_tokens: 200,
    reasoning_tokens: 42,
    cache_creation_tokens: 5,
  },
};
const toggle = (name = 'Studio') =>
  fireEvent.click(within(screen.getByText(name).closest('tr')!).getByRole('button'));
const table = (rows = [row], range?: UsageRangeQuery) => (
  <CredentialUsageTable loading={false} rows={rows} range={range} />
);
const scopeButton = (scope: 'current_range' | 'all_time') =>
  screen.getByRole('button', { name: i18n.t(`throughput.${scope}`) });

function pendingModels() {
  let finish!: (response: UsageAuthModelsResponse) => void;
  const promise = new Promise<UsageAuthModelsResponse>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('resolves channels and OAuth metadata without printing opaque labels or keys', ({ onTestFinished }) => {
  const { config } = useConfigStore.getState();
  onTestFinished(() => useConfigStore.setState({ config }));
  const apiKey = 'sk-usage-fixture-hidden';
  const index = 'abc0000000000021';
  useConfigStore.setState({
    config: {
      codexApiKeys: [
        { apiKey, management: { 'credential-index': index }, channelName: 'North', prefix: 'old' },
      ],
    },
  });
  const read = vi.spyOn(usageApi, 'getUsageAuthModels');
  const { container } = render(
    table([
      { auth_index: index, label: 'codex-apikey', name: apiKey, account_type: 'api_key' },
      { authIndex: 'abc0000000000022', label: 'abc0000000000022', name: 'codex:apikey:old', email: 'staff@example.invalid' },
      { auth_index: 'abc0000000000023', label: 'sha256:' + '1'.repeat(64), name: 'archive.json' },
      { auth_index: 'abc0000000000024', label: apiKey, account_type: 'api_key', account: 'not-a-label', stale: true },
      { auth_index: 'abc0000000000025', channel_name: 'West', name: 'k:0000000000000000' },
    ])
  );
  expect(screen.getByText('North').title).toBe(index);
  for (const name of ['staff@example.invalid', 'archive.json', 'West', '凭证 · …0024']) {
    expect(screen.getByText(name)).toBeTruthy();
  }
  expect(container.textContent).not.toMatch(/abc0000|sha256:|codex:apikey|k:000/);
  expect(container.innerHTML).not.toMatch(/sk-usage-fixture-hidden|not-a-label/);
  expect(read).not.toHaveBeenCalled();
});

it('keeps same-name credentials with a shared suffix independently expandable', async () => {
  const ids = ['111111111111beef', '222222222222beef'];
  const read = vi.spyOn(usageApi, 'getUsageAuthModels').mockResolvedValue({ models: [] });
  const records = ids.map((auth_index) => ({ auth_index, label: 'Shared' }));
  const view = render(table(records));
  const labels = screen.getAllByText(/^Shared/);
  expect(new Set(labels.map((node) => node.textContent)).size).toBe(2);
  expect(labels.map((node) => node.title)).toEqual(ids);
  for (const i of [1, 0]) {
    fireEvent.click(within(labels[i].closest('tr')!).getByRole('button'));
    await screen.findByText(cn.usage_stats.credential_models_empty);
    expect(read.mock.lastCall?.[0]).toBe(ids[i]);
  }
  const before = labels.map((el) => el.textContent);
  view.rerender(table([...records].reverse()));
  expect(screen.getAllByText(/^Shared/).map((el) => el.textContent)).toEqual(before.reverse());
});

it('separates the selected period from cumulative model input, output, cache, write and reasoning counts', async () => {
  const read = vi.spyOn(usageApi, 'getUsageAuthModels').mockResolvedValue({ models: [model] });
  render(table());
  expect(read).not.toHaveBeenCalled();
  expect(screen.getByText('Codex · API Key')).toBeTruthy();
  expect(screen.getByText('1,089')).toBeTruthy();
  expect(screen.getByText('成功 1,066')).toBeTruthy();
  expect(screen.getByText('缓存 19')).toBeTruthy();
  toggle();
  const tr = within((await screen.findByText('test-model')).closest('tr')!);
  expect(read).toHaveBeenCalledWith('example', expect.any(AbortSignal));
  expect(screen.getByText(cn.usage_workspace.auth_models_all)).toBeTruthy();
  expect(screen.queryByRole('group', { name: cn.usage_stats.credential_models })).toBeNull();
  for (const label of [
    '2,000',
    '3.4K',
    '输入 2.8K',
    '输出 600',
    '缓存 200',
    '写缓存 5',
    '思考 42',
    '97.5%',
  ])
    expect(tr.getByText(label)).toBeTruthy();
  expect(tr.getByText('输入 2.8K').title).toBe('2,800');
  expect(tr.queryByText('缓存 400')).toBeNull();
  toggle();
  toggle();
  await screen.findByText('test-model');
  expect(read).toHaveBeenCalledTimes(1);
});

it('keeps missing values distinct from zero and never adds cache to the reported total', async () => {
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockResolvedValue({ models: [{ model: 'minimal', total_tokens: 0 }] });
  render(
    table([
      {
        auth_index: 'one',
        name: 'One',
        tokens: { input_tokens: 32, cache_tokens: 0, total_tokens: 32 },
      },
    ])
  );
  expect(screen.getByText('输出 —')).toBeTruthy();
  expect(screen.getByText('缓存 0')).toBeTruthy();
  toggle('One');
  const tr = within((await screen.findByText('minimal')).closest('tr')!);
  expect(tr.getByText('0')).toBeTruthy();
  expect(tr.queryByText(/输入/)).toBeNull();
  expect(tr.getAllByRole('cell')[3].textContent).toBe('—');
  expect(read).toHaveBeenCalledOnce();
});

it('sorts credentials by highest average TPS and shows separate credential and model averages', async () => {
  const onSortChange = vi.fn();
  const read = vi.spyOn(usageApi, 'getUsageAuthModels').mockResolvedValue({
    range_supported: true,
    models: [{ ...model, performance: { tps: 18.75, tps_samples: 2 } }],
  });
  render(
    <CredentialStatsCard
      authUsage={[{ ...row, performance: { tps: 47.25, tps_samples: 4 } }]}
      loading={false}
      range={range}
      query={{ page: 1, pageSize: 25, search: '', sortBy: 'total_requests', sortOrder: 'desc' }}
      pagination={{ serverSide: true, page: 1, pageSize: 25, total: 1, totalPages: 1 }}
      onPageChange={vi.fn()}
      onPageSizeChange={vi.fn()}
      onSearchChange={vi.fn()}
      onSortChange={onSortChange}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: cn.usage_stats.credential_sort_label }));
  fireEvent.click(screen.getByRole('option', { name: i18n.t('throughput.highest') }));
  expect(onSortChange).toHaveBeenCalledWith('tps', 'desc');
  const average = i18n.t('throughput.average');
  expect(screen.getByRole('columnheader', { name: average })).toBeTruthy();
  const credentialTps = within(screen.getByText('Studio').closest('tr')!).getByText('47.25');
  expect(credentialTps.closest('td')?.dataset.label).toBe(average);
  expect(credentialTps.title).toContain(i18n.t('throughput.samples', { count: 4 }));
  expect(read).not.toHaveBeenCalled();
  toggle();
  const tr = within((await screen.findByText('test-model')).closest('tr')!);
  expect(read).toHaveBeenCalledWith('example', expect.any(AbortSignal), range);
  const modelTps = tr.getByText('18.75');
  expect(modelTps.closest('td')?.dataset.label).toBe(average);
  expect(modelTps.title).toContain(i18n.t('throughput.samples', { count: 2 }));
  expect(scopeButton('current_range').getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText(cn.usage_workspace.auth_models_all)).toBeNull();
});

it.each([undefined, false])(
  'labels legacy model results as all time when range_supported is %s',
  async (range_supported) => {
    const read = vi
      .spyOn(usageApi, 'getUsageAuthModels')
      .mockResolvedValue({ models: [model], range_supported });
    render(table([row], range));
    toggle();
    await screen.findByText('test-model');
    expect(read).toHaveBeenCalledWith('example', expect.any(AbortSignal), range);
    expect(screen.getByText(cn.usage_workspace.auth_models_all)).toBeTruthy();
    expect(screen.queryByText(i18n.t('throughput.current_range'))).toBeNull();
    toggle();
    toggle();
    expect(screen.getByText(cn.usage_workspace.auth_models_all)).toBeTruthy();
    expect(read).toHaveBeenCalledOnce();
  }
);

it('caches each scope separately and resets to the parent bounds even on the same record', async () => {
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockResolvedValueOnce({ models: [model], range_supported: true })
    .mockResolvedValueOnce({ models: [{ model: 'historical' }] })
    .mockResolvedValueOnce({ models: [], range_supported: true });
  const view = render(table([row], range));
  toggle();
  await screen.findByText('test-model');
  fireEvent.click(scopeButton('all_time'));
  expect(screen.queryByText('test-model')).toBeNull();
  await screen.findByText('historical');
  expect(read).toHaveBeenLastCalledWith('example', expect.any(AbortSignal));
  expect(scopeButton('all_time').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(scopeButton('current_range'));
  expect(screen.getByText('test-model')).toBeTruthy();
  expect(screen.queryByText('historical')).toBeNull();
  fireEvent.click(scopeButton('all_time'));
  view.rerender(table([row], { ...range }));
  expect(screen.getByText('historical')).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
  const next = { to: range.to };
  view.rerender(table([row], next));
  expect(screen.queryByText('historical')).toBeNull();
  await screen.findByText(cn.usage_stats.credential_models_empty);
  expect(read).toHaveBeenLastCalledWith('example', expect.any(AbortSignal), next);
  expect(scopeButton('current_range').getAttribute('aria-pressed')).toBe('true');
  expect(read).toHaveBeenCalledTimes(3);
});

it('cancels a pending scope switch without caching a late response and allows a scoped retry', async () => {
  const pending = pendingModels();
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ models: [{ model: 'historical' }] })
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValueOnce({ models: [model], range_supported: true });
  render(table([row], range));
  toggle();
  expect(scopeButton('current_range').getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(scopeButton('all_time'));
  expect(read.mock.calls[0][1]?.aborted).toBe(true);
  await screen.findByText('historical');
  await act(async () => pending.finish({ models: [{ model: 'late' }], range_supported: true }));
  expect(screen.queryByText('late')).toBeNull();
  fireEvent.click(scopeButton('current_range'));
  await screen.findByRole('alert');
  expect(screen.queryByText('historical')).toBeNull();
  fireEvent.click(screen.getByText(cn.usage_workspace.retry));
  await screen.findByText('test-model');
  expect(read).toHaveBeenLastCalledWith('example', expect.any(AbortSignal), range);
  fireEvent.click(scopeButton('all_time'));
  expect(screen.getByText('historical')).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(4);
});

it('aborts only when the parent bounds change and ignores a late legacy response', async () => {
  const pending = pendingModels();
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ range_supported: true, models: [model] });
  const view = render(table([row], range));
  toggle();
  const signal = read.mock.calls[0][1];
  view.rerender(table([row], { ...range }));
  expect(signal?.aborted).toBe(false);
  expect(read).toHaveBeenCalledOnce();
  const next = { ...range, to: '2026-01-03T00:00:00Z' };
  view.rerender(table([row], next));
  expect(signal?.aborted).toBe(true);
  expect(read).toHaveBeenLastCalledWith('example', expect.any(AbortSignal), next);
  await screen.findByText('test-model');
  await act(async () => pending.finish({ models: [{ model: 'late' }] }));
  expect(screen.queryByText('late')).toBeNull();
  expect(screen.getByText('test-model')).toBeTruthy();
  expect(scopeButton('current_range').getAttribute('aria-pressed')).toBe('true');
});

it('cancels reads after a row switch and ignores late responses even on the same index after refresh', async () => {
  const pending = pendingModels();
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ models: [{ model: 'second-model' }] })
    .mockResolvedValueOnce({ models: [{ model: 'refreshed' }] });
  const view = render(table([row, { auth_index: 'b', name: 'Other' }]));
  toggle();
  toggle('Other');
  await screen.findByText('second-model');
  expect(read.mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => pending.finish({ models: [model] }));
  expect(screen.queryByText('test-model')).toBeNull();
  view.rerender(table([{ ...row }]));
  toggle();
  await screen.findByText('refreshed');
  expect(read).toHaveBeenCalledTimes(3);
});

it('offers retry and caches an empty result on this page', async () => {
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValue({ models: [] });
  render(table());
  expect(screen.getByText('Studio')).toBeTruthy();
  toggle();
  expect((await screen.findByRole('alert')).textContent).toContain(
    cn.usage_stats.credential_not_found
  );
  fireEvent.click(screen.getByText(cn.usage_workspace.retry));
  await screen.findByText(cn.usage_stats.credential_models_empty);
  toggle();
  toggle();
  await screen.findByText(cn.usage_stats.credential_models_empty);
  expect(read).toHaveBeenCalledTimes(2);
});
