import { useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconCheck, IconEye, IconSearch, IconX } from '@/components/ui/icons';
import type { SaveIssue, useColumnPreferences } from './useColumnPreferences';
import { allColumns, groups, columnLabel, compactColumns, isColumn, type Column } from './columns';
import styles from './ColumnChooser.module.scss';

type Preferences = ReturnType<typeof useColumnPreferences>;
interface Props {
  columns: readonly Column[];
  preferences: Preferences;
  preview: (value: readonly string[] | undefined) => void;
}

export function ColumnChooser(props: Props) {
  return <Chooser key={props.preferences.scope} {...props} />;
}

function useColumnDraft({ preferences, preview }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ base: Preferences; columns: readonly string[] }>();
  const [error, showError] = useState<SaveIssue>();
  // A rejection and a tab change can commit together, before the alert renders.
  const lastError = useRef<SaveIssue>(undefined);
  const setError = (issue?: SaveIssue) => {
    lastError.current = issue;
    showError(issue);
  };
  const retry = error === 'reload_failed';
  const busy = preferences.saving;
  const overLimit = !!draft && draft.columns.length > draft.base.limit;
  const locked = busy || retry || preferences.configMissing;
  const saving = useRef(false);
  const start = () => {
    if (preferences.notice === 'detail_desk.columns_reload_failed') setError('reload_failed');
    preferences.report();
    setOpen(true);
  };
  const cancel = (restore = true) => {
    preview(undefined);
    setOpen(false);
    setDraft(undefined);
    if (retry || !restore) preferences.report(lastError.current);
    setError(undefined);
    if (restore) button.current?.focus({ preventScroll: true });
  };
  const finish = async (restore = true) => {
    if (busy || !open || saving.current || overLimit) return;
    if (!draft && !retry) return cancel(restore);
    saving.current = true;
    const result = draft ? await draft.base.save(draft.columns) : await preferences.reload();
    saving.current = false;
    if (!button.current) {
      if (result !== 'saved' && result !== 'changed') preferences.report(result);
      return;
    }
    if (result === 'saved') cancel(restore);
    else {
      if (result !== 'error') {
        preview(undefined);
        setDraft(undefined);
      }
      setError(result);
    }
  };
  const dismiss = useEffectEvent((event: Event) => {
    if (busy || saving.current) return;
    // Focus can follow the same outside click that just failed to save.
    if (!lastError.current) void finish(false);
    else if (event.type === 'pointerdown') cancel(false);
  });
  const escape = useEffectEvent(() => {
    if (!busy && !saving.current) cancel();
  });
  const cleanup = useEffectEvent(() => {
    if (draft) preview(undefined);
    if (lastError.current && !saving.current) preferences.report(lastError.current);
  });

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = button.current,
      panel = popup.current;
    if (!anchor || !panel) return;
    const place = (ev?: Event) => {
      if (ev?.target instanceof Node && panel.contains(ev.target)) return;
      const box = anchor.getBoundingClientRect();
      const width = Math.min(308, window.innerWidth - 24);
      const above = box.top - 18,
        below = window.innerHeight - box.bottom - 18;
      const maxHeight = Math.min(590, window.innerHeight - 24);
      const floating = Math.max(above, below) < 395;
      const down = below >= 445 || below >= above;
      const height = floating ? maxHeight : Math.min(maxHeight, down ? below : above);
      const top = Math.max(
        12,
        Math.min(
          floating
            ? (window.innerHeight - height) / 2
            : down
              ? box.bottom + 6
              : box.top - height - 6,
          window.innerHeight - height - 12
        )
      );
      Object.assign(panel.style, {
        width: width + 'px',
        maxHeight: height + 'px',
        top: top + 'px',
        left: Math.max(12, Math.min(box.right - width, window.innerWidth - width - 12)) + 'px',
      });
    };
    place();
    if (window.matchMedia?.('(pointer:fine)').matches)
      panel.querySelector('input')?.focus({ preventScroll: true });
    else panel.focus({ preventScroll: true });
    const outside = (ev: Event) => {
      if (!panel.contains(ev.target as Node) && !anchor.contains(ev.target as Node)) dismiss(ev);
    };
    const close = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        ev.preventDefault();
        escape();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', close, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      cleanup();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', close, true);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [open]);
  const setColumns = (ids: readonly Column[]) => {
    if (!open || locked) return;
    // Bind the IDs and save callback to the same snapshot until the draft is discarded.
    const base = draft?.base ?? preferences;
    // Preserve IDs written by a newer panel until an explicit reset.
    const unknown = base.saved?.filter((x) => !isColumn(x)) ?? [];
    const next = ids.length ? [...ids, ...unknown] : [];
    setError(undefined);
    preview(next);
    setDraft({ base, columns: next });
  };
  return {
    open,
    locked,
    busy,
    retry,
    error,
    overLimit,
    button,
    popup,
    start,
    cancel,
    finish,
    setColumns,
  };
}

function ColumnOptions({
  columns,
  locked,
  setColumns,
}: {
  columns: readonly Column[];
  locked: boolean;
  setColumns: (columns: readonly Column[]) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  const change = (col: Column) => {
    if (columns.length === 1 && columns[0] === col) return;
    setColumns(
      allColumns.filter((key) => (key === col ? !columns.includes(key) : columns.includes(key)))
    );
  };
  const term = filter.trim().toLowerCase();
  const shown = groups
    .map(([name, keys]) => ({
      name,
      keys: keys.filter(
        (k) =>
          !term ||
          [t(columnLabel(k)), k, t('detail_desk.group_' + name)]
            .join(' ')
            .toLowerCase()
            .includes(term)
      ),
    }))
    .filter((g) => g.keys.length);
  return (
    <>
      <label className={styles.search}>
        <IconSearch size={15} />
        <input
          value={filter}
          onChange={(ev) => setFilter(ev.target.value)}
          aria-label={t('detail_desk.find_column')}
          placeholder={t('detail_desk.find_column')}
        />
        {filter && (
          <button
            type="button"
            aria-label={t('usage_stats.clear_filters')}
            onClick={() => setFilter('')}
          >
            <IconX size={14} />
          </button>
        )}
      </label>
      <div className={styles.presets}>
        <button type="button" disabled={locked} onClick={() => setColumns(compactColumns)}>
          {t('detail_desk.compact')}
        </button>
        <button type="button" disabled={locked} onClick={() => setColumns(allColumns)}>
          {t('detail_desk.all_columns')}
        </button>
      </div>
      <div className={styles.items}>
        {shown.map(({ name, keys }) => (
          <div role="group" key={name} aria-label={t('detail_desk.group_' + name)}>
            <div className={styles.caption}>{t('detail_desk.group_' + name)}</div>
            {keys.map((key) => {
              const checked = columns.includes(key);
              return (
                <button
                  type="button"
                  role="checkbox"
                  disabled={locked || (checked && columns.length === 1)}
                  aria-checked={checked}
                  key={key}
                  className={styles.option}
                  onClick={() => change(key)}
                >
                  <span>{t(columnLabel(key))}</span>
                  {checked && <IconCheck size={16} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        ))}
        {!shown.length && <p>{t('detail_desk.no_column')}</p>}
      </div>
    </>
  );
}

function Chooser(props: Props) {
  const { columns, preferences } = props;
  const {
    open,
    locked,
    busy,
    retry,
    error,
    overLimit,
    button,
    popup,
    start,
    cancel,
    finish,
    setColumns,
  } = useColumnDraft(props);
  const { t } = useTranslation();
  const id = useId();
  const title = t('detail_desk.columns');
  return (
    <>
      <button
        className={styles.trigger}
        type="button"
        ref={button}
        title={title}
        aria-label={title}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        disabled={busy && !open}
        onClick={() => (open ? void finish() : start())}
      >
        <IconEye size={18} />
      </button>
      {open &&
        createPortal(
          <div
            ref={popup}
            tabIndex={-1}
            className={styles.popup}
            id={id}
            role="dialog"
            aria-label={title}
            aria-busy={busy}
          >
            <header>
              <b>{title}</b>
              <small>
                {columns.length} / {allColumns.length}
              </small>
              <button
                type="button"
                className={styles.reset}
                onClick={() => setColumns([])}
                disabled={locked}
              >
                {t('detail_desk.default')}
              </button>
            </header>
            <ColumnOptions columns={columns} locked={locked} setColumns={setColumns} />
            {overLimit && (
              <div className={styles.error} role="alert">
                {t('detail_desk.columns_limit', { limit: preferences.limit })}
              </div>
            )}
            {error && (
              <div className={styles.error} role="alert">
                {t('detail_desk.columns_' + error)}
              </div>
            )}
            <footer>
              <small>
                {preferences.configMissing
                  ? t(
                      preferences.configLoading
                        ? 'common.loading'
                        : 'detail_desk.columns_unavailable'
                    )
                  : t(preferences.shared ? 'detail_desk.server' : 'detail_desk.browser')}
              </small>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => cancel()}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={overLimit}
                loading={busy || (preferences.configMissing && preferences.configLoading)}
                onClick={() =>
                  preferences.configMissing ? preferences.refreshConfig() : void finish()
                }
              >
                {t(
                  retry || preferences.configMissing ? 'usage_workspace.retry' : 'detail_desk.done'
                )}
              </Button>
            </footer>
          </div>,
          document.body
        )}
    </>
  );
}
