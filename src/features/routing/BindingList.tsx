import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/icons';
import type { ApiClientConnectionSnapshot } from '@/services/api/client';
import { shortCredentialId } from '@/domain/credentials/labels';
import {
  bindingNames,
  bindingNumber,
  fetchBindings,
  type BindingPage,
  type BindingQuery,
} from './bindings';
import { Pager } from '@/components/ui/Pager';
import type { Binding } from '@/domain/routing/types';
import styles from './BindingList.module.scss';

type Props = {
  connection: ApiClientConnectionSnapshot;
  index?: string;
  size: number;
  revision?: number;
  locked?: boolean;
  onFilter?: () => void;
  children: (item: Binding, name: string, content: ReactNode) => ReactNode;
};

export function BindingList({
  connection,
  index = '',
  size,
  revision = 0,
  locked,
  onFilter,
  children,
}: Props) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState('');
  const [composing, setComposing] = useState(false);
  const [scopeName, setScopeName] = useState('');
  const [query, setQuery] = useState<BindingQuery>({
    scope: index,
    search: '',
    page: 1,
    legacy: false,
  });
  const { scope, search, page } = query;
  const [result, setResult] = useState<{
    query: BindingQuery;
    revision: number;
    data?: BindingPage;
  }>();
  useEffect(() => {
    const ctrl = new AbortController();
    void fetchBindings(connection, query, size, ctrl.signal).then(
      (data) => {
        if (ctrl.signal.aborted) return;
        // Old servers ignore search. Retry using the exact index before showing any rows.
        if (!query.legacy && query.search && !data.names) {
          setQuery({ ...query, legacy: true });
          return;
        }
        const last = Math.max(1, Math.ceil(data.total / size));
        if (query.page > last) {
          setQuery({ ...query, page: last });
          return;
        }
        if (query.scope && data.names?.[query.scope]) {
          setScopeName(bindingNames(data)(query.scope));
        }
        setResult({ query, revision, data });
      },
      () => {
        if (!ctrl.signal.aborted) setResult({ query, revision });
      }
    );
    return () => ctrl.abort();
  }, [connection, query, revision, size]);

  const term = draft.trim();
  const dirty = term !== search;
  const current =
    !dirty && result?.query === query && result.revision === revision ? result : undefined;
  const data = current?.data;
  const legacy = query.legacy || (!!result?.data && !result.data.names);
  const nameOf = data && bindingNames(data);
  const update = (next: Partial<BindingQuery>) => {
    onFilter?.();
    setQuery({ ...query, legacy, ...next });
  };
  // Never leave actions for a previous search enabled while the user types.
  useEffect(() => {
    if (!dirty || composing || locked) return;
    const timer = window.setTimeout(() => {
      onFilter?.();
      setQuery({ ...query, legacy, search: term, page: 1 });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [composing, dirty, legacy, locked, onFilter, query, term]);
  const placeholder = t(legacy ? 'route_policy.lookup' : 'route_policy.search_bindings');
  return (
    <div className={styles.list}>
      {scope && (
        <div className={styles.scope}>
          <span title={scope}>
            {t('route_policy.binding_scope', { name: scopeName || shortCredentialId(scope) })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={locked}
            onClick={() => update({ scope: '', search: term, page: 1 })}
          >
            {t('route_policy.clear_scope')}
          </Button>
        </div>
      )}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!locked && !composing) update({ search: term, page: dirty ? 1 : page });
        }}
      >
        <div className={styles.search}>
          <input
            className="input"
            aria-label={placeholder}
            placeholder={placeholder}
            autoComplete="off"
            value={draft}
            disabled={locked}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onChange={(event) => setDraft(event.target.value)}
          />
          {draft && (
            <button
              type="button"
              disabled={locked}
              aria-label={t('route_policy.clear_search')}
              onClick={() => {
                setDraft('');
                update({ search: '', page: 1 });
              }}
            >
              <IconX size={16} />
            </button>
          )}
        </div>
        <Button size="sm" variant="secondary" disabled={locked} type="submit">
          {t(dirty ? 'route_policy.search' : 'common.refresh')}
        </Button>
      </form>
      {legacy && <small className={styles.hint}>{t('route_policy.index_only')}</small>}
      {!current ? (
        <p role="status">{t('common.loading')}</p>
      ) : !data || !nameOf ? (
        <div role="alert" className="error-box">
          {t('route_board.errors.network')}
        </div>
      ) : !data.items.length ? (
        <p>{t(data.enabled === false ? 'common.disabled' : 'route_policy.empty')}</p>
      ) : (
        <>
          <div className={styles.rows}>
            {data.items.map((item) => {
              const name = nameOf(item.auth_index);
              const entry = data.names?.[item.auth_index];
              const channel = entry?.provider || item.provider;
              const expires = new Date(item.expires_at);
              return (
                <Fragment key={item.session_id}>
                  {children(
                    item,
                    name,
                    <span className={styles.info}>
                      <span className={styles.heading}>
                        <strong title={item.auth_index}>{name}</strong>
                        <span>{bindingNumber(t, item.session_id, item.kind)}</span>
                      </span>
                      <span className={styles.details}>
                        <span>
                          {[channel, item.model || t('route_board.any_model')]
                            .filter(Boolean)
                            .join(' / ')}
                        </span>
                        {Number.isFinite(expires.getTime()) && (
                          <time dateTime={item.expires_at}>
                            {t('route_policy.expires', {
                              time: expires.toLocaleString(i18n?.language),
                            })}
                          </time>
                        )}
                      </span>
                    </span>
                  )}
                </Fragment>
              );
            })}
          </div>
          {!locked && (
            <Pager page={page} size={size} total={data.total} onPage={(page) => update({ page })} />
          )}
        </>
      )}
    </div>
  );
}
