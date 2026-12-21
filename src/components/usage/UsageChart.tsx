import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Chart, ChartData, ChartOptions, Plugin, ScriptableContext } from 'chart.js';
import { Line } from 'react-chartjs-2';
import { useThemeStore } from '@/stores';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { bucketSize, formatCost, sameLocalDay, type TrendData } from '@/utils/usage/trend';
import { parseTimestampMs } from '@/utils/timestamp';
import type { UsageAggregateBucket, UsageRangeQuery } from '@/types';
import styles from '@/styles/views/UsagePage.module.scss';

export interface UsageChartProps {
  title: string;
  data: TrendData<number | null>;
  formatPoint?: (value: number | null, index: number) => string;
  period: UsageAggregateBucket;
  range?: UsageRangeQuery;
  currency?: boolean;
  compactLabels?: string[];
}

const palette = {
  light: [
    '#227b70',
    '#546daa',
    '#b37131',
    '#945687',
    '#547d3b',
    '#b95543',
    '#387d9d',
    '#7863ac',
    '#736951',
  ],
  dark: [
    '#63cbb5',
    '#91acf6',
    '#ecaf68',
    '#dc90cb',
    '#a5cb7e',
    '#ed9080',
    '#7dc9e9',
    '#b6a2f3',
    '#cdc09b',
  ],
};

const cursor: Plugin<'line'> = {
  id: 'usage-cursor',
  afterEvent(chart, args) {
    // The index interaction skips null points. Keep the tooltip on the gap
    // under the pointer instead of reporting a neighboring bucket's amount.
    const { x, y, type } = args.event;
    if (!args.inChartArea || type === 'mouseout' || x == null || y == null) return;
    if (chart.data.datasets.length !== 1 || !chart.tooltip) return;
    const index = chart.scales.x.getValueForPixel(x);
    if (index == null || chart.data.datasets[0].data[index] !== null) return;
    chart.tooltip.setActiveElements([{ datasetIndex: 0, index }], { x, y });
    args.changed = true;
  },
  beforeDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements()[0];
    if (!active) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = String(chart.options.color);
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(active.element.x, chartArea.top);
    ctx.lineTo(active.element.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

// A lone value between gaps has no line segment to make it visible.
function pointRadius(values: (number | null)[]) {
  if (values.length <= 2) return 3;
  if (!values.includes(null)) return 0;
  return values.map((value, i) =>
    value !== null && values[i - 1] == null && values[i + 1] == null ? 3 : 0
  );
}

function areaFill(color: string) {
  return ({ chart }: ScriptableContext<'line'>) => {
    const area = chart.chartArea;
    if (!area) return color + '20';
    const gradient = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    gradient.addColorStop(0, color + '38');
    gradient.addColorStop(1, color + '02');
    return gradient;
  };
}

function useChartFormatting(
  locale: string,
  { period, range, compactLabels, data: { timestamps }, formatPoint, currency }: UsageChartProps
) {
  const { from, to } = range ?? {};
  const longRange = timestamps.length > (period === 'day' ? 366 : 25);
  // Sliding windows can change every refresh. Reuse locale objects while the format stays the same.
  const dates = useMemo(() => {
    const short = new Intl.DateTimeFormat(
      locale,
      period === 'day'
        ? {
            month: '2-digit',
            day: '2-digit',
            timeZone: 'UTC',
            ...(longRange ? { year: '2-digit' } : {}),
          }
        : {
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
            ...(longRange ? { month: '2-digit', day: '2-digit' } : {}),
          }
    );
    const full = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
      ...(period === 'day' ? { timeZone: 'UTC' } : {}),
    });
    const end = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      ...(period === 'day' ? { timeZone: 'UTC' } : {}),
    });
    return {
      short,
      full,
      end,
      numbers: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
    };
  }, [locale, period, longRange]);
  return useMemo(() => {
    const { short, full, end, numbers } = dates;
    const startTime = parseTimestampMs(from);
    const endTime = parseTimestampMs(to);
    const interval = (i: number) => {
      if (compactLabels) return compactLabels[i] ?? '';
      const time = timestamps[i];
      if (!Number.isFinite(time)) return '';
      const a = Math.max(time, startTime || time);
      const b = Math.min(time + bucketSize(period), endTime || Infinity);
      if (period === 'day') {
        const date = new Date(time).toISOString().slice(0, 10);
        if (a === time && b === time + bucketSize(period)) return date + ' UTC';
        return (
          date +
          ' UTC ' +
          end.format(a) +
          ' – ' +
          (b === time + bucketSize(period) ? '24:00' : end.format(b))
        );
      }
      const startDate = new Date(a);
      const endDate = new Date(b);
      const sameDay =
        sameLocalDay(startDate, endDate) &&
        startDate.getTimezoneOffset() === endDate.getTimezoneOffset();
      return `${full.format(a)} – ${sameDay ? end.format(b) : full.format(b)}`;
    };
    const value = (v: number | null, i?: number) => {
      if (formatPoint && i !== undefined) return formatPoint(v, i);
      if (v === null) return '—';
      return currency ? formatCost(v, locale) : numbers.format(v);
    };
    return { short, interval, value };
  }, [compactLabels, currency, dates, formatPoint, from, locale, period, timestamps, to]);
}

export function UsageChart(props: UsageChartProps) {
  const { title, data, currency, compactLabels } = props;
  const { t, i18n } = useTranslation();
  const isDark = useThemeStore((state) => state.resolvedTheme === 'dark');
  const isMobile = useMediaQuery('(max-width: 768px)');
  const ref = useRef<Chart<'line'>>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const compact = Boolean(compactLabels);
  const locale = i18n.language;
  const colors = palette[isDark ? 'dark' : 'light'];
  const { timestamps, datasets } = data;
  const last = timestamps.length - 1;
  const index = Math.min(selected ?? last, last);
  const formatting = useChartFormatting(locale, props);

  const chartData = useMemo<ChartData<'line'>>(
    () => ({
      labels: timestamps.map((time) => formatting.short.format(time)),
      datasets: datasets.map(({ label, data: values }, i) => ({
        label,
        data: values,
        borderColor: colors[i],
        backgroundColor: datasets.length === 1 ? areaFill(colors[i]) : colors[i],
        fill: datasets.length === 1,
        cubicInterpolationMode: 'monotone',
        borderWidth: compact ? 1.7 : 2.2,
        pointRadius: pointRadius(values),
        pointBackgroundColor: colors[i],
        pointHoverBackgroundColor: colors[i],
        pointHoverRadius: compact ? 2 : 4,
        pointHitRadius: 8,
      })),
    }),
    [colors, compact, datasets, formatting, timestamps]
  );

  const options = useMemo<ChartOptions<'line'>>(() => {
    const theme = getComputedStyle(document.body);
    const ticks =
      theme.getPropertyValue('--text-secondary').trim() || (isDark ? '#c9c3bb' : '#6d6760');
    const surface =
      theme.getPropertyValue('--floating-surface').trim() || (isDark ? '#2a2723' : '#fffdf9');
    const text =
      theme.getPropertyValue('--text-primary').trim() || (isDark ? '#f6f4f1' : '#2d2a26');
    const grid =
      theme.getPropertyValue('--border-color').trim() || (isDark ? '#4a453f' : '#e3e1db');
    const font = { family: theme.fontFamily || 'system-ui', size: 11 };
    const compactNumber = new Intl.NumberFormat(locale, {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    return {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      color: ticks,
      interaction: { mode: 'index', axis: 'x', intersect: false },
      layout: { padding: { top: 6, right: 5, left: 3, bottom: compact ? 5 : 0 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: surface,
          borderColor: grid,
          borderWidth: 1,
          titleColor: ticks,
          bodyColor: text,
          usePointStyle: true,
          padding: compact ? 5 : 10,
          titleFont: { ...font, weight: 500 },
          bodyFont: { ...font, size: compact ? 11 : 12 },
          displayColors: datasets.length > 1,
          callbacks: {
            title: (items) => formatting.interval(items[0]?.dataIndex),
            label: (item) => {
              const name = item.dataset.label ?? '';
              const shortName = name.length > 32 ? name.slice(0, 30) + '…' : name;
              return shortName + '  ' + formatting.value(item.parsed.y ?? null, item.dataIndex);
            },
          },
        },
      },
      scales: {
        x: {
          display: !compact,
          border: { display: false },
          grid: { display: false },
          ticks: {
            color: ticks,
            font,
            maxRotation: 0,
            autoSkip: true,
            padding: 8,
            maxTicksLimit: isMobile ? 4 : 10,
          },
        },
        y: {
          display: !compact,
          beginAtZero: true,
          border: { display: false },
          grid: { color: grid, drawTicks: false },
          ticks: {
            color: ticks,
            font,
            padding: 8,
            maxTicksLimit: isMobile ? 4 : 6,
            precision: currency ? undefined : 0,
            callback: (v) =>
              currency ? formatting.value(Number(v)) : compactNumber.format(Number(v)),
          },
        },
      },
    };
  }, [compact, currency, datasets.length, formatting, isDark, isMobile, locale]);

  // The cost chart verifies coverage before rendering. A free rate is valid data.
  const hasValues = datasets.some(({ data }) =>
    data.some((value) => value !== null && (currency ? value >= 0 : value > 0))
  );
  if (last < 0 || !hasValues) {
    return compact ? null : (
      <div role="status" className={styles.hint}>
        {t('usage_stats.no_data')}
      </div>
    );
  }

  const inspect = (i: number | null) => {
    setSelected(i);
    const chart = ref.current;
    if (!chart) return;
    const points =
      i === null ? [] : datasets.map((_, datasetIndex) => ({ datasetIndex, index: i }));
    chart.setActiveElements(points);
    chart.tooltip?.setActiveElements(points, { x: 0, y: 0 });
    chart.draw();
  };

  return (
    <div className={compact ? styles.sparkline : styles.chartWrapper}>
      {!compact && (
        <div className={styles.chartLegend}>
          {datasets.map(({ label }, i) => (
            <span key={i} className={styles.legendItem} title={label}>
              <i style={{ background: colors[i] }} />
              <span>{label}</span>
            </span>
          ))}
        </div>
      )}
      <div
        className={styles.chartCanvas}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuemin={1}
        aria-valuemax={last + 1}
        aria-valuenow={index + 1}
        aria-valuetext={[
          formatting.interval(index),
          ...datasets.map(
            ({ label, data: values }) => label + ' ' + formatting.value(values[index], index)
          ),
        ].join(', ')}
        onFocus={() => inspect(index)}
        onBlur={() => inspect(null)}
        onKeyDown={(event) => {
          const next: Record<string, number> = {
            ArrowLeft: index - 1,
            ArrowDown: index - 1,
            ArrowRight: index + 1,
            ArrowUp: index + 1,
            PageDown: index - 10,
            PageUp: index + 10,
            Home: 0,
            End: last,
          };
          if (event.key === 'Escape') inspect(null);
          if (Object.prototype.hasOwnProperty.call(next, event.key)) {
            event.preventDefault();
            inspect(Math.max(0, Math.min(last, next[event.key])));
          }
        }}
      >
        <Line ref={ref} data={chartData} options={options} plugins={[cursor]} aria-hidden="true" />
      </div>
    </div>
  );
}
