import { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { useMessages } from './messages';
import { selectedKeyLabels, type CaptureOptions } from './options';
import { validKeyRef } from '@/domain/requestCapture/settings';
import styles from './Capture.module.scss';

type Props = {
  options: CaptureOptions;
  selected: string[];
  search: string;
  onSearch: (value: string) => void;
  onChange: (ids: string[]) => void;
};

export function KeyPicker({ options, selected, search, onSearch, onChange }: Props) {
  const t = useMessages();
  const [open, setOpen] = useState(false);
  const { preview, loading, load } = options;
  const needle = search.trim().toLowerCase();
  const labels = selectedKeyLabels(selected, preview?.keys);
  const choices =
    open && preview
      ? Array.from(preview.keys).filter(
          ([id, label]) =>
            !labels.has(id) && (label.toLowerCase().includes(needle) || id.includes(needle))
        )
      : [];

  const add = (ids: string[]) => {
    onChange([...new Set([...selected, ...ids])]);
    setOpen(false);
  };
  const change = (value: string) => {
    // A pasted list is atomic. Never drop an invalid item and broaden the filter.
    const ids = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (ids.length && ids.every(validKeyRef)) add(ids);
    else {
      onSearch(value);
      setOpen(true);
    }
  };

  return (
    <div
      className={styles.keyPicker}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Input
        type="search"
        autoComplete="off"
        spellCheck={false}
        label={t('key_refs')}
        placeholder={t('keySearch')}
        value={search}
        onFocus={() => {
          setOpen(true);
          if (!preview) void load();
        }}
        onClick={() => setOpen(true)}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
          if (event.key === 'Escape') {
            onSearch('');
            setOpen(false);
          }
        }}
      />
      {open && loading && <small role="status">{t('loading')}</small>}
      {open && preview && !loading && needle && !choices.length && (
        <small role="status">{t('noKey')}</small>
      )}
      {!!choices.length && (
        <div className={styles.keyChoices}>
          {choices.map(([id, label]) => (
            <button
              type="button"
              key={id}
              title={id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add([id])}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {!!selected.length && (
        <div className={styles.line}>
          {Array.from(labels, ([id, label]) => (
            <button
              type="button"
              key={id}
              title={id}
              aria-label={t('removeKey') + ' ' + label}
              onClick={() => onChange(selected.filter((other) => other !== id))}
            >
              {label} ×
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
