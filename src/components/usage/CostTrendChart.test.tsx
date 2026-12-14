import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { UsageCostSeriesItem, UsageCostsResponse } from '@/types';
import { formatCost } from '@/utils/usage/trend';
import i18n from '@/i18n';
import { CostTrendChart } from './CostTrendChart';

const line = vi.hoisted(() => vi.fn((_props: ChartProps) => null));
vi.mock('react-chartjs-2', () => ({ Line: line }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
vi.mock('@/stores', () => ({ useThemeStore: () => 'light' }));

const at = (hour: number) => new Date(Date.UTC(2026, 11, 1, hour)).toISOString();
const zero = { amount_micros: 0 };
const free = { cost: zero, requests: 1, coverage: { calculated_requests: 1 } };
const unpriced = {
  cost: zero,
  requests: 1,
  total_tokens: 9,
  coverage: { priced_requests: 0, priced_tokens: 0, calculated_requests: 0, calculated_tokens: 0 },
};
const idle = { ...unpriced, requests: 0, total_tokens: 0 };
const unknown = {
  ...unpriced,
  coverage: { ...unpriced.coverage, priced_requests: 1, priced_tokens: 9 },
};
const partial = {
  cost: zero,
  requests: 1,
  total_tokens: 9,
  coverage: { priced_requests: 0, calculated_requests: 0, priced_tokens: 4, calculated_tokens: 4 },
};

type ChartProps = {
  data: { datasets: { data: (number | null)[]; pointRadius: number | number[] }[] };
  options: {
    plugins: {
      tooltip: {
        callbacks: {
          label: (item: {
            dataset: { label: string };
            dataIndex: number;
            parsed: { y: number | null };
          }) => string;
        };
      };
    };
  };
  plugins: { afterEvent?: (chart: unknown, args: unknown) => void }[];
};

function show(items: (UsageCostSeriesItem | undefined)[], extra: UsageCostsResponse = {}) {
  const series = items.flatMap((item, index) => (item ? [{ bucket: at(index), ...item }] : []));
  render(
    <CostTrendChart
      resource={{ status: 'ready', error: '', data: { bucket: 'hour', series, ...extra } }}
      range={{ from: at(0), to: at(items.length) }}
      onPrices={vi.fn()}
    />
  );
}

function chart() {
  const props = line.mock.lastCall![0];
  const slider = screen.getByRole('slider');
  const points = props.data.datasets[0].data;
  const tooltip = (index: number) =>
    props.options.plugins.tooltip.callbacks.label({
      dataset: { label: 'USD' },
      dataIndex: index,
      parsed: { y: points[index] },
    });
  const read = (key: string) => {
    fireEvent.keyDown(slider, { key });
    return slider.getAttribute('aria-valuetext');
  };
  return { points, tooltip, read, props };
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('zh-CN');
});

it('keeps a gap for usage without a price between a free request and a paid request', () => {
  show([free, unpriced, { cost: { amount_micros: 5000 } }]);
  const { points, read, tooltip, props } = chart();
  expect(points).toEqual([0, null, 0.005]);
  expect(props.data.datasets[0].pointRadius).toEqual([3, 0, 3]);
  expect(read('Home')).toContain(formatCost(0, 'zh-CN'));
  expect(read('ArrowRight')).toContain('未定价');
  expect(tooltip(1)).toContain('未定价');
  expect(tooltip(1)).not.toContain(formatCost(0, 'zh-CN'));
  expect(read('End')).toContain(formatCost(0.005, 'zh-CN'));
});

it('shows an auxiliary-only zero beside an unpriced bucket even if the entire total is zero', () => {
  show([{ ...partial, requests: 0, total_tokens: 4 }, unpriced], { total: zero });
  const { points, read } = chart();
  expect(points).toEqual([0, null]);
  expect(read('Home')).toContain(formatCost(0, 'zh-CN'));
  expect(read('End')).toContain('未定价');
});

it('keeps zero and positive auxiliary subtotals marked partial in both readouts', () => {
  show([partial, { ...partial, cost: { amount_micros: 5000 } }, unknown]);
  const { points, read, tooltip } = chart();
  expect(points).toEqual([0, 0.005, null]);
  for (const [i, value] of [0, 0.005].entries()) {
    const label = formatCost(value, 'zh-CN') + '（部分）';
    expect(read(i === 0 ? 'Home' : 'ArrowRight')).toContain(label);
    expect(tooltip(i)).toContain(label);
  }
  expect(read('End')).toContain('—');
  expect(tooltip(2)).toContain('—');
});

it('treats omitted and explicitly inactive buckets as empty and preserves active gaps', () => {
  show([free, undefined, idle, unknown, { requests: 1, cost: {} }, free]);
  const { points, read, tooltip } = chart();
  expect(points).toEqual([0, 0, 0, null, null, 0]);
  read('Home');
  for (const i of [1, 2]) {
    expect(read('ArrowRight')).toContain(formatCost(0, 'zh-CN'));
    expect(tooltip(i)).not.toContain('未定价');
  }
  expect(read('ArrowRight')).toContain('—');
});

it('does not infer a calculated zero from neighboring paid buckets or the overall coverage', () => {
  show(
    [
      { cost: { amount: 1 } },
      { cost: zero, requests: 1 },
      { ...free, cost: { currency: 'EUR', amount: 1 } },
    ],
    { coverage: { calculated_requests: 1, total_requests: 3 } }
  );
  expect(chart().points).toEqual([1, null, null]);
});

it('keeps an older single-bucket report with aggregate calculation counts readable', () => {
  show([{ cost: zero }], { coverage: { calculated_requests: 1 } });
  expect(chart().points).toEqual([0]);
});

it('does not use archived coverage to invent a calculated zero in a truncated series', () => {
  show([{ cost: zero }], { truncated: true, coverage: { calculated_requests: 1 } });
  expect(screen.queryByRole('slider')).toBeNull();
});

it('does not create a chart from idle or unpriced rows alone', () => {
  show([idle, unpriced, undefined], { unpriced_models: [{ model: 'unknown' }] });
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.getByText(i18n.t('usage_stats.cost_need_price'))).toBeTruthy();
});

it('shows the hovered gap instead of the adjacent known price', () => {
  show([free, unpriced, free]);
  const { props } = chart();
  const setActiveElements = vi.fn();
  const mock = {
    data: props.data,
    scales: { x: { getValueForPixel: () => 1 } },
    tooltip: { setActiveElements },
  };
  const args = { event: { type: 'mousemove', x: 50, y: 20 }, inChartArea: true, changed: false };
  for (const plugin of props.plugins) plugin.afterEvent?.(mock, args);
  expect(setActiveElements).toHaveBeenCalledWith([{ datasetIndex: 0, index: 1 }], { x: 50, y: 20 });
  expect(args.changed).toBe(true);
});
