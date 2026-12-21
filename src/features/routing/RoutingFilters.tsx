import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { IconChevronDown, IconSearch, IconX, IconSlidersHorizontal } from '@/components/ui/icons';
import { clientName } from './labels';
import { fitsQuery } from '@/domain/routing/contract';
import type { Preview, Query } from '@/domain/routing/types';
import styles from './RoutingPage.module.scss';

type Props = {
  view?: Preview;
  query: Query;
  bindingLabel: string;
  onChange: (query: Partial<Query>, defer?: boolean) => void;
  onBind?: () => void;
  onReset: () => void;
};
export function RoutingFilters({ view, query, bindingLabel, onChange, onBind, onReset }: Props) {
  const { t } = useTranslation();
  const [more, setMore] = useState(!!query.binding || !!query.key_id);
  const advanced = useId();
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const needle = query.model.trim().toLowerCase();
  const matches = useMemo(() => {
    const found: string[] = [];
    if (open)
      for (const model of view?.models ?? []) {
        if (model.toLowerCase().includes(needle)) found.push(model);
        if (found.length === 50) break;
      }
    return found;
  }, [open, view?.models, needle]);
  const expanded = open && !!matches.length;
  const active = expanded && matches[index] ? index : -1;
  const choose = (model: string) => {
    onChange({ model, binding: '' });
    setOpen(false);
    setIndex(-1);
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'Escape':
        if (open) {
          event.preventDefault();
          setOpen(false);
          setIndex(-1);
        }
        break;
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!open) {
          event.preventDefault();
          setOpen(true);
          setIndex(0);
          return;
        }
        if (!matches.length) return;
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next =
          active < 0
            ? delta === 1
              ? 0
              : matches.length - 1
            : (active + delta + matches.length) % matches.length;
        setIndex(next);
        requestAnimationFrame(() =>
          document.getElementById(list + '-' + next)?.scrollIntoView?.({ block: 'nearest' })
        );
        break;
      }
      case 'Enter':
        event.preventDefault();
        choose(active >= 0 ? matches[active] : query.model.trim());
        break;
    }
  };
  const changed = Boolean(
    needle || query.provider || query.key_id || query.binding || query.websocket
  );
  const conditions = Number(!!query.binding) + Number(!!query.key_id);
  const showMore = more;
  const keyOptions = useMemo(
    () =>
      showMore
        ? [
            { value: '', label: t('route_board.all_keys') },
            ...(view?.keys ?? []).map((key, i) => ({
              value: key.id,
              label: clientName(key, i),
            })),
          ]
        : [],
    [showMore, view?.keys, t]
  );
  return (
    <div className={styles.filterArea}>
      <div className={styles.filters}>
        <div className={styles.model}>
          <IconSearch size={17} aria-hidden />
          <input
            type="text"
            role="combobox"
            ref={input}
            aria-label={t('route_board.model')}
            placeholder={t('route_board.model')}
            value={query.model}
            autoComplete="off"
            maxLength={512}
            aria-invalid={!fitsQuery(query.model.trim(), 512) || undefined}
            aria-controls={expanded ? list : undefined}
            aria-expanded={expanded}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? list + '-' + active : undefined}
            onKeyDown={keyDown}
            onChange={(e) => {
              onChange({ model: e.target.value, binding: '' }, true);
              setIndex(-1);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={() => {
              setOpen(false);
              setIndex(-1);
            }}
          />
          {query.model ? (
            <button
              className={styles.iconButton}
              type="button"
              aria-label={t('route_board.clear_model')}
              onClick={() => {
                input.current?.focus();
                choose('');
              }}
            >
              <IconX size={15} />
            </button>
          ) : null}
          {expanded && (
            <ul
              className={styles.suggestions}
              id={list}
              role="listbox"
              aria-label={t('route_board.model')}
            >
              {matches.map((m, i) => (
                <li
                  id={list + '-' + i}
                  role="option"
                  key={m}
                  aria-selected={active === i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(m)}
                >
                  {m}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.provider}>
          <Select
            fullWidth
            ariaLabel={t('route_board.provider')}
            value={query.provider}
            options={[
              { value: '', label: t('route_board.providers') },
              ...Array.from(new Set([...(view?.providers ?? []), query.provider]))
                .filter(Boolean)
                .map((value) => ({ value, label: value })),
            ]}
            onChange={(provider) => onChange({ provider, binding: '' })}
          />
        </div>
        <div className={styles.segment} role="group" aria-label={t('route_board.protocol')}>
          {['HTTP', 'WebSocket'].map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={query.websocket === !!i}
              onClick={() => onChange({ websocket: !!i })}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.plain}
          aria-expanded={showMore}
          aria-controls={showMore ? advanced : undefined}
          onClick={() => setMore(!showMore)}
        >
          <IconSlidersHorizontal size={16} />
          {conditions
            ? t('route_board.criteria_count', { count: conditions })
            : t('route_board.more')}
          <IconChevronDown size={13} />
        </button>
        {changed && (
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              onReset();
              setMore(false);
            }}
          >
            {t('route_board.reset')}
          </button>
        )}
      </div>
      {showMore && (
        <div className={styles.extra} id={advanced}>
          <span>{t('route_board.client')}</span>
          <div className={styles.key}>
            <Select
              fullWidth
              ariaLabel={t('route_board.client')}
              value={query.key_id}
              onChange={(key_id) => onChange({ key_id })}
              options={keyOptions}
            />
          </div>
          {!query.binding &&
            (view?.affinity ? (
              <button type="button" className={styles.link} disabled={!onBind} onClick={onBind}>
                {t('route_board.pick_binding')}
              </button>
            ) : (
              <span>{t('route_board.affinity_off')}</span>
            ))}
        </div>
      )}
      {query.binding && (
        <div className={styles.boundSession}>
          <button type="button" className={styles.link} disabled={!onBind} onClick={onBind}>
            {bindingLabel}
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t('route_board.clear_binding')}
            onClick={() => onChange({ binding: '' })}
          >
            <IconX size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
