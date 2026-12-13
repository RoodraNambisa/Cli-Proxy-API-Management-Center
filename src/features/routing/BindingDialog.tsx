import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import type { BoardApi } from './api';
import { Pager } from './Pager';
import { type Binding } from './types';
import styles from './RoutingPage.module.scss';

type Close = { close: () => void };
export function BindingDialog({
  api,
  index,
  close,
  onChoose,
}: Close & { api: BoardApi; index: string; onChoose: (binding: Binding) => void }) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{
    page: number;
    total: number;
    items: Binding[];
    error?: boolean;
  }>();
  useEffect(() => {
    const ctrl = new AbortController();
    void api.bindings(index, page, ctrl.signal).then(
      (v) => {
        if (!ctrl.signal.aborted) setResult(v);
      },
      () => {
        if (!ctrl.signal.aborted) setResult({ page, total: 0, items: [], error: true });
      }
    );
    return () => ctrl.abort();
  }, [api, index, page]);
  const current = page === result?.page ? result : undefined;
  return (
    <Modal open onClose={close} title={t('route_board.pick_binding')} width={570}>
      <div className={styles.dialog} aria-busy={!current}>
        {current ? (
          <>
            <div className={styles.bindingList}>
              {current.total === 0 ? (
                <p>{t(current.error ? 'route_board.errors.network' : 'route_board.no_sessions')}</p>
              ) : (
                current.items.map((item) => (
                  <button
                    key={item.session_id}
                    type="button"
                    disabled={item.kind !== 'session'}
                    onClick={() => onChoose(item)}
                  >
                    <span>
                      {item.provider} {item.model || t('route_board.any_model')}
                      <small>
                        {item.auth_index} · {item.session_id.slice(-10)}
                      </small>
                    </span>
                    <span>
                      {item.kind === 'history'
                        ? t('route_board.history')
                        : t('route_board.expires', {
                            time: new Date(item.expires_at).toLocaleString(i18n.language),
                          })}
                    </span>
                  </button>
                ))
              )}
            </div>
            <Pager page={page} size={12} total={current.total} onPage={setPage} />
          </>
        ) : (
          <p role="status">{t('route_board.loading')}</p>
        )}
      </div>
    </Modal>
  );
}
