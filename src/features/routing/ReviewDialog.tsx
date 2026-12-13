import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/icons';
import type { BoardApi } from './api';
import { routingError } from './api';
import { type Preview, type Draft, type Query } from './types';
import { effectiveTiers, strategyName } from './labels';
import styles from './RoutingPage.module.scss';

function Impact({ view, when }: { view: Preview; when: 'before' | 'after' }) {
  const { t } = useTranslation();
  const layer = view.priorities.find((l) => l.priority === view.first_priority);
  const tier = layer && effectiveTiers(t, layer, view.client_tier);
  return (
    <div>
      <small>{t('route_board.' + when)}</small>
      <strong>
        {layer ? t('route_board.layer', { priority: layer.priority }) : t('route_board.none')}
      </strong>
      {layer && (
        <span>
          {[strategyName(t, layer.strategy), tier?.value === '—' ? '' : tier?.value]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      <small>
        {layer
          ? t('route_board.candidate_count', { count: view.candidates })
          : t('route_board.summary', { count: view.available, total: view.total })}
      </small>
    </div>
  );
}
type Close = { close: () => void };
export function ReviewDialog({
  api,
  draft,
  view,
  query,
  close,
  drop,
  save,
  saving,
  canCommit,
  waiting,
  failures,
  error,
}: Close & {
  api: BoardApi;
  draft: Draft;
  view: Preview;
  query: Query;
  drop: (key: string) => void;
  save: (etag?: string) => void;
  saving: boolean;
  canCommit: boolean;
  waiting: boolean;
  failures: Record<string, string>;
  error?: string;
}) {
  const { t } = useTranslation();
  const [retry, setRetry] = useState(0);
  const [check, setCheck] = useState<{
    draft: Draft;
    query: Query;
    view: Preview;
    retry: number;
    before?: Preview;
    after?: Preview;
    error?: string;
  }>();
  useEffect(() => {
    if (waiting || error) return;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    const read = async () => {
      const before = await api.overview(query, new Map(), null, signal);
      if (signal.aborted) return;
      // Rebuild proposals from an earlier snapshot before comparing live load.
      const outdated =
        Math.abs(Date.parse(before.as_of) - Date.parse(view.as_of)) > 1500 ||
        before.config_etag !== view.config_etag;
      const after = outdated ? await api.overview(query, draft, null, signal) : view;
      if (signal.aborted) return;
      if (before.config_etag !== after.config_etag) throw { status: 409 };
      setCheck({ draft, view, query, retry, before, after });
    };
    void read().catch((cause) => {
      if (!signal.aborted) setCheck({ draft, view, query, retry, error: routingError(cause) });
    });
    return () => ctrl.abort();
  }, [api, draft, error, query, retry, view, waiting]);
  const active =
    !waiting &&
    !error &&
    check?.view === view &&
    check.draft === draft &&
    check.query === query &&
    check.retry === retry
      ? check
      : undefined;
  const before = active?.before,
    after = active?.after;
  const readError = active?.error;
  const outside = query.provider
    ? Array.from(draft.values()).filter((entry) => entry.before.provider !== query.provider).length
    : 0;
  return (
    <Modal
      open
      width={640}
      title={t('route_board.review', { count: draft.size })}
      closeDisabled={saving}
      onClose={close}
      footer={
        <>
          <Button variant="ghost" disabled={saving} onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={saving}
            disabled={!canCommit || !!error || !before || !after}
            onClick={() => save(after?.config_etag)}
          >
            {t('route_board.commit', { count: draft.size })}
          </Button>
        </>
      }
    >
      <div className={styles.dialog}>
        {readError ? (
          <div role="alert" className={styles.alert}>
            {t('route_board.errors.' + readError)}{' '}
            <button type="button" className={styles.link} onClick={() => setRetry((n) => n + 1)}>
              {t('route_board.retry')}
            </button>
          </div>
        ) : (
          before &&
          after && (
            <div className={styles.comparison}>
              <Impact view={before} when="before" />
              <span aria-hidden>→</span>
              <Impact view={after} when="after" />
            </div>
          )
        )}
        {before && after && (
          <p className={styles.muted}>
            {[
              query.provider,
              query.model,
              query.websocket ? 'WS' : 'HTTP',
              t('route_board.as_of', { time: new Date(after.as_of).toLocaleTimeString() }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {outside > 0 && (
          <p className={styles.muted}>{t('route_board.outside', { count: outside })}</p>
        )}
        <div className={styles.changeList}>
          {Array.from(draft.values(), ({ before: row, change }) => (
            <div key={change.auth_index}>
              <span>
                <strong>{row.name}</strong>
                {failures[change.auth_index] && (
                  <small className={styles.stale}>
                    {t('route_board.errors.' + failures[change.auth_index])}
                  </small>
                )}
                <small>
                  {row.provider} · {row.auth_index}
                </small>
              </span>
              <span>
                {change.priority !== undefined && (
                  <span>
                    {t('route_board.priority')} {row.priority} → <b>{change.priority}</b>
                  </span>
                )}
                {change.weight !== undefined && (
                  <span>
                    {t('route_board.weight')} {row.weight} → <b>{change.weight}</b>
                  </span>
                )}
              </span>
              <button
                type="button"
                className={styles.iconButton}
                aria-label={t('route_board.revert_one', { name: row.name })}
                onClick={() => drop(change.auth_index)}
                disabled={saving}
              >
                <IconX size={15} />
              </button>
            </div>
          ))}
        </div>
        {error && (
          <div className={styles.alert} role="alert">
            {t('route_board.errors.' + error)}
          </div>
        )}
      </div>
    </Modal>
  );
}
