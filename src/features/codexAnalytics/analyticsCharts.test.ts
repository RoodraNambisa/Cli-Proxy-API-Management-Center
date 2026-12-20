import { describe, expect, it } from 'vitest';
import type { CodexAnalyticsSeriesDataset } from '@/types';
import {
  buildBarData,
  buildLineData,
  buildChartMinWidth,
  buildStackedBarOptions,
  buildStackedLineOptions,
} from './analyticsCharts';

const labels = ['2026-06-01', '2026-06-02'];
const series: CodexAnalyticsSeriesDataset = {
  key: 'editor',
  label: 'Editor',
  description: 'Desktop',
  total: 14,
  color: '#446688',
  values: [6, 8],
};

// These formatters only consume the supplied tick or tooltip item, so no canvas is needed.
function runFormatter(formatter: unknown, ...args: unknown[]): unknown {
  if (typeof formatter !== 'function') throw new Error('Missing chart formatter');
  return Reflect.apply(formatter, {}, args);
}

describe('Codex analytics chart presentation', () => {
  it('preserves the series data and distinguishes the two stacks and line fills', () => {
    const surface = buildBarData(labels, [series], 'surface');
    const tokens = buildBarData(labels, [series], 'tokens');
    const model = buildLineData(labels, [series], 'model', false);
    const invocations = buildLineData(labels, [series], 'invocations', true);
    for (const chart of [surface, tokens, model, invocations]) {
      expect(chart.labels).toBe(labels);
      expect(chart.datasets[0].data).toBe(series.values);
      expect(chart.datasets[0]).toMatchObject({
        label: 'Editor',
        description: 'Desktop',
        borderColor: series.color,
      });
    }
    expect(surface.datasets[0]).toMatchObject({
      stack: 'surface',
      backgroundColor: 'rgba(68, 102, 136, 0.82)',
      maxBarThickness: 32,
    });
    expect(tokens.datasets[0]).toMatchObject({
      stack: 'tokens',
      backgroundColor: 'rgba(68, 102, 136, 0.76)',
    });
    expect(model.datasets[0]).toMatchObject({
      fill: true,
      pointRadius: 2,
      backgroundColor: 'rgba(68, 102, 136, 0.18)',
    });
    expect(invocations.datasets[0]).toMatchObject({
      fill: true,
      pointRadius: 0,
      backgroundColor: 'rgba(68, 102, 136, 0.16)',
    });
  });

  it('limits horizontal scrolling to long series and caps its width', () => {
    expect(buildChartMinWidth(14, true)).toBeUndefined();
    expect(buildChartMinWidth(15, false)).toBe('480px');
    expect(buildChartMinWidth(15, true)).toBe('600px');
    expect(buildChartMinWidth(101, false)).toBe('3200px');
    expect(buildChartMinWidth(101, true)).toBe('3200px');
  });

  it('formats dates by viewport and appends the selected unit to ticks and tooltip labels', () => {
    const bar = buildStackedBarOptions({ labels, isMobile: true, isDark: true, valueSuffix: '%' });
    const line = buildStackedLineOptions({
      labels,
      isMobile: false,
      isDark: false,
      valueSuffix: ' credits',
    });
    expect(runFormatter(bar.scales?.x?.ticks?.callback, 0)).toBe('06-01');
    expect(runFormatter(line.scales?.x?.ticks?.callback, 1)).toBe('2026-06-02');
    expect(runFormatter(bar.scales?.x?.ticks?.callback, 'other')).toBe('other');
    expect(bar.scales?.x?.ticks?.maxTicksLimit).toBe(6);
    expect(line.scales?.x?.ticks?.maxTicksLimit).toBe(10);
    expect(runFormatter(bar.scales?.y?.ticks?.callback, 12.8)).toBe('13%');
    expect(runFormatter(line.scales?.y?.ticks?.callback, 7)).toBe('7 credits');
    const item = { dataset: series, parsed: { y: 8 } };
    expect(runFormatter(bar.plugins?.tooltip?.callbacks?.label, item)).toBe('Editor (Desktop): 8%');
    expect(runFormatter(line.plugins?.tooltip?.callbacks?.label, item)).toBe(
      'Editor (Desktop): 8 credits'
    );
    expect(bar.scales?.y).toMatchObject({ stacked: true, beginAtZero: true });
    expect(line.scales?.y).toMatchObject({ stacked: true, beginAtZero: true });
  });
});
