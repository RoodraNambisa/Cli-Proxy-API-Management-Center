import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import type { ModelInfo } from '@/utils/models';
import styles from '@/features/credentialEditor/ProviderCredentialEditor.module.scss';

interface CatalogProps {
  catalog: ModelInfo[];
  chosen: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  onApply: () => void;
  disabled: boolean;
}

export function ProviderCredentialEditorCatalog({
  catalog,
  chosen,
  onChange,
  onApply,
  disabled,
}: CatalogProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const visible = term
    ? catalog.filter((model) => model.name.toLowerCase().includes(term))
    : catalog;
  const selected = catalog.filter((model) => chosen.has(model.name)).length;
  const visibleSelected = visible.filter((model) => chosen.has(model.name)).length;
  const select = (rows: ModelInfo[], checked: boolean) => {
    const next = new Set(chosen);
    for (const { name } of rows) {
      if (checked) next.add(name);
      else next.delete(name);
    }
    onChange(next);
  };

  return (
    <div className={styles.picker}>
      <Input
        type="search"
        label={t('api_credentials.search_models')}
        value={search}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !search) return;
          event.preventDefault();
          setSearch('');
        }}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <div className={styles.toolbar}>
        <span role="status" className={styles.hint}>
          {t('credential_editor.visible_models', {
            shown: visible.length,
            total: catalog.length,
          })}
        </span>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || visibleSelected === visible.length}
          onClick={() => select(visible, true)}
        >
          {t('api_credentials.select_filtered')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || !visibleSelected}
          onClick={() => select(visible, false)}
        >
          {t(term ? 'credential_editor.clear_visible' : 'api_credentials.clear_selection')}
        </Button>
      </div>
      <div className={styles.catalog} role="group" aria-label={t('api_credentials.models')}>
        {visible.map((model) => (
          <label key={model.name}>
            <input
              type="checkbox"
              checked={chosen.has(model.name)}
              disabled={disabled}
              onChange={(event) => select([model], event.currentTarget.checked)}
            />
            {model.name}
          </label>
        ))}
      </div>
      <div className={styles.toolbar}>
        <Button size="sm" disabled={disabled} onClick={onApply}>
          {t('api_credentials.apply_models', { count: selected })}
        </Button>
        {selected > visibleSelected && (
          <span className={styles.hint}>
            {t('credential_editor.outside_search', { count: selected - visibleSelected })}
          </span>
        )}
      </div>
    </div>
  );
}
