import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usageApi } from '@/services/api/usage';
import i18n from '@/i18n';
import cn from '@/i18n/locales/zh-CN.json';
import type { UsageAuthModelsResponse, UsageAuthSummary } from '@/types';
import { CredentialUsageTable } from './CredentialUsageTable';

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
const table = (rows = [row]) => <CredentialUsageTable loading={false} rows={rows} />;
beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
  expect(screen.getByText(cn.usage_workspace.auth_models_all)).toBeTruthy();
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
  expect(read).toHaveBeenCalledOnce();
});

it('cancels reads after a row switch and ignores late responses even on the same index after refresh', async () => {
  let done!: (result: UsageAuthModelsResponse) => void;
  const read = vi
    .spyOn(usageApi, 'getUsageAuthModels')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          done = resolve;
        })
    )
    .mockResolvedValueOnce({ models: [{ model: 'second-model' }] })
    .mockResolvedValueOnce({ models: [{ model: 'refreshed' }] });
  const view = render(table([row, { auth_index: 'b', name: 'Other' }]));
  toggle();
  toggle('Other');
  await screen.findByText('second-model');
  expect(read.mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => done({ models: [model] }));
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
