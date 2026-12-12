import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { apiClient } from '@/services/api/client';
import styles from './SessionBindings.module.scss';

type Binding = {
  session_id: string;
  auth_index: string;
  provider: string;
  model: string;
  kind: 'history' | 'session';
  expires_at: string;
};
type Page = { enabled: boolean; items: Binding[]; total: number };
const endpoint = '/routing/session-bindings';
const size = 10;

export function SessionBindings({
  disabled,
  index,
  menuItem,
}: {
  disabled: boolean;
  index?: string;
  menuItem?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        role={menuItem ? 'menuitem' : undefined}
        tabIndex={menuItem ? -1 : undefined}
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {t('route_policy.bindings')}
      </Button>
      {open && <BindingList index={index} close={() => setOpen(false)} />}
    </>
  );
}

function BindingList({ index, close }: { index?: string; close: () => void }) {
  const { t } = useTranslation();
  const [connection] = useState(() => apiClient.captureConnection());
  const [draft, setDraft] = useState(index ?? '');
  const [filter, setFilter] = useState(draft);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page>();
  const [target, setTarget] = useState<{ auth_index: string } | { session_id: string }>();
  const [error, setError] = useState(false);
  const [removed, setRemoved] = useState<number>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    setError(false);
    setData(undefined);
    setTarget(undefined);
    apiClient
      .getAtConnection<Page>(connection, endpoint, {
        signal: request.signal,
        params: { page, page_size: size, auth_index: filter || undefined },
      })
      .then((result) => {
        if (request.signal.aborted) return;
        if (page > 1 && !result.items.length) setPage(Math.max(1, Math.ceil(result.total / size)));
        else setData(result);
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true);
      });
    return () => request.abort();
  }, [connection, page, filter, revision]);
  const unbind = async () => {
    if (!target || saving) return;
    setSaving(true);
    setError(false);
    setRemoved(undefined);
    try {
      const result = await apiClient.postAtConnection<{ removed: number }>(
        connection,
        endpoint + '/unbind',
        target
      );
      setRemoved(result.removed);
      setRevision((r) => r + 1);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
      setTarget(undefined);
    }
  };
  return (
    <Modal
      open
      title={t('route_policy.bindings')}
      width={760}
      closeDisabled={saving}
      onClose={close}
    >
      <form
        className={styles.line}
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setFilter(draft.trim());
          setRevision((r) => r + 1);
          setRemoved(undefined);
        }}
      >
        <input
          className="input"
          aria-label={t('route_policy.lookup')}
          placeholder={t('route_policy.lookup')}
          value={draft}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button size="sm" variant="secondary" disabled={saving} type="submit">
          {t('common.refresh')}
        </Button>
      </form>
      {error && (
        <div role="alert" className="error-box">
          {t('common.error')}
        </div>
      )}
      {removed !== undefined && <p role="status">{t('route_policy.removed', { n: removed })}</p>}
      {target && (
        <div className={styles.line}>
          <strong>
            {t('session_id' in target ? 'route_policy.confirm' : 'route_policy.confirm_all', {
              target: 'session_id' in target ? target.session_id : target.auth_index,
            })}
          </strong>
          <Button
            size="sm"
            disabled={saving}
            variant="secondary"
            onClick={() => setTarget(undefined)}
          >
            {t('common.cancel')}
          </Button>
          <Button size="sm" loading={saving} variant="danger" onClick={() => void unbind()}>
            {t('common.confirm')}
          </Button>
        </div>
      )}
      {!data && !error && <p role="status">{t('common.loading')}</p>}
      {data && !data.items.length && (
        <p>{t(data.enabled ? 'route_policy.empty' : 'common.disabled')}</p>
      )}
      {data?.items.map((item) => (
        <div className={styles.line} key={item.session_id}>
          <div>
            <strong>
              {item.auth_index} ·{' '}
              {item.kind === 'history'
                ? t('route_policy.history')
                : [item.provider, item.model].filter(Boolean).join(' / ')}
            </strong>
            <div className="hint">
              {item.session_id} ·{' '}
              {t('route_policy.expires', { time: new Date(item.expires_at).toLocaleString() })}
            </div>
          </div>
          <Button
            size="sm"
            disabled={!!target}
            variant="secondary"
            onClick={() => setTarget({ session_id: item.session_id })}
          >
            {t('route_policy.unbind')}
          </Button>
          <Button
            size="sm"
            disabled={!!target || !item.auth_index}
            variant="ghost"
            onClick={() => setTarget({ auth_index: item.auth_index })}
          >
            {t('route_policy.all')}
          </Button>
        </div>
      ))}
      {data && data.total > size && (
        <div className={styles.line}>
          <Button
            variant="secondary"
            size="sm"
            disabled={saving || page === 1}
            onClick={() => setPage(page - 1)}
          >
            {t('route_policy.prev')}
          </Button>
          <span>
            {page} / {Math.ceil(data.total / size)}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={saving || page * size >= data.total}
            onClick={() => setPage(page + 1)}
          >
            {t('route_policy.next')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
