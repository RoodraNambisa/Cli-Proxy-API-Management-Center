import { useTranslation } from 'react-i18next';
import { IconChevronLeft, IconChevronRight } from '@/components/ui/icons';
import styles from '@/components/ui/Pager.module.scss';

export function Pager({
  page,
  size,
  total,
  onPage,
  className,
}: {
  className?: string;
  page: number;
  size: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const { t } = useTranslation();
  const last = Math.max(1, Math.ceil(total / size));
  if (last === 1 && page === 1) return null;
  return (
    <div
      className={[styles.pager, className].filter(Boolean).join(' ')}
      role="group"
      aria-label={t('pagination.page_of', { page, total: last })}
    >
      <button
        type="button"
        className={styles.iconButton}
        aria-label={t('pagination.previous')}
        disabled={page <= 1}
        onClick={() => onPage(Math.max(1, Math.min(last, page - 1)))}
      >
        <IconChevronLeft size={15} />
      </button>
      {last > 5 ? (
        <span className={styles.pageNumber}>
          <input
            key={page}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={String(last).length}
            aria-label={t('pagination.jump_page')}
            defaultValue={page}
            style={{ width: Math.max(3, String(last).length + 1) + 'ch' }}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => {
              e.currentTarget.value = String(page);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape') {
                e.stopPropagation();
                e.currentTarget.value = String(page);
                e.currentTarget.select();
              }
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const value = e.currentTarget.value.trim();
              if (!/^\d+$/.test(value)) {
                e.currentTarget.select();
                return;
              }
              const target = Math.min(last, Math.max(1, Number(value)));
              e.currentTarget.value = String(target);
              if (target !== page) onPage(target);
            }}
          />{' '}
          / {last}
        </span>
      ) : (
        <span>
          {page} / {last}
        </span>
      )}
      <button
        type="button"
        className={styles.iconButton}
        aria-label={t('pagination.next')}
        disabled={page >= last}
        onClick={() => onPage(page + 1)}
      >
        <IconChevronRight size={15} />
      </button>
    </div>
  );
}
