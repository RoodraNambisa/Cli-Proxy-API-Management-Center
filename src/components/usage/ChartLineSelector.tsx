import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import styles from '@/styles/views/UsagePage.module.scss';

export interface ChartLineSelectorProps {
  chartLines: string[];
  modelNames: string[];
  maxLines?: number;
  onChange: (lines: string[]) => void;
}

export function ChartLineSelector({
  chartLines,
  modelNames,
  maxLines = 9,
  onChange,
}: ChartLineSelectorProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const options = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...new Set(['all', ...modelNames, ...chartLines])].filter(
      (name) => chartLines.includes(name) || name.toLowerCase().includes(query)
    );
  }, [modelNames, chartLines, search]);

  return (
    <div className={styles.chartLines}>
      <div className={styles.chartLineHeader}>
        {modelNames.length > 8 && (
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t('usage_workspace.find_model')}
            placeholder={t('usage_workspace.find_model')}
          />
        )}
        <span>
          {chartLines.length} / {maxLines}
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(['all'])}>
          {t('usage_workspace.reset')}
        </Button>
      </div>
      <div role="group" aria-label={t('usage_workspace.compare')} className={styles.chartLineList}>
        {options.map((name) => {
          const checked = chartLines.includes(name);
          return (
            <label key={name}>
              <input
                type="checkbox"
                checked={checked}
                disabled={checked ? chartLines.length === 1 : chartLines.length >= maxLines}
                onChange={() =>
                  onChange(
                    checked ? chartLines.filter((line) => line !== name) : [...chartLines, name]
                  )
                }
              />
              <span>{name === 'all' ? t('usage_workspace.all_models') : name}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
