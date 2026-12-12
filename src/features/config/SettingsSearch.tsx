import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconSearch } from '@/components/ui/icons';
import type { VisualConfigValues } from '@/types/visualConfig';
import {
  settingsSearch,
  type SearchPage,
  type SettingsCapabilities,
  type SettingsHit,
  type JumpTarget,
} from './findSettings';
import styles from './SettingsSearch.module.scss';

type Props = {
  pages: SearchPage[];
  capabilities: SettingsCapabilities;
  values: VisualConfigValues;
  onJump: (dest: JumpTarget) => void;
};
export function SettingsSearch({ pages, capabilities, values, onJump }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const results = open && query.trim() ? settingsSearch(query, pages, capabilities, values, t) : [];
  const cursor = Math.min(index, Math.max(0, results.length - 1));
  const rowId = (i: number) => id + '-hit-' + i;
  const visible = open && !!query.trim();
  function select(r: SettingsHit) {
    setQuery('');
    setOpen(false);
    setIndex(0);
    onJump(r);
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
      const el = input.current;
      if (
        !el ||
        el.closest('[hidden],[inert],[aria-hidden="true"]') ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      )
        return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        el.focus();
        el.select();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div
      className={styles.search}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <IconSearch size={16} className={styles.icon} />
      <input
        ref={input}
        type="search"
        data-settings-search=""
        aria-keyshortcuts="Control+K Meta+K"
        value={query}
        autoComplete="off"
        spellCheck={false}
        aria-label={t('config_management.settings_center.search_placeholder')}
        placeholder={t('config_management.settings_center.search_placeholder')}
        aria-controls={visible ? id : undefined}
        aria-activedescendant={visible && results.length ? rowId(cursor) : undefined}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
            setQuery('');
            setIndex(0);
            return;
          }
          if (!results.length) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            select(results[cursor]);
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next =
              (cursor + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
            setIndex(next);
            document.getElementById(rowId(next))?.scrollIntoView?.({ block: 'nearest' });
          }
        }}
      />
      {!query && (
        <kbd aria-hidden="true">
          {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}
        </kbd>
      )}
      {visible && (
        <div className={styles.results} id={id} role="group" aria-label={t('settings_hub.jump')}>
          {results.length ? (
            results.map((r, i) => (
              <button
                key={r.key}
                id={rowId(i)}
                type="button"
                data-current={i === cursor}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setIndex(i)}
                onClick={() => select(r)}
              >
                <span className={styles.path}>{r.path}</span>
                <span className={styles.label}>{r.label}</span>
                <code>{r.yamlKey}</code>
                {r.context && <span className={styles.value}>{r.context}</span>}
              </button>
            ))
          ) : (
            <div className={styles.empty} role="status">
              {t('config_management.settings_center.search_empty')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
