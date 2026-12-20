import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { BindingList } from '@/features/routing/BindingList';
import { bindingNumber, bindingsEndpoint } from '@/features/routing/bindings';
import type { Binding } from '@/features/routing/types';
import { apiClient } from '@/services/api/client';
import styles from './SessionBindings.module.scss';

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
      {open && <BindingManager index={index} close={() => setOpen(false)} />}
    </>
  );
}

function BindingManager({ index, close }: { index?: string; close: () => void }) {
  const { t } = useTranslation();
  const [connection] = useState(() => apiClient.captureConnection());
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<{ item: Binding; all: boolean }>();
  const [error, setError] = useState(false);
  const [removed, setRemoved] = useState<number>();
  const [saving, setSaving] = useState(false);
  const clearStatus = () => {
    setError(false);
    setRemoved(undefined);
  };
  const unbind = async () => {
    if (!target || saving) return;
    setSaving(true);
    clearStatus();
    try {
      const { item, all } = target;
      const result = await apiClient.postAtConnection<{ removed: number }>(
        connection,
        bindingsEndpoint + '/unbind',
        all ? { auth_index: item.auth_index } : { session_id: item.session_id }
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
      width={800}
      closeDisabled={saving}
      onClose={close}
    >
      {error && (
        <div role="alert" className="error-box">
          {t('common.error')}
        </div>
      )}
      {removed !== undefined && (
        <p role="status">
          {removed === 0
            ? t('route_policy.none_removed')
            : t('route_policy.removed', { n: removed })}
        </p>
      )}
      <BindingList
        connection={connection}
        index={index}
        size={10}
        revision={revision}
        locked={!!target}
        onFilter={clearStatus}
      >
        {(item, name, content) => (
          <div className={styles.line}>
            {content}
            {target?.item === item ? (
              <div className={styles.confirm} role="alert">
                <div className={styles.confirmText}>
                  <strong title={item.auth_index}>
                    {target.all
                      ? t('route_policy.confirm_all', { target: name })
                      : t('route_policy.confirm', {
                          target: [name, bindingNumber(t, item.session_id, item.kind), item.model]
                            .filter(Boolean)
                            .join(' · '),
                        })}
                  </strong>
                  <div className="hint">{t('route_policy.unbind_hint')}</div>
                </div>
                <div className={styles.actions}>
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
              </div>
            ) : (
              <div className={styles.actions}>
                <Button
                  size="sm"
                  disabled={!!target || !item.session_id}
                  variant="secondary"
                  onClick={() => setTarget({ item, all: false })}
                >
                  {t('route_policy.unbind')}
                </Button>
                <Button
                  size="sm"
                  disabled={!!target || !item.auth_index}
                  variant="ghost"
                  onClick={() => setTarget({ item, all: true })}
                >
                  {t('route_policy.all')}
                </Button>
              </div>
            )}
          </div>
        )}
      </BindingList>
    </Modal>
  );
}
