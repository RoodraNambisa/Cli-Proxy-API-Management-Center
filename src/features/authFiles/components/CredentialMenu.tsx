import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { IconChevronDown } from '@/components/ui/icons';
import styles from '@/styles/views/AuthFilesPage.module.scss';

export function CredentialAction(props: ComponentProps<typeof Button>) {
  return (
    <Button type="button" role="menuitem" tabIndex={-1} variant="ghost" size="sm" {...props} />
  );
}

type Props = {
  label: string;
  icon?: ReactNode;
  busy?: boolean;
  children: ReactNode;
};

export function CredentialMenu({ label, icon, busy, children }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const last = useRef(false);

  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const items = () =>
    Array.from(
      panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []
    );

  useLayoutEffect(() => {
    const button = trigger.current;
    const menu = panel.current;
    if (!open || !button || !menu) return;

    const align = () => {
      const rect = button.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      const up = below < menu.scrollHeight && above > below;
      menu.style.maxHeight = Math.max(0, up ? above : below) + 'px';
      menu.style.left =
        Math.max(8, Math.min(rect.right, window.innerWidth - 8) - menu.offsetWidth) + 'px';
      menu.style.top = (up ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + 'px';
    };
    const outside = (e: Event) => {
      const node = e.target as Node;
      if (!button.contains(node) && !menu.contains(node)) setOpen(false);
    };
    align();
    const targets = items();
    (targets[last.current ? targets.length - 1 : 0] ?? menu).focus({ preventScroll: true });
    if (last.current) menu.scrollTop = menu.scrollHeight;
    else menu.scrollTop = 0;
    window.addEventListener('resize', align);
    window.addEventListener('scroll', align, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      window.removeEventListener('resize', align);
      window.removeEventListener('scroll', align, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open || !event.currentTarget.contains(event.target as Node)) return;
    if (event.key === 'Tab' || event.key === 'Escape') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      close();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const targets = items();
    if (!targets.length) return;
    const active = targets.findIndex((target) => target === document.activeElement);
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? targets.length - 1
          : (active + (event.key === 'ArrowUp' ? -1 : 1) + targets.length) % targets.length;
    targets[index].focus();
  };

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={styles.menuTrigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-busy={busy || undefined}
        onClick={() => {
          last.current = false;
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          last.current = event.key === 'ArrowUp';
          setOpen(true);
        }}
      >
        {busy ? <span className="loading-spinner" aria-hidden="true" /> : icon}
        {label}
        <IconChevronDown size={14} aria-hidden="true" />
      </button>
      {/* Keep actions that own a portalled dialog mounted after the menu closes. */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panel}
            id={id}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            hidden={!open}
            className={styles.menuPanel}
            onKeyDown={onKeyDown}
            onClick={(event) => {
              if (
                open &&
                event.currentTarget.contains(event.target as Node) &&
                (event.target as Element).closest('[role="menuitem"]:not(:disabled)')
              )
                close();
            }}
          >
            {children}
          </div>,
          document.body
        )}
    </>
  );
}
