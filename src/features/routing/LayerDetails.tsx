import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { effectiveTiers, policyPath, tierText } from './labels';
import type { Credential, Preview, RoutingLayer } from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';

export function CredentialDetails({
  row,
  view,
  onBind,
}: {
  row: Credential;
  view: Preview;
  onBind?: (row: Credential) => void;
}) {
  const { t, i18n } = useTranslation();
  const details: [string, string][] = [
    ['id', row.auth_index],
    ['priority', String(row.priority)],
    ['weight', String(row.weight)],
    [
      'active',
      row.active +
        ' / ' +
        (row.concurrency_limit || '∞') +
        ' · ' +
        t('route_board.source.' + row.concurrency_source),
    ],
    [
      'window',
      row.request_limit
        ? t('route_board.request_use', {
            used: row.window_used,
            limit: row.request_limit,
            remaining: Math.max(0, row.request_limit - row.window_used),
            minutes: row.window_minutes,
          }) +
          ' · ' +
          t('route_board.source.' + row.request_source)
        : t('route_board.unlimited'),
    ],
  ];
  if (row.pool_size && row.pool_size > 1)
    details.push(['upstream', (row.pool_ready ?? 0) + ' / ' + row.pool_size]);
  if (row.fill_position) details.push(['position', String(row.fill_position)]);
  if (row.tier_source === 'pool') details.push(['tier', t('route_board.by_pool')]);
  if (row.tier_source === 'payload')
    details.push([
      'tier',
      row.provider === 'codex'
        ? t(view.client_tier ? 'route_board.client_payload' : 'route_board.payload')
        : t('route_board.request_rules'),
    ]);
  if (row.retry_at_ms)
    details.push(['recovery', new Date(row.retry_at_ms).toLocaleString(i18n.language)]);
  if (row.service_tier && row.tier_source) {
    const tier = tierText(t, row.service_tier, row.tier_source);
    details.push([
      'tier',
      tier.value + ' · ' + tier.source + (row.tier_source === 'priority' ? ' ' + row.priority : ''),
    ]);
  }
  if (view.affinity) details.push(['sessions', String(row.sessions)]);
  return (
    <div className={styles.detail}>
      <dl>
        {details.map(([name, value]) => (
          <div key={name}>
            <dt>{t('route_board.' + name)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.detailLinks}>
        <Link
          to={
            '/auth-files?' +
            new URLSearchParams({
              source: row.kind,
              provider: row.provider,
              auth_index: row.auth_index,
            })
          }
        >
          {t('route_board.open_credential')}
        </Link>
        {row.sessions > 0 && onBind && (
          <button type="button" className={styles.link} onClick={() => onBind(row)}>
            {t('route_board.pick_binding')}
          </button>
        )}
        {row.exclusion_rule !== undefined && (
          <Link to="/config?section=config-auth-model-exclusions">
            {t('route_board.exclusion')}
          </Link>
        )}
      </div>
    </div>
  );
}

export function CapacityNote({ view, layer }: { view: Preview; layer: RoutingLayer }) {
  const { t } = useTranslation();
  const detail: string[] = [];
  const tiers = effectiveTiers(t, layer, view.client_tier);
  if (layer.tier_applicable && layer.tier_applicable < layer.total)
    detail.push(t('route_board.tier_scope', { count: layer.tier_applicable }));
  if (tiers.names.length > 1)
    detail.push(t('route_board.mixed_title') + ' · ' + tiers.names.join(' · '));
  if (layer.strategy === 'fill-first' && (layer.fill_range ?? 0) > 1)
    detail.push(t('route_board.fill_width', { count: layer.fill_range }));
  if (layer.max_retry_credentials > 0)
    detail.push(t('route_board.retry_limit', { count: layer.max_retry_credentials }));
  if (layer.request_limit > 0)
    detail.push(
      t('route_board.request_limit', { limit: layer.request_limit, minutes: layer.window_minutes })
    );
  else if (layer.fill_rpm) detail.push(t('route_board.fill_rpm', { count: layer.fill_rpm }));
  else if (layer.limit_overrides) detail.push(t('route_board.default_requests_unlimited'));
  if (layer.concurrency_limit > 0)
    detail.push(t('route_board.slot_limit', { count: layer.concurrency_limit }));
  else if (layer.limit_overrides) detail.push(t('route_board.default_slots_unlimited'));
  if (layer.limit_overrides)
    detail.push(t('route_board.limit_overrides', { count: layer.limit_overrides }));
  if (!layer.unlimited_requests && layer.total)
    detail.push(t('route_board.left', { count: layer.requests_remaining }));
  if (layer.queue.enabled) {
    detail.push(
      t('route_board.queue', {
        used: layer.queued,
        limit: layer.queue['max-waiting'] || t('tier_policy.source_global'),
      })
    );
    const seconds = layer.queue['wait-timeout-seconds'];
    if (seconds > 0) detail.push(t('route_board.timeout', { seconds }));
  }
  if (view.affinity) {
    if (layer.sessions) detail.push(t('route_board.bindings', { count: layer.sessions }));
    if (layer.spillover && !view.strict) detail.push(t('route_board.can_borrow'));
  }
  return (
    <div className={styles.policyLine}>
      {detail.map((s) => (
        <span key={s}>{s}</span>
      ))}
      <div className={styles.detailLinks}>
        <Link to={policyPath(layer.priority)}>
          {t(layer.override ? 'route_board.edit_rule' : 'route_board.set_rule')}
        </Link>
        <Link to={policyPath(layer.priority, 'tier')}>{t('route_board.tier_settings')}</Link>
      </div>
    </div>
  );
}
