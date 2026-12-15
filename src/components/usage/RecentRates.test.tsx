import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { UsageRatesResponse } from '@/types';
import { RecentRates } from './RecentRates';

vi.mock('./UsageChart', () => ({
  UsageChart: ({ title }: { title: string }) => <div role="img" aria-label={title} />,
}));

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

const recorded = (data: UsageRatesResponse) => (
  <RecentRates resource={{ status: 'ready', data, error: '' }} />
);

it('uses the recorded window average in the summary and keeps only RPM and TPM charts', async () => {
  render(
    recorded({
      window_minutes: 30,
      rpm: 2,
      tpm: 600,
      performance: { tps: 17.5, tps_samples: 4 },
      items: [{ bucket: '2026-01-01T00:00:00Z', rpm: 3, tpm: 900 }],
    })
  );
  const summary = screen
    .getByText(i18n.t('usage_workspace.recorded_rates', { minutes: 30 }))
    .closest('summary')!;
  expect(summary.textContent).toContain(i18n.t('throughput.average'));
  const value = screen.getByText('17.5');
  expect(summary.contains(value)).toBe(true);
  expect(value.title).toContain(i18n.t('throughput.samples', { count: 4 }));
  fireEvent.click(summary);
  const charts = await screen.findAllByRole('img');
  expect(charts.map((chart) => chart.getAttribute('aria-label'))).toEqual(['RPM', 'TPM']);
});

it.each([undefined, 0, -1, Infinity])(
  'omits unusable TPS (%s) without inferring it from token totals or TPM',
  (tps) => {
    const performance = tps === undefined ? undefined : { tps };
    render(recorded({ token_count: 18000, tpm: 600, rpm: 2, performance }));
    expect(screen.getByText('TPM')).toBeTruthy();
    expect(screen.queryByText(i18n.t('throughput.average'))).toBeNull();
  }
);
