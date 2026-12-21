import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { IconSearch, IconX } from '@/components/ui/icons';
import type { PoolFilter } from './poolView';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

type SearchProps = {
  value: string;
  onChange: (value: string) => void;
  label: string;
};

export function PoolSearch({ value, onChange, label }: SearchProps) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const clear = () => {
    onChange('');
    root.current?.querySelector('input')?.focus();
  };
  return (
    <div ref={root} className={styles.search}>
      <Input
        value={value}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) clear();
        }}
        rightElement={
          value ? (
            <button type="button" onClick={clear} aria-label={t('proxy_workspace.clear_search')}>
              <IconX size={15} />
            </button>
          ) : (
            <IconSearch size={16} className={styles.searchIcon} />
          )
        }
      />
    </div>
  );
}

export type ListFilter = { query: string; scope: PoolFilter };

type ToolbarProps = {
  label: string;
  value: ListFilter;
  onChange: (value: ListFilter) => void;
  items: { active: boolean; issues: boolean }[];
  children?: ReactNode;
};

export function PoolToolbar({ label, value, onChange, items, children }: ToolbarProps) {
  const { t } = useTranslation();
  const counts = {
    all: items.length,
    active: items.filter((item) => item.active).length,
    issues: items.filter((item) => item.issues).length,
  };
  return (
    <div className={styles.toolbar}>
      <PoolSearch
        label={label}
        value={value.query}
        onChange={(query) => onChange({ ...value, query })}
      />
      <div className={styles.filters} role="group" aria-label={t('common.status')}>
        {(['all', 'active', 'issues'] as const).map((scope) => (
          <button
            key={scope}
            type="button"
            aria-pressed={scope === value.scope}
            onClick={() => onChange({ ...value, scope })}
          >
            {t('proxy_workspace.' + scope)} <span>{counts[scope]}</span>
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

export function NoMatches({ reset }: { reset: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles.emptyState} role="status">
      {t('proxy_workspace.no_matches')}
      <button type="button" onClick={reset}>
        {t('proxy_workspace.clear_filters')}
      </button>
    </div>
  );
}
