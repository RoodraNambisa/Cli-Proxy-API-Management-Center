import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { UsageChart } from '@/components/usage/UsageChart';
import { formatPerMinuteValue } from '@/utils/usage';
import { sameLocalDay } from '@/utils/usage/trend';
import { compactTrafficSeries } from './series';
import { useTraffic, useTrafficOverview } from './useTraffic';
import styles from '@/styles/views/UsagePage.module.scss';

const validMinutes = (value: string) => Math.max(1, Math.min(1440, Math.trunc(Number(value)) || 1));

export const TrafficCards = memo(function TrafficCards() {
  const { t, i18n } = useTranslation();
  const [retry, setRetry] = useState(0);
  const options = useTraffic<{ features?: { admission?: boolean } }>(
    '/admission/options',
    undefined,
    true,
    true,
    retry
  );
  const supported = options.data?.features?.admission === true;
  const [window, setWindow] = useState('30');
  const [basis, setBasis] = useState('admitted');
  const [custom, setCustom] = useState('30');
  const [applied, setApplied] = useState(30);

  useEffect(() => {
    if (window !== 'custom' || !custom || validMinutes(custom) === applied) return;
    const timer = setTimeout(() => setApplied(validMinutes(custom)), 300);
    return () => clearTimeout(timer);
  }, [applied, custom, window]);

  const current = window === 'minute';
  const minutes = window === 'custom' ? applied : current ? 1 : Number(window);
  const mode = current ? 'current_minute' : 'rolling';
  const result = useTrafficOverview(
    `mode=${mode}&basis=${basis}&window_minutes=${minutes}`,
    supported
  );
  const value = result.data;
  const stale = result.stale || options.stale;
  const unsupported = options.unsupported || result.unsupported || (options.data && !supported);
  const locale = i18n.language;
  const windowLabel = current
    ? t('traffic.current_minute')
    : minutes === 1
      ? t('traffic.rolling_60')
      : t('traffic.last_minutes', { count: minutes });
  const title = current ? t('usage_workspace.minute_count') : t('usage_workspace.mean_rpm');

  const trend = useMemo(() => {
    const points = compactTrafficSeries(value?.items ?? []);
    const time = new Intl.DateTimeFormat(locale, {
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const day = new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit' });
    const date = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const labels = points.map(({ from, to, requests }) => {
      const start = new Date(from);
      const end = new Date(to);
      const format = start.getFullYear() === end.getFullYear() ? day : date;
      const endDay = sameLocalDay(start, end) ? '' : format.format(end) + ' ';
      return `${format.format(start)} ${time.format(start)} – ${endDay}${time.format(end)}\n${t('traffic.requests')} ${requests}`;
    });
    const values: number[] = [];
    for (const point of points) {
      values.push(current ? (values[values.length - 1] ?? 0) + point.requests : point.rpm);
    }
    return {
      labels,
      series: {
        timestamps: points.map((point) => Date.parse(point.from)),
        datasets: [{ label: current ? t('usage_workspace.minute_count') : 'RPM', data: values }],
      },
    };
  }, [current, value, locale, t]);

  const applyCustom = () => {
    const next = validMinutes(custom);
    setCustom(String(next));
    setApplied(next);
  };

  if (!supported || unsupported) {
    return (
      <section className={styles.liveFallback} aria-label={t('traffic.live')}>
        <h2>{t('traffic.live')}</h2>
        <span role="status">
          {unsupported
            ? t('traffic.unsupported')
            : stale
              ? t('traffic.unavailable')
              : t('common.loading')}
        </span>
        {stale && !unsupported && (
          <Button variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>
            {t('usage_workspace.retry')}
          </Button>
        )}
      </section>
    );
  }

  return (
    <section className={styles.live} aria-label={t('traffic.live')}>
      <div className={styles.liveHeader}>
        <h2>
          {value && !stale && <span className={styles.liveDot} aria-hidden="true" />}
          {t('traffic.live')}
        </h2>
        <details className={styles.observation}>
          <summary>
            {stale ? (
              <span role="status" className={styles.statFailure}>
                {t(value ? 'traffic.stale' : 'traffic.unavailable')}
              </span>
            ) : (
              !value && t('common.loading')
            )}
            {value && (
              <time dateTime={value.as_of}>
                {t('traffic.updated')} {new Date(value.as_of).toLocaleTimeString(locale)}
              </time>
            )}
          </summary>
          <p>{t(current ? 'traffic.minute_hint' : 'traffic.average_hint')}</p>
          {value && (
            <p>
              {t('traffic.observed_since')} {new Date(value.started_at).toLocaleString(locale)}
            </p>
          )}
        </details>
        <div
          className={styles.liveControls}
          role="group"
          aria-label={t('usage_workspace.rpm_settings')}
        >
          <span>RPM</span>
          <Select
            className={styles.liveSelect}
            fullWidth={false}
            ariaLabel={t('traffic.basis')}
            value={basis}
            onChange={setBasis}
            options={[
              { value: 'admitted', label: t('traffic.admitted') },
              { value: 'completed', label: t('traffic.completed') },
            ]}
          />
          <Select
            className={styles.liveSelect}
            fullWidth={false}
            ariaLabel={t('traffic.range')}
            value={window}
            onChange={setWindow}
            options={[
              { value: 'minute', label: t('traffic.current_minute') },
              { value: '1', label: t('traffic.rolling_60') },
              ...[5, 15, 30, 60].map((count) => ({
                value: String(count),
                label: t('traffic.last_minutes', { count }),
              })),
              { value: 'custom', label: t('traffic.custom') },
            ]}
          />
          {window === 'custom' && (
            <label className={styles.customMinutes}>
              <input
                className="input"
                aria-label={t('traffic.minutes')}
                type="number"
                min={1}
                max={1440}
                step={1}
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                onBlur={applyCustom}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') applyCustom();
                  if (event.key === 'Escape') setCustom(String(applied));
                }}
              />
              {t('traffic.minutes')}
            </label>
          )}
        </div>
      </div>
      <div className={styles.liveValues}>
        <div>
          <span>{t('traffic.current_concurrency')}</span>
          <strong>{value?.active?.toLocaleString(locale) ?? '—'}</strong>
        </div>
        <div>
          <span>{t('traffic.waiting')}</span>
          <strong>{value?.queued?.toLocaleString(locale) ?? '—'}</strong>
        </div>
        <div>
          <span>{title}</span>
          <strong>
            {value
              ? current
                ? value.rpm.toLocaleString(locale)
                : formatPerMinuteValue(value.rpm)
              : '—'}
          </strong>
        </div>
        <div className={styles.liveRange}>
          <span>
            {t('traffic.' + basis)} · {windowLabel}
          </span>
          <span>
            {current
              ? t('traffic.minute_hint')
              : t('traffic.requests') + ' ' + (value?.requests?.toLocaleString(locale) ?? '—')}
          </span>
        </div>
        {value && value.requests > 0 && (
          <UsageChart
            title={title + ' · ' + windowLabel}
            period="hour"
            data={trend.series}
            compactLabels={trend.labels}
          />
        )}
      </div>
    </section>
  );
});
