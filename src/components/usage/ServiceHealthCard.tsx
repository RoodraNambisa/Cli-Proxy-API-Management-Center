import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronDown } from '@/components/ui/icons';
import { parseTimestampMs } from '@/utils/timestamp';
import type { UsageHealthResponse } from '@/types';
import type { UsageResource } from './hooks/useUsageData';
import styles from '@/styles/views/UsagePage.module.scss';

export interface ServiceHealthCardProps {
  resource: UsageResource<UsageHealthResponse>;
}

const rows = 7;
const quarterHour = 15 * 60 * 1000;

function healthColor(rate: number) {
  if (rate < 0) return 'var(--border-color)';
  const edge = rate < 0.5 ? 'var(--error-color)' : 'var(--success-color)';
  return `color-mix(in srgb, ${edge} ${Math.abs(rate - 0.5) * 200}%, var(--quota-medium-color))`;
}

export function ServiceHealthCard({ resource }: ServiceHealthCardProps) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { blocks, success, failure } = useMemo(() => {
    const from = parseTimestampMs(resource.data?.from);
    const to = parseTimestampMs(resource.data?.to);
    const blocks = (resource.data?.items ?? []).map((item) => {
      const ok = Math.max(0, Number(item.success_count) || 0);
      const failed = Math.max(0, Number(item.failure_count) || 0);
      const start = parseTimestampMs(item.bucket);
      const rate =
        ok + failed ? Math.min(1, Math.max(0, item.success_rate ?? ok / (ok + failed))) : -1;
      return {
        ok,
        failed,
        rate,
        from: Math.max(start, from || start),
        to: Math.min(start + quarterHour, to || Infinity),
      };
    });
    return {
      blocks,
      success: blocks.reduce((sum, point) => sum + point.ok, 0),
      failure: blocks.reduce((sum, point) => sum + point.failed, 0),
    };
  }, [resource.data]);

  const total = success + failure;
  if (['idle', 'empty', 'disabled', 'loading'].includes(resource.status)) return null;
  const last = blocks.length - 1;
  const index = Math.min(selected ?? last, last);
  const current = blocks[index];
  const date = (value: number) =>
    new Date(value).toLocaleString(i18n.language, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  const interval = current ? date(current.from) + ' – ' + date(current.to) : '';
  const details =
    current && current.rate >= 0
      ? `${t('stats.success')} ${current.ok} ${t('stats.failure')} ${current.failed} ${(current.rate * 100).toFixed(1)}%`
      : t('status_bar.no_requests');
  const move = (i: number) => {
    const next = Math.max(0, Math.min(last, i));
    setSelected(next);
    grid.current?.children[next]?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  };

  return (
    <details
      className={styles.healthCard}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <h2>{t('service_health.title')}</h2>
        <span>{t('usage_workspace.health_window')}</span>
        {total > 0 && (
          <b>
            {t('usage_stats.success_rate')} {((success / total) * 100).toFixed(1)}%
          </b>
        )}
        <IconChevronDown size={15} />
      </summary>
      {expanded && (
        <div className={styles.healthBody}>
          {current && total > 0 ? (
            <>
              <div className={styles.healthLegend}>
                <span>{t('service_health.oldest')}</span>
                <span>{t('service_health.newest')}</span>
              </div>
              <div className={styles.healthGridScroller}>
                <div
                  className={styles.healthGrid}
                  ref={grid}
                  tabIndex={0}
                  role="slider"
                  aria-label={t('service_health.title')}
                  aria-valuemin={1}
                  aria-valuemax={blocks.length}
                  aria-valuenow={index + 1}
                  aria-valuetext={interval + ' ' + details}
                  onFocus={() => move(index)}
                  onKeyDown={(event) => {
                    const positions: Record<string, number> = {
                      Home: 0,
                      End: last,
                      ArrowLeft: index - rows,
                      ArrowRight: index + rows,
                      ArrowUp: index - 1,
                      ArrowDown: index + 1,
                    };
                    if (!Object.prototype.hasOwnProperty.call(positions, event.key)) return;
                    event.preventDefault();
                    move(positions[event.key]);
                  }}
                >
                  {blocks.map((block, i) => (
                    <span
                      key={i}
                      aria-hidden="true"
                      style={{ background: healthColor(block.rate) }}
                      className={i === index ? styles.healthActive : undefined}
                      onPointerEnter={() => setSelected(i)}
                      onPointerDown={() => setSelected(i)}
                    />
                  ))}
                </div>
              </div>
              <div className={styles.healthReadout}>
                <span>{interval}</span>
                <b>{details}</b>
              </div>
              <p>{t('usage_stats.image_aggregation.health')}</p>
            </>
          ) : (
            <div role="status">
              {resource.error ||
                t(
                  resource.status === 'unsupported'
                    ? 'usage_stats.state_unsupported'
                    : 'usage_stats.state_error'
                )}
            </div>
          )}
        </div>
      )}
    </details>
  );
}
