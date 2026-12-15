import { StrictMode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import type { RequestLogItem } from '@/services/api/logs';
import { usageApi } from '@/services/api/usage';
import { RequestTps } from './LogTps';

const file: RequestLogItem = {
  id: 'file-one',
  request_id: '1234abcd',
  kind: 'request',
  timestamp: '2026-12-15T00:00:00Z',
  model: 'fixture',
  path: '/v1/responses',
  status: 200,
  bytes: 10,
  indexed: true,
};
const match = { request_id: file.request_id, tps: 21.25 };

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [match] });
});

const legacy = {
  request_id: file.request_id,
  latency_ms: 2000,
  tokens: { output_tokens: 45, reasoning_tokens: 15 },
};

test('uses the normalized full-request TPS for eligible legacy usage', async () => {
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue({ items: [legacy] });
  render(<RequestTps request={file} />);
  const metric = await screen.findByTitle(i18n.t('throughput.hint'));
  expect(metric.textContent).toBe(i18n.t('throughput.tps') + ' 22.5');
  await act(async () => {
    await i18n.changeLanguage('ru');
  });
  expect(screen.getByTitle(i18n.t('throughput.hint')).textContent).toContain('22,5');
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
});

test.each([
  { items: [match, { request_id: file.request_id, failed: true }], has_more: false },
  { items: [match, { request_id: 'unrelated' }] },
  { items: [{ ...legacy, tps: null }] },
  { items: [match], has_more: true },
  { items: [match], next_offset: 1 },
  { items: [match], total_matched: 2 },
  { items: [{ ...match, request_id: file.request_id + '-suffix' }] },
  { items: [{ upstream_request_id: file.request_id, tps: 12.5 }] },
  { items: [{ ...match, request_path: '/v1/messages' }] },
  { items: [{ ...match, model: 'another' }] },
  { items: [{ ...match, timestamp: '2025-12-15T00:00:00Z' }] },
  { items: [{ ...match, failed: true }] },
  { items: [{ request_id: file.request_id }] },
])('omits ambiguous, conflicting or missing TPS for %o', async (response) => {
  vi.mocked(usageApi.getUsageDetails).mockResolvedValue(response);
  const view = await act(async () => render(<RequestTps request={file} />));
  expect(usageApi.getUsageDetails).toHaveBeenCalledOnce();
  expect(view.container.textContent).toBe('');
});

test.each(['', '--------', 'invalid/id', 'sk-placeholder'])(
  'skips the usage lookup for an unusable request ID %s',
  async (request_id) => {
    await act(async () => render(<RequestTps request={{ ...file, request_id }} />));
    expect(usageApi.getUsageDetails).not.toHaveBeenCalled();
  }
);

test('cancels stale lookups and ignores late results even if the adapter resolves', async () => {
  let finish!: () => void;
  const lookup = vi.mocked(usageApi.getUsageDetails).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ items: [match] });
      })
  );
  const show = (request: RequestLogItem) => (
    <StrictMode>
      <RequestTps request={request} />
    </StrictMode>
  );
  const view = await act(async () => render(show(file)));
  expect(lookup).toHaveBeenCalledOnce();
  const next = { ...file, id: 'file-two', request_id: '1234abce' };
  lookup.mockResolvedValue({ items: [{ request_id: next.request_id, tps: 34.75 }] });
  await act(async () => view.rerender(show(next)));
  expect(lookup.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => finish());
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(screen.getByTitle(i18n.t('throughput.hint')).textContent).toContain('34.75');
  view.unmount();
  expect(lookup.mock.calls[1][1]?.signal?.aborted).toBe(true);
});
