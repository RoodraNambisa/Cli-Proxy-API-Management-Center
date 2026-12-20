import { useContext, useMemo, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconSearch } from '@/components/ui/icons';
import { useNavigate } from 'react-router-dom';
import { commonSettings, SearchHost } from './searchNavigation';
import { useCodexRealtimeModels } from './useCodexRealtimeModels';
import {
  settingsSearch,
  type SearchPage,
  type RoutingDraft,
  type SettingsCapabilities,
  type JumpTarget,
} from './findSettings';
import styles from './SettingsSearch.module.scss';

type Props = {
  pages: SearchPage[];
  capabilities: SettingsCapabilities;
  values: RoutingDraft;
  onJump: (dest: JumpTarget) => void;
};
export function SettingsSearch({ pages, capabilities, values, onJump }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const shell = useContext(SearchHost);
  const realtimeModels = useCodexRealtimeModels();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const term = query.trim().toLowerCase();
  const results = useMemo(() => {
    const pageHits =
      open && shell && term
        ? shell.routes
            .filter(
              (r) =>
                r.label.toLowerCase().includes(term) ||
                r.path.includes(term) ||
                r.aliases?.some((a) => a.toLowerCase().includes(term))
            )
            .map((r) => ({
              key: 'nav:' + r.path,
              label: r.label,
              path: t('console_find.page'),
              href: r.path,
              yamlKey: '',
              context: undefined,
            }))
        : [];
    const settings = !open
      ? []
      : term
        ? settingsSearch(term, pages, capabilities, values, t, realtimeModels)
        : shell
          ? commonSettings(pages, capabilities, t)
          : [];
    return [...pageHits, ...settings].slice(0, 12);
  }, [term, open, capabilities, values, pages, t, shell, realtimeModels]);
  const cursor = Math.min(index, Math.max(0, results.length - 1));
  const rowId = (i: number) => id + '-hit-' + i;
  const visible = open && (!!term || !!shell);
  function select(r: (typeof results)[number]) {
    setQuery('');
    setOpen(false);
    setIndex(0);
    input.current?.blur();
    if ('href' in r) navigate(r.href);
    else onJump(r);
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
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        data-settings-search=""
        aria-keyshortcuts="Control+K Meta+K"
        value={query}
        autoComplete="off"
        spellCheck={false}
        aria-label={t(
          shell ? 'console_find.find' : 'config_management.settings_center.search_placeholder'
        )}
        placeholder={t(
          shell ? 'console_find.find' : 'config_management.settings_center.search_placeholder'
        )}
        onClick={() => setOpen(true)}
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
            input.current?.blur();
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
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            const next =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? results.length - 1
                  : (cursor + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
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
        <div className={styles.results} id={id} role="listbox" aria-label={t('settings_hub.jump')}>
          {!term && <div className={styles.caption}>{t('settings_hub.quick')}</div>}
          {results.length ? (
            results.map((r, i) => (
              <button
                key={r.key}
                id={rowId(i)}
                type="button"
                role="option"
                aria-selected={i === cursor}
                data-current={i === cursor}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setIndex(i)}
                onClick={() => select(r)}
              >
                <span className={styles.path}>{r.path}</span>
                <span className={styles.label}>{r.label}</span>
                {r.yamlKey && <code>{r.yamlKey}</code>}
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
