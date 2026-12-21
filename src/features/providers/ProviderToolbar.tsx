import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { IconChevronDown, IconChevronUp, IconSearch, IconX } from '@/components/ui/icons';
import type { Filters } from './workspace';
import styles from '@/styles/views/AiProvidersPage.module.scss';

type ToolbarProps = {
  filters: Filters;
  modelNames: string[];
  onChange: (patch: Partial<Filters>) => void;
};

function ModelFilter({ filters, modelNames, onChange }: ToolbarProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const selected = filters.models;
  const label = t('provider_workspace.models');
  const showSearch = modelNames.length > 8;
  const term = showSearch ? query.trim().toLowerCase() : '';
  const visible = term
    ? modelNames.filter((name) => name.toLowerCase().includes(term))
    : modelNames;

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  return (
    <div
      className={styles.modelMultiSelectWrapper}
      ref={wrapper}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
    >
      <div className={styles.modelFilterControl}>
        <button
          type="button"
          ref={trigger}
          className={styles.modelFilterTrigger}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          title={selected.size ? Array.from(selected).join(', ') : label}
          onClick={() => {
            setQuery('');
            setOpen(!open);
          }}
        >
          <span className={styles.modelFilterText}>{label}</span>
          {selected.size > 0 ? <span>{selected.size}</span> : <IconChevronDown size={14} />}
        </button>
        {selected.size > 0 && (
          <button
            type="button"
            className={styles.modelFilterInlineClear}
            onClick={() => {
              trigger.current?.focus();
              onChange({ models: new Set() });
            }}
            aria-label={t('ai_providers.model_search_clear')}
          >
            <IconX size={14} />
          </button>
        )}
      </div>
      {open && (
        <div id={id} className={styles.modelDropdownList} role="group" aria-label={label}>
          <div className={styles.modelDropdownHeader}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange({ models: new Set([...selected, ...visible]) })}
              disabled={!visible.length}
            >
              {t('ai_providers.model_select_all')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange({ models: new Set() })}
              disabled={!selected.size}
            >
              {t('ai_providers.model_search_clear')}
            </Button>
          </div>
          {showSearch && (
            <input
              type="search"
              className="input"
              placeholder={t('ai_providers.model_search_placeholder')}
              aria-label={t('ai_providers.model_search_placeholder')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          )}
          <div className={styles.modelDropdownItems}>
            {!visible.length && (
              <div className={styles.modelDropdownEmpty}>
                {t('ai_providers.model_filter_empty')}
              </div>
            )}
            {visible.map((name) => (
              <SelectionCheckbox
                key={name}
                checked={selected.has(name)}
                onChange={(checked) => {
                  const next = new Set(selected);
                  if (checked) next.add(name);
                  else next.delete(name);
                  onChange({ models: next });
                }}
                className={styles.modelDropdownItem}
                labelClassName={styles.modelDropdownItemLabel}
                label={<span title={name}>{name}</span>}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ProviderToolbar(props: ToolbarProps) {
  const { t } = useTranslation();
  const { filters, onChange } = props;
  const searchRef = useRef<HTMLInputElement>(null);
  const searchLabel = t('provider_workspace.search');
  const direction = t(
    filters.descending ? 'ai_providers.sort_descending' : 'ai_providers.sort_ascending'
  );

  return (
    <div className={styles.filters}>
      <div className={styles.search}>
        <IconSearch size={16} />
        <input
          ref={searchRef}
          type="search"
          autoComplete="off"
          placeholder={searchLabel}
          aria-label={searchLabel}
          value={filters.search}
          onChange={(event) => onChange({ search: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) onChange({ search: '' });
          }}
        />
        {filters.search && (
          <button
            type="button"
            aria-label={t('provider_workspace.clear_search')}
            onClick={() => {
              onChange({ search: '' });
              searchRef.current?.focus();
            }}
          >
            <IconX size={15} />
          </button>
        )}
      </div>
      <Select
        className={styles.statusSelect}
        fullWidth={false}
        ariaLabel={t('common.status')}
        value={filters.status}
        options={[
          { value: 'all', label: t('provider_workspace.status') },
          { value: 'enabled', label: t('common.enabled') },
          { value: 'disabled', label: t('ai_providers.config_disabled_badge') },
          { value: 'failures', label: t('provider_workspace.failures') },
        ]}
        onChange={(value) => onChange({ status: value as Filters['status'] })}
      />
      <ModelFilter {...props} />
      <div className={styles.sortControls}>
        <Select
          className={styles.sortSelect}
          fullWidth={false}
          ariaLabel={t('provider_workspace.sort')}
          value={filters.sort}
          options={[
            { value: 'priority', label: t('common.priority') },
            { value: 'name', label: t('provider_workspace.name') },
            { value: 'recent-success', label: t('provider_workspace.success') },
          ]}
          onChange={(value) => onChange({ sort: value as Filters['sort'] })}
        />
        <Button
          variant="secondary"
          size="sm"
          className={styles.sortDirectionButton}
          onClick={() => onChange({ descending: !filters.descending })}
          aria-label={direction}
          title={direction}
        >
          {filters.descending ? <IconChevronDown size={15} /> : <IconChevronUp size={15} />}
        </Button>
      </div>
    </div>
  );
}
