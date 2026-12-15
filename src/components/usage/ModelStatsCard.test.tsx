import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, expect, it } from 'vitest';
import i18n from '@/i18n';
import { ModelStatsCard, type ModelStat } from './ModelStatsCard';

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

function row(model: string, tps?: number): ModelStat {
  return {
    model,
    requests: 3,
    successCount: 3,
    failureCount: 0,
    hasOutcomeCounts: true,
    tokens: 125,
    cost: null,
    averageLatencyMs: null,
    totalLatencyMs: null,
    latencySampleCount: 0,
    performance: tps === undefined ? undefined : { tps, tps_samples: 2 },
  };
}

it('sorts by unrounded numeric TPS and keeps missing and invalid values last both ways', () => {
  const rows = [
    row('missing'),
    row('slower', 9.5),
    row('invalid', Number.NaN),
    row('zero', 0),
    row('fast', 12.501),
    row('fastest', 12.502),
  ];
  render(<ModelStatsCard modelStats={rows} loading={false} hasPrices={false} />);
  const order = () =>
    screen
      .getAllByRole('row')
      .slice(1)
      .map((tr) => within(tr).getAllByRole('cell')[0].textContent);
  const sort = screen.getByRole('button', { name: i18n.t('throughput.average') });
  expect(sort.title).toBe(i18n.t('throughput.hint'));
  expect(screen.getByText('slower').closest('tr')?.textContent).toContain('9.5');
  expect(screen.getByText('9.5').title).toContain(i18n.t('throughput.samples', { count: 2 }));
  expect(screen.getByText('missing').closest('tr')?.textContent).toContain('—');
  fireEvent.click(sort);
  expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('descending');
  expect(order()).toEqual(['fastest', 'fast', 'slower', 'missing', 'invalid', 'zero']);
  fireEvent.click(sort);
  expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
  expect(order()).toEqual(['slower', 'fast', 'fastest', 'missing', 'invalid', 'zero']);
});

it('falls back to requests when a new range lacks TPS and keeps the cost column aligned', () => {
  const { rerender } = render(
    <ModelStatsCard modelStats={[row('recent', 4.5)]} loading={false} hasPrices />
  );
  fireEvent.click(screen.getByRole('button', { name: i18n.t('throughput.average') }));
  const rows = [row('legacy'), { ...row('busy'), requests: 20 }];
  rerender(<ModelStatsCard modelStats={rows} loading={false} hasPrices />);
  expect(screen.queryByRole('button', { name: i18n.t('throughput.average') })).toBeNull();
  expect(screen.getByRole('button', { name: i18n.t('usage_stats.total_cost') })).toBeTruthy();
  const first = within(screen.getAllByRole('row')[1]);
  expect(first.getByText('busy')).toBeTruthy();
  expect(first.getAllByRole('cell')).toHaveLength(screen.getAllByRole('columnheader').length);
});
