import { type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/icons';
import { type RoutingLayer } from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';

type Props = {
  selected: number;
  edited: number;
  undoAvailable: boolean;
  redoAvailable: boolean;
  dragging: boolean;
  priorities: RoutingLayer[];
  over?: number;
  allowDrop: (event: DragEvent, target: number) => void;
  drop: (event: DragEvent, target: number) => void;
  clearSelection: () => void;
  adjust: () => void;
  review: () => void;
  disabled: boolean;
  saving: boolean;
  waiting: boolean;
  undo: (type: 'undo' | 'redo') => void;
  discard: () => void;
};
export function RoutingActions({
  selected,
  edited,
  undoAvailable,
  redoAvailable,
  dragging,
  priorities,
  over,
  allowDrop,
  drop,
  clearSelection,
  adjust,
  review,
  disabled,
  saving,
  waiting,
  undo,
  discard,
}: Props) {
  const { t } = useTranslation();
  const confirm = useNotificationStore((s) => s.showConfirmation);
  return (
    <div className={styles.dock} aria-live="polite">
      {dragging ? (
        <>
          <b>{t('route_board.drop_here')}</b>
          {priorities.map((l) => (
            <div
              key={l.priority}
              className={styles.dropTarget}
              data-target={over === l.priority}
              onDragOver={(event) => allowDrop(event, l.priority)}
              onDrop={(event) => drop(event, l.priority)}
            >
              {l.priority}
            </div>
          ))}
        </>
      ) : (
        <>
          {selected > 0 && (
            <div className={styles.dockGroup}>
              <button type="button" className={styles.plain} onClick={clearSelection}>
                {t('route_board.selected', { count: selected })}
                <IconX size={14} />
              </button>
              <Button size="sm" disabled={disabled} onClick={() => adjust()}>
                {t('route_board.adjust')}
              </Button>
            </div>
          )}
          {(edited > 0 || undoAvailable || redoAvailable) && (
            <div className={styles.dockGroup}>
              {undoAvailable && (
                <button
                  className={styles.link}
                  type="button"
                  data-history=""
                  onClick={() => undo('undo')}
                  disabled={saving}
                >
                  {t('route_board.undo')}
                </button>
              )}
              {redoAvailable && (
                <button
                  className={styles.link}
                  type="button"
                  data-history=""
                  onClick={() => undo('redo')}
                  disabled={saving}
                >
                  {t('route_board.redo')}
                </button>
              )}
              {edited > 0 && (
                <button
                  className={styles.link}
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    confirm({
                      title: t('route_board.discard'),
                      message: t('route_board.discard_prompt', { count: edited }),
                      confirmText: t('route_board.discard'),
                      cancelText: t('common.cancel'),
                      onConfirm: discard,
                    })
                  }
                >
                  {t('route_board.discard')}
                </button>
              )}
              {edited > 0 && (
                <Button
                  size="sm"
                  variant={selected ? 'secondary' : 'primary'}
                  disabled={saving || waiting}
                  onClick={() => review()}
                >
                  {t('route_board.review', { count: edited })}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
