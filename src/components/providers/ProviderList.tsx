import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconTrash2 } from '@/components/ui/icons';

interface ProviderListProps<T> {
  items: T[];
  indices?: readonly number[];
  rowLabel?: (item: T, index: number) => string;
  loading: boolean;
  keyField: (item: T, index: number) => string;
  renderContent: (item: T, index: number) => ReactNode;
  onEdit: (item: T, index: number) => void;
  onDelete: (item: T, index: number) => void;
  emptyTitle: string;
  emptyDescription: string;
  deleteLabel?: string;
  actionsDisabled?: boolean;
  getRowDisabled?: (item: T, index: number) => boolean;
  renderExtraActions?: (item: T, index: number) => ReactNode;
  listClassName?: string;
  rowClassName?: string;
  metaClassName?: string;
  actionsClassName?: string;
}

export function ProviderList<T>({
  items,
  indices,
  rowLabel,
  loading,
  keyField,
  renderContent,
  onEdit,
  onDelete,
  emptyTitle,
  emptyDescription,
  deleteLabel,
  actionsDisabled = false,
  getRowDisabled,
  renderExtraActions,
  listClassName,
  rowClassName,
  metaClassName,
  actionsClassName,
}: ProviderListProps<T>) {
  const { t } = useTranslation();

  if (loading && items.length === 0) {
    return <div className="hint">{t('common.loading')}</div>;
  }

  if (!items.length) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className={listClassName ?? 'item-list'}>
      {(indices ?? items.map((_, index) => index)).map((index) => {
        const item = items[index];
        const label = rowLabel?.(item, index);
        const rowDisabled = getRowDisabled ? getRowDisabled(item, index) : false;
        return (
          <div
            key={keyField(item, index)}
            className={rowClassName ?? 'item-row'}
            role={label ? 'group' : undefined}
            aria-label={label}
            data-disabled={rowDisabled || undefined}
          >
            <div className={metaClassName ?? 'item-meta'}>{renderContent(item, index)}</div>
            <div className={actionsClassName ?? 'item-actions'}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onEdit(item, index)}
                disabled={actionsDisabled}
              >
                {t('common.edit')}
              </Button>
              {renderExtraActions ? renderExtraActions(item, index) : null}
              <Button
                variant="ghost"
                title={deleteLabel || t('common.delete')}
                aria-label={[deleteLabel || t('common.delete'), label].filter(Boolean).join(' ')}
                size="sm"
                onClick={() => onDelete(item, index)}
                disabled={actionsDisabled}
              >
                <IconTrash2 size={16} />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
