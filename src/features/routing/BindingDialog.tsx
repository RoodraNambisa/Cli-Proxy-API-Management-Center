import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import type { BoardApi } from '@/services/api/routing';
import { BindingList } from './BindingList';
import type { Binding } from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';

export function BindingDialog({
  api,
  index,
  close,
  onChoose,
}: {
  api: BoardApi;
  index: string;
  close: () => void;
  onChoose: (binding: Binding, name: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal open onClose={close} title={t('route_board.pick_binding')} width={620}>
      <div className={styles.dialog}>
        <BindingList connection={api.connection} index={index} size={12}>
          {(item, name, content) => (
            <button
              className={styles.bindingChoice}
              type="button"
              disabled={item.kind !== 'session' || !item.session_id}
              onClick={() => onChoose(item, name)}
            >
              {content}
            </button>
          )}
        </BindingList>
      </div>
    </Modal>
  );
}
