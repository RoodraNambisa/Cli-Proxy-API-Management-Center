import {
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Input } from '@/components/ui/Input';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import type { SelectOption } from '@/components/ui/Select';
import { IconCheck, IconChevronDown, IconSearch } from '@/components/ui/icons';
import select from '@/components/ui/Select.module.scss';
import { ALL_FILTER } from './requestDetailsQuery';
import styles from './FilterSelect.module.scss';

interface Props {
  label: string;
  value: string;
  options: readonly SelectOption[];
  renderSelection?: (label: string) => ReactNode;
  onChange: (value: string) => void;
  query: string;
  onQueryChange: (value: string) => void;
  placeholder: string;
  loading?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  emptyLabel: string;
}

const margin = 8;
const gap = 6;
const maxHeight = 304;

function placePanel(button: HTMLElement, panel: HTMLElement) {
  const rect = button.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + margin;
  const top = (viewport?.offsetTop ?? 0) + margin;
  const width = Math.max(0, (viewport?.width ?? window.innerWidth) - 2 * margin);
  const height = Math.max(0, (viewport?.height ?? window.innerHeight) - 2 * margin);
  const panelWidth = Math.min(width, Math.max(240, rect.width));
  const below = top + height - rect.bottom - gap;
  const above = rect.top - top - gap;
  const up = below < maxHeight && above > below;
  // A mobile keyboard can leave too little space on either side of the button.
  const available = Math.max(above, below);
  const limit = Math.min(height, maxHeight, available < 144 ? height : available);
  const y = up ? rect.top - gap - limit : rect.bottom + gap;
  const panelTop = Math.max(top, Math.min(y, top + height - limit));
  Object.assign(panel.style, {
    width: panelWidth + 'px',
    maxHeight: limit + 'px',
    left: Math.max(left, Math.min(rect.left, left + width - panelWidth)) + 'px',
    top: up ? 'auto' : panelTop + 'px',
    bottom: up ? window.innerHeight - panelTop - limit + 'px' : 'auto',
  });
}

function useFilterPopup(disabled: boolean, onVisibility: (open: boolean) => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<{ selected?: SelectOption }>();
  const notify = useEffectEvent(onVisibility);
  const close = (restore = true) => {
    setOpened(undefined);
    if (restore) trigger.current?.focus({ preventScroll: true });
  };
  const dismiss = useEffectEvent(() => close(false));

  useLayoutEffect(() => {
    if (!opened) return;
    if (disabled) return dismiss();
    const button = trigger.current;
    const menu = panel.current;
    if (!button || !menu) return;
    const viewport = window.visualViewport;
    const align = (event?: Event) => {
      if (event?.target instanceof Node && menu.contains(event.target)) return;
      placePanel(button, menu);
    };
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && !button.contains(target) && !menu.contains(target)) dismiss();
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => align());
    observer?.observe(button);
    window.addEventListener('scroll', align, true);
    window.addEventListener('resize', align);
    viewport?.addEventListener('resize', align);
    viewport?.addEventListener('scroll', align);
    // A keyboard or assistive-technology click may have no preceding pointer event.
    const outsideEvents = ['pointerdown', 'mousedown', 'click', 'focusin'];
    for (const type of outsideEvents) document.addEventListener(type, outside, true);
    align();
    menu.querySelector('input')?.focus({ preventScroll: true });
    notify(true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', align, true);
      window.removeEventListener('resize', align);
      viewport?.removeEventListener('resize', align);
      viewport?.removeEventListener('scroll', align);
      for (const type of outsideEvents) document.removeEventListener(type, outside, true);
      notify(false);
    };
  }, [opened, disabled]);

  const show = (selected?: SelectOption) => setOpened({ selected });
  return { trigger, panel, opened, close, show };
}

export function FilterSelect({
  label,
  value,
  options,
  renderSelection,
  onChange,
  query,
  onQueryChange,
  placeholder,
  loading = false,
  disabled = false,
  onOpenChange,
  emptyLabel,
}: Props) {
  const id = useId();
  const selected = useMemo(
    () => options.findIndex((item) => item.value === value),
    [options, value]
  );
  const [cursor, setCursor] = useState<string>();
  const { trigger, panel, opened, close, show } = useFilterPopup(disabled, (visible) => {
    if (!visible && query) onQueryChange('');
    onOpenChange?.(visible);
  });
  const open = !!opened && !disabled;
  const previous = opened?.selected;
  const current = options[selected] ?? (previous?.value === value ? previous : undefined);
  const firstResult = options[0]?.value === ALL_FILTER ? 1 : 0;
  const searching = Boolean(query.trim());
  const highlighted =
    open && cursor !== undefined ? options.findIndex((item) => item.value === cursor) : -1;
  const active = cursor !== undefined || searching ? highlighted : selected;
  const activeId = open && active >= 0 ? id + '-' + active : undefined;

  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
    else if (open) document.getElementById(id)?.scrollTo({ top: 0 });
  }, [activeId, id, open, query]);

  const expand = () => {
    setCursor(undefined);
    show(options[selected]);
  };
  const choose = (option?: SelectOption) => {
    if (!option) return;
    onChange(option.value);
    close();
  };
  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (disabled || event.nativeEvent.isComposing) return;
    const { key } = event;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        expand();
      }
      return;
    }
    if (key === 'Tab') {
      // Restore the tab origin before the browser follows the normal form order.
      close();
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (key === 'Enter') {
      event.preventDefault();
      // A removed cursor is not a request to select the new first result.
      if (active >= 0) choose(options[active]);
      else if (cursor === undefined && searching) choose(options[firstResult]);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (!options.length) return;
      if (active < 0) {
        // Start a search on a result. All remains reachable by wrapping in either direction.
        const start = key === 'ArrowDown' ? firstResult : options.length - 1;
        setCursor((options[start] ?? options[0]).value);
      } else {
        const step = key === 'ArrowDown' ? 1 : -1;
        setCursor(options[(active + step + options.length) % options.length].value);
      }
    } else if (!query && options.length && (key === 'Home' || key === 'End')) {
      event.preventDefault();
      setCursor(options[key === 'Home' ? 0 : options.length - 1].value);
    }
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`${select.trigger} ${styles.trigger}`}
        aria-label={label}
        title={current && current.value !== ALL_FILTER ? current.label : undefined}
        aria-describedby={id + '-value'}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        aria-busy={loading || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : expand())}
        onKeyDown={keyDown}
      >
        <span
          id={id + '-value'}
          className={`${select.triggerText} ${current ? '' : select.placeholder}`}
        >
          {current ? (renderSelection?.(current.label) ?? current.label) : placeholder}
        </span>
        <span className={select.triggerIcon} aria-hidden="true">
          <IconChevronDown size={14} />
        </span>
      </button>
      {open &&
        createPortal(
          <div ref={panel} className={`${select.dropdown} ${styles.panel}`}>
            <Input
              aria-label={placeholder}
              placeholder={placeholder}
              inputMode="search"
              autoComplete="off"
              aria-controls={id}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={query}
              onChange={(event) => {
                setCursor(undefined);
                onQueryChange(event.target.value);
              }}
              onKeyDown={keyDown}
              rightElement={
                loading ? <LoadingSpinner size={15} /> : <IconSearch size={15} aria-hidden="true" />
              }
            />
            <div
              id={id}
              className={styles.list}
              role="listbox"
              aria-label={label}
              aria-busy={loading}
            >
              {options.map((option, index) => {
                const checked = selected === index;
                let classes = `${select.option} ${styles.option}`;
                if (checked) classes += ' ' + select.optionActive;
                if (active === index) classes += ' ' + select.optionHighlighted;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    id={id + '-' + index}
                    aria-selected={checked}
                    className={classes}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setCursor(option.value)}
                    onClick={() => choose(option)}
                  >
                    <span>{option.label}</span>
                    {checked && <IconCheck size={16} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            {!loading && options.length === firstResult && (
              <div className={styles.empty} role="status">
                {emptyLabel}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
