import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/icons';
import type { BoardApi } from '@/services/api/routing';
import { routingError } from '@/services/api/routing';
import type { Comparison, Preview, Draft, Query, PendingEdit } from '@/domain/routing/types';
import {
  clientName,
  credentialName,
  credentialSuffix,
  credentialTitle,
  effectiveTiers,
  previewNotice,
  routeHold,
  strategyName,
} from './labels';
import styles from './RoutingPage.module.scss';

function Impact({
  view,
  when,
  notice,
}: {
  view: Preview;
  when: 'before' | 'after';
  notice?: string;
}) {
  const { t } = useTranslation();
  const hold = routeHold(view);
  const layer = hold ? undefined : view.priorities.find((l) => l.priority === view.first_priority);
  const tier = layer && effectiveTiers(t, layer, view.client_tier);
  return (
    <div>
      <small>{t('route_board.' + when)}</small>
      <strong>
        {hold
          ? t('route_board.' + hold)
          : layer
            ? t('route_board.layer', { priority: layer.priority })
            : t('route_board.none')}
      </strong>
      {layer && (
        <span>
          {[strategyName(t, layer.strategy), tier?.value === '—' ? '' : tier?.value]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      {notice && <small>{notice}</small>}
      {!hold && (
        <small>
          {layer
            ? t('route_board.candidate_count', { count: view.candidates })
            : t('route_board.summary', { count: view.available, total: view.total })}
        </small>
      )}
    </div>
  );
}
type Close = { close: () => void };
export function ReviewDialog({
  api,
  draft,
  view,
  query,
  bindingLabel,
  close,
  drop,
  save,
  saving,
  canCommit,
  waiting,
  failures,
  expandedIndexes,
  error,
}: Close & {
  api: BoardApi;
  draft: Draft;
  view: Preview;
  query: Query;
  bindingLabel: string;
  drop: (key: string) => void;
  save: (etag: string) => void;
  saving: boolean;
  canCommit: boolean;
  waiting: boolean;
  failures: ReadonlyMap<PendingEdit, string>;
  expandedIndexes?: ReadonlyMap<string, string>;
  error?: string;
}) {
  const { t, i18n } = useTranslation();
  const [retry, setRetry] = useState(0);
  const changes = useRef<HTMLDivElement>(null);
  const removed = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (removed.current === undefined) return;
    const buttons = changes.current?.querySelectorAll('button');
    if (buttons?.length) buttons[Math.min(removed.current, buttons.length - 1)].focus();
    removed.current = undefined;
  }, [draft]);
  // A fresh token also invalidates an earlier pair if an interrupted review
  // resumes with the exact same view, query and draft references.
  const request = useMemo(
    () => (waiting || error ? null : { draft, query, view, retry }),
    [draft, query, view, retry, waiting, error]
  );
  const [check, setCheck] = useState<{ request: object; pair?: Comparison; error?: string }>();
  useEffect(() => {
    if (!request) return;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    void api.compare(request.query, request.draft, signal).then(
      (pair) => {
        if (!signal.aborted) setCheck({ request, pair });
      },
      (cause) => {
        if (!signal.aborted) setCheck({ request, error: routingError(cause) });
      }
    );
    return () => ctrl.abort();
  }, [api, request]);
  const active = check?.request === request ? check : undefined;
  const before = active?.pair?.before,
    after = active?.pair?.after;
  const pending = !error && !active;
  const beforeNotice = before && previewNotice(t, before);
  const afterNotice = after && previewNotice(t, after);
  const sharedNotice = beforeNotice === afterNotice ? beforeNotice : undefined;
  const keyIndex = query.key_id && after ? after.keys.findIndex((k) => k.id === query.key_id) : -1;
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
            disabled={!canCommit || saving || !!error || !before || !after}
            onClick={() => {
              if (after && before && !saving && canCommit && !error) save(after.config_etag);
            }}
          >
            {t('route_board.commit', { count: draft.size })}
          </Button>
        </>
      }
    >
      <div className={styles.dialog}>
        {pending && (
          <p role="status" className={styles.muted}>
            {t('route_board.review_loading')}
          </p>
        )}
        <div className={styles.reviewSnapshot} aria-busy={pending}>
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
                <Impact
                  view={before}
                  when="before"
                  notice={sharedNotice ? undefined : beforeNotice}
                />
                <span aria-hidden>→</span>
                <Impact view={after} when="after" notice={sharedNotice ? undefined : afterNotice} />
              </div>
            )
          )}
          {sharedNotice && <p className={styles.muted}>{sharedNotice}</p>}
          {before && after && (
            <p className={styles.muted}>
              {[
                query.provider,
                query.model || after.model,
                query.websocket ? 'WebSocket' : 'HTTP',
                keyIndex >= 0
                  ? t('route_board.client') + ' · ' + clientName(after.keys[keyIndex], keyIndex)
                  : '',
                bindingLabel,
                t('route_board.as_of', {
                  time: new Date(after.as_of).toLocaleTimeString(i18n.language),
                }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>
        {outside > 0 && (
          <p className={styles.muted}>{t('route_board.outside', { count: outside })}</p>
        )}
        <div ref={changes} className={styles.changeList}>
          {Array.from(draft.values(), (entry, index) => {
            const { before: row, change } = entry;
            const failure = failures.get(entry);
            return (
              <div key={change.auth_index}>
                <span>
                  <strong>{credentialTitle(row)}</strong>
                  {failure && (
                    <small className={styles.stale}>{t('route_board.errors.' + failure)}</small>
                  )}
                  <small title={row.auth_index}>
                    {[row.provider, credentialSuffix(row, expandedIndexes)]
                      .filter(Boolean)
                      .join(' · ')}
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
                  aria-label={t('route_board.revert_one', {
                    name: credentialName(row, expandedIndexes),
                  })}
                  onClick={() => {
                    removed.current = index;
                    drop(change.auth_index);
                  }}
                  disabled={saving}
                >
                  <IconX size={15} />
                </button>
              </div>
            );
          })}
        </div>
        {error && (
          <div className={styles.alert} role="alert">
            {t(
              error === 'uncertain_save'
                ? 'route_board.uncertain_save'
                : 'route_board.errors.' + error
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
