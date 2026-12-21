import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { IconSearch, IconX } from '@/components/ui/icons';
import styles from '@/styles/views/LogsPage.module.scss';

interface LogSearchProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
}

export function LogSearch({ value, onChange, label }: LogSearchProps) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);

  return (
    <div className={styles.searchWrapper} ref={root}>
      <Input
        value={value}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) onChange('');
        }}
        rightElement={
          value ? (
            <button
              type="button"
              className={styles.searchClear}
              onClick={() => {
                onChange('');
                root.current?.querySelector('input')?.focus();
              }}
              aria-label={t('console_overview.clear_search')}
            >
              <IconX size={16} />
            </button>
          ) : (
            <IconSearch size={16} className={styles.searchIcon} />
          )
        }
      />
    </div>
  );
}
