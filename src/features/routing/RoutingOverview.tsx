import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconChevronRight, IconEdit } from '@/components/ui/icons';
import { strategyName } from './labels';
import { type Preview } from './types';
import styles from './RoutingPage.module.scss';

const previewNotice = (view: Preview) =>
  view.key_block || view.binding_state || (view.websocket_preferred ? 'prefer_ws' : undefined);

export function RoutingOverview({
  view,
  explain,
  edited,
  waiting,
  stale,
  fields,
  disabled,
  strategy,
  candidates,
}: {
  view: Preview;
  explain: boolean;
  edited: number;
  waiting: boolean;
  stale: boolean;
  fields: boolean;
  disabled: boolean;
  strategy: () => void;
  candidates: (priority: number) => void;
}) {
  const { t } = useTranslation();
  const result = previewNotice(view);
  return (
    <>
      {' '}
      <div className={styles.readout} aria-live="polite" aria-busy={waiting}>
        <div className={styles.headline}>
          <h2>
            {!!edited && <span className={styles.draft}>{t('route_board.draft')}</span>}
            {explain && view.first_priority !== null
              ? t('route_board.first_priority', { priority: view.first_priority })
              : explain
                ? t(
                    view.key_block
                      ? 'route_board.key_hold'
                      : view.binding_state === 'strict_blocked'
                        ? 'route_board.strict_hold'
                        : 'route_board.none'
                  )
                : t('route_board.levels')}
          </h2>
          <span>{t('route_board.summary', { count: view.available, total: view.total })}</span>
          {explain && view.first_priority !== null && view.candidates > 0 && (
            <button
              className={styles.link}
              disabled={waiting || stale}
              type="button"
              onClick={() => candidates(view.first_priority!)}
            >
              {t('route_board.candidates', { count: view.candidates })}
              <IconChevronRight size={13} />
            </button>
          )}
          {stale && !waiting && <span className={styles.stale}>{t('route_board.stale')}</span>}
        </div>
        <div className={styles.globals}>
          {fields ? (
            <button
              type="button"
              className={styles.plain}
              disabled={disabled || !!edited}
              onClick={() => strategy()}
            >
              {t('route_board.global')} <b>{strategyName(t, view.strategy)}</b>
              <IconEdit size={13} />
            </button>
          ) : (
            <Link to="/config?section=config-routing">{strategyName(t, view.strategy)}</Link>
          )}
          <Link to="/config?section=config-session-affinity">
            {t(
              view.affinity
                ? view.strict
                  ? 'route_board.affinity_strict'
                  : view.across_priorities
                    ? 'route_board.affinity_across'
                    : 'route_board.affinity_on'
                : 'route_board.affinity_off'
            )}
          </Link>
        </div>
      </div>
      {result && (
        <div className={styles.notice} role="status">
          {t('route_board.notice.' + result)}
          {view.key_block && view.key_queue ? ' ' + t('route_board.key_wait') : ''}
        </div>
      )}
    </>
  );
}
