import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconChevronRight, IconEdit } from '@/components/ui/icons';
import { previewNotice, routeHold, strategyName } from './labels';
import { type Preview } from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';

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
  const result = previewNotice(t, view);
  const hold = routeHold(view);
  if (stale) {
    return (
      <div className={styles.readout} role="status">
        <div className={styles.headline}>
          {!!edited && <span className={styles.draft}>{t('route_board.draft')}</span>}
          {waiting && <span>{t('route_board.loading')}</span>}
          <span className={styles.stale}>{t('route_board.stale')}</span>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className={styles.readout} aria-live="polite" aria-busy={waiting}>
        <div className={styles.headline}>
          <h2>
            {!!edited && <span className={styles.draft}>{t('route_board.draft')}</span>}
            {hold
              ? t('route_board.' + hold)
              : explain && view.first_priority !== null
                ? t('route_board.first_priority', { priority: view.first_priority })
                : explain
                  ? t('route_board.none')
                  : t('route_board.levels')}
          </h2>
          <span>{t('route_board.summary', { count: view.available, total: view.total })}</span>
          {!hold && explain && view.first_priority !== null && view.candidates > 0 && (
            <button
              className={styles.link}
              disabled={disabled}
              type="button"
              onClick={() => candidates(view.first_priority!)}
            >
              {t('route_board.candidates', { count: view.candidates })}
              <IconChevronRight size={13} />
            </button>
          )}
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
          {result}
        </div>
      )}
    </>
  );
}
