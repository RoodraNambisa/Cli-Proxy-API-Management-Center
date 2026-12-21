import { useTranslation } from 'react-i18next';
import { IconChevronDown, IconChevronRight } from '@/components/ui/icons';
import { layerState, strategyName, effectiveTiers } from './labels';
import { type Preview, type RoutingLayer } from '@/domain/routing/types';
import { focusLayer, summaryId } from './layerFocus';
import styles from './RoutingPage.module.scss';

export function LayersHead() {
  const { t } = useTranslation();
  return (
    <div className={styles.columnHead} aria-hidden>
      {['priority', 'policy', 'tier', 'capacity', 'active', 'rpm', 'status'].map((k) => (
        <span key={k}>{t('route_board.' + k)}</span>
      ))}
    </div>
  );
}
export function LayerSummary({
  view,
  layer,
  expanded,
  stale,
  onToggle,
}: {
  view: Preview;
  layer: RoutingLayer;
  expanded: boolean;
  stale: boolean;
  onToggle: () => void;
}) {
  const { t, i18n } = useTranslation();
  const fmt = (n: number) => n.toLocaleString(i18n.language);
  const mode = layerState(view, layer);
  const tier = effectiveTiers(t, layer, view.client_tier);
  const name = [
    t('route_board.layer', { priority: layer.priority }),
    strategyName(t, layer.strategy),
    tier.value,
    tier.source,
    t('route_board.summary', { count: layer.available, total: layer.total }),
    t('route_board.active') +
      ' ' +
      fmt(layer.active) +
      (layer.total
        ? ' / ' +
          (layer.unlimited_concurrency ? t('route_board.unlimited') : fmt(layer.concurrency_slots))
        : ''),
    t('route_board.rpm') + ' ' + fmt(layer.rpm_60s),
    !stale && t('route_board.' + mode),
  ]
    .filter(Boolean)
    .join(' · ');
  const ratio = layer.total ? layer.available / layer.total : 0;
  return (
    <button
      type="button"
      className={styles.summary}
      id={summaryId(layer.priority)}
      aria-label={name}
      onKeyDown={(event) => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
        const key = event.key;
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(key))
          return;
        event.preventDefault();
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
          if (expanded === (key === 'ArrowLeft')) onToggle();
          return;
        }
        const list = view.priorities;
        const index = list.indexOf(layer);
        const target =
          key === 'Home'
            ? 0
            : key === 'End'
              ? list.length - 1
              : index + (key === 'ArrowDown' ? 1 : -1);
        if (list[target]) focusLayer(list[target].priority);
      }}
      aria-expanded={expanded}
      aria-controls={expanded ? 'routing-layer-' + layer.priority : undefined}
      onClick={onToggle}
    >
      <span className={styles.priority}>
        {expanded ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
        <b>{layer.priority}</b>
      </span>
      <span className={styles.pair}>
        {strategyName(t, layer.strategy)}
        {layer.strategy_source === 'global' && <small>{t('route_board.from_global')}</small>}
      </span>
      <span className={styles.pair} title={tier.names.join(' · ')}>
        {tier.value}
        {tier.source !== t('route_board.level_policy') && <small>{tier.source}</small>}
      </span>
      <span className={styles.capacity} data-head={t('route_board.capacity')}>
        <span className={styles.limit}>
          {fmt(layer.available)}
          <span> / {fmt(layer.total)}</span>
        </span>
        <span aria-hidden className={styles.track}>
          <span style={{ width: ratio * 100 + '%' }} />
        </span>
      </span>
      <span className={styles.metric} data-head={t('route_board.active')}>
        <span className={styles.limit}>
          {fmt(layer.active)}
          <span>
            {!layer.total
              ? ''
              : layer.unlimited_concurrency
                ? ' / ∞'
                : ' / ' + fmt(layer.concurrency_slots)}
          </span>
        </span>
        {layer.queued > 0 && <small>{t('route_board.waiting', { count: layer.queued })}</small>}
      </span>
      <span className={styles.metric} data-head="RPM">
        {fmt(layer.rpm_60s)}
      </span>
      <span
        className={styles.outcome}
        data-state={
          stale
            ? 'idle'
            : layer.candidates
              ? 'first'
              : layer.total && !layer.available
                ? 'blocked'
                : 'idle'
        }
      >
        {stale ? '—' : t('route_board.' + mode)}
      </span>
    </button>
  );
}
