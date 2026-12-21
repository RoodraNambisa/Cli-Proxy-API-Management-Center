import { useCallback, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import type { Credential } from '@/domain/routing/types';
import type { RoutingEdits } from './useRoutingEdits';

type Dialog =
  | { type: 'move'; rows: Credential[] }
  | { type: 'bindings'; index: string }
  | { type: 'strategy' | 'review' };
const dragType = 'application/x-cpa-credential';

export function useRoutingDialogs(connected: boolean) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback((next: Dialog) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog(next);
  }, []);
  const close = useCallback(() => setDialog(null), []);
  const rememberHistoryFocus = useCallback(() => {
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement.hasAttribute('data-history')
    ) {
      opener.current = document.activeElement;
    }
  }, []);

  useLayoutEffect(() => {
    if (dialog || !opener.current) return;
    const previous = opener.current;
    opener.current = null;
    if (previous.isConnected && previous !== document.body && !previous.matches(':disabled')) {
      previous.focus({ preventScroll: true });
      return;
    }
    const fallback =
      (previous.hasAttribute('data-history') &&
        root.current?.querySelector<HTMLElement>('[data-history]:not(:disabled)')) ||
      root.current?.querySelector<HTMLElement>(
        'button[id^="route-priority-"][aria-expanded="true"]'
      );
    (fallback ?? root.current?.querySelector('h1'))?.focus({ preventScroll: true });
  });

  if (!connected && dialog && dialog.type !== 'review') setDialog(null);
  const bindRow = useCallback(
    (row: Credential) => open({ type: 'bindings', index: row.auth_index }),
    [open]
  );
  return {
    root,
    dialog,
    open,
    close,
    rememberHistoryFocus,
    bindRow: connected ? bindRow : undefined,
  };
}

type DialogControls = Pick<ReturnType<typeof useRoutingDialogs>, 'dialog' | 'open' | 'close'>;
type RowActions = Pick<
  RoutingEdits,
  'selected' | 'selectedSnapshot' | 'expireSelection' | 'select' | 'stage' | 'setFailed'
>;

export function useRoutingInteractions(
  identity: object | undefined,
  disabled: boolean,
  { dialog, open, close }: DialogControls,
  { selected, selectedSnapshot, expireSelection, select, stage, setFailed }: RowActions
) {
  const [dragging, drag] = useState<Credential[]>([]);
  const [actionSnapshot, setActionSnapshot] = useState<object>();
  const [over, setOver] = useState<number>();
  // A move dialog and a live drag must retire stale revisions just like a
  // cross-page selection, even when a refresh resolves mid-interaction.
  if (actionSnapshot !== identity && (dialog?.type === 'move' || dragging.length)) {
    close();
    drag([]);
    setOver(undefined);
    if (!selected.size) setFailed('expired');
  }
  if (selected.size && selectedSnapshot !== identity) expireSelection();

  const selectRows = useCallback(
    (rows: Credential[], checked: boolean) => select(identity, rows, checked),
    [identity, select]
  );
  const move = useCallback(
    (rows: Credential[]) => {
      setActionSnapshot(identity);
      open({ type: 'move', rows });
    },
    [identity, open]
  );
  const startDrag = useCallback(
    (event: DragEvent, rows: Credential[]) => {
      setActionSnapshot(identity);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(dragType, 'move');
      drag(rows);
    },
    [identity]
  );
  const endDrag = useCallback(() => {
    drag([]);
    setOver(undefined);
  }, []);
  const allowDrop = (event: DragEvent, target: number) => {
    if (!dragging.length || disabled || !event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (over !== target) setOver(target);
  };
  const drop = (event: DragEvent, target: number) => {
    if (!dragging.length || disabled || !event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    endDrag();
    if (dragging.some((row) => row.priority !== target)) stage(dragging, { priority: target });
  };
  return {
    selectRows,
    move,
    startDrag,
    endDrag,
    dragging: !!dragging.length,
    over,
    allowDrop,
    drop,
  };
}
