import { memo, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronRight } from '@/components/ui/icons';
import { columnLabel, type Column } from './columns';
import type { RequestEventRow } from './rows';
import styles from './Details.module.scss';
import { renderRequestCell, type CellContext } from './requestCells';

const numeric = new Set<Column>([
  'latency',
  'tps',
  'ttft_ms',
  'first_packet_ms',
  'attempts',
  'retries',
  'credential_switches',
  'input_tokens',
  'output_tokens',
  'reasoning_tokens',
  'cached_tokens',
  'cache_creation_tokens',
  'total_tokens',
  'media_cost',
]);
const mono = new Set<Column>([
  'session_id',
  'parent_session_id',
  'request_id',
  'upstream_request_id',
  'client_request_id',
  'auth_index',
]);
const classFor = (key: Column) =>
  numeric.has(key) ? styles.num : mono.has(key) ? styles.mono : undefined;

interface Props {
  rows: RequestEventRow[];
  columns: readonly Column[];
  selected?: RequestEventRow;
  onSelect: (row: RequestEventRow, opener: HTMLTableRowElement) => void;
  showContext: boolean;
  onError: CellContext['onError'];
}

type RowProps = Omit<Props, 'rows' | 'selected'> & { row: RequestEventRow; active: boolean };
function sameList(a?: readonly string[], b?: readonly string[]) {
  return a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));
}

// Records are immutable within a page. Only labels and locale-dependent
// timestamps can change without replacing a record.
function sameDataRow(prev: RowProps, next: RowProps) {
  if (
    prev.active !== next.active ||
    prev.showContext !== next.showContext ||
    prev.onSelect !== next.onSelect ||
    prev.onError !== next.onError ||
    !sameList(prev.columns, next.columns)
  )
    return false;
  const a = prev.row,
    b = next.row;
  return (
    a === b ||
    (a.record === b.record &&
      a.timestampLabel === b.timestampLabel &&
      a.timeLabel === b.timeLabel &&
      a.dateLabel === b.dateLabel &&
      a.source === b.source &&
      a.sourceType === b.sourceType &&
      sameList(a.attemptNames, b.attemptNames))
  );
}

const DataRow = memo(function DataRow({
  row,
  columns,
  active,
  onSelect,
  onError,
  showContext,
}: RowProps) {
  const { t, i18n } = useTranslation();
  const el = useRef<HTMLTableRowElement>(null);
  const cellContext: CellContext = { t, lang: i18n.language, columns, onError, showContext };
  const inspect = () => {
    if (el.current) onSelect(row, el.current);
  };
  const hasDetails =
    !!row.evidence ||
    !!row.persistent ||
    !!row.diagnostics.request_id ||
    !!row.record.media_usage ||
    !!row.record.media_cost ||
    Object.keys(row.execution).length > 0 ||
    Object.keys(row.media).length > 0;
  const name = hasDetails
    ? t('usage_stats.execution_details')
    : t('detail_desk.row_details', { model: row.model });
  return (
    <tr
      ref={el}
      data-active={active}
      onClick={(ev) => {
        const selection = window.getSelection();
        if (selection?.type === 'Range' && ev.currentTarget.contains(selection.anchorNode)) return;
        if (!(ev.target as HTMLElement).closest('a,button')) inspect();
      }}
    >
      {columns.map((key) => (
        <td key={key} data-field={key} className={classFor(key)}>
          {renderRequestCell(key, row, cellContext)}
        </td>
      ))}
      <td className={styles.action}>
        <button
          type="button"
          aria-expanded={active}
          aria-label={name}
          title={name}
          onClick={inspect}
        >
          <IconChevronRight size={16} />
        </button>
      </td>
    </tr>
  );
}, sameDataRow);

export const RequestTable = memo(function RequestTable({
  rows,
  columns,
  selected,
  showContext,
  onSelect,
  onError,
}: Props) {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  const firstRow = rows[0]?.id;
  const activeRow = selected?.id;
  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [firstRow]);
  useLayoutEffect(() => {
    const scroll = viewport.current;
    if (!activeRow || !scroll) return;
    const active = scroll.querySelector<HTMLTableRowElement>('tr[data-active="true"]');
    if (!active) return;
    const box = active.getBoundingClientRect(),
      list = scroll.getBoundingClientRect();
    const top = list.top + (scroll.querySelector('thead')?.getBoundingClientRect().height ?? 0);
    if (box.top < top) scroll.scrollTop += box.top - top;
    else if (box.bottom > list.bottom) scroll.scrollTop += box.bottom - list.bottom;
  }, [activeRow]);
  return (
    <div
      ref={viewport}
      className={styles.viewport}
      tabIndex={0}
      role="region"
      aria-label={t('usage_stats.request_events_title')}
    >
      <table className={styles.table} aria-label={t('usage_stats.request_events_title')}>
        <thead>
          <tr>
            {columns.map((key) => (
              <th
                key={key}
                scope="col"
                data-field={key}
                className={classFor(key)}
                title={key === 'tps' ? t('throughput.hint') : undefined}
              >
                {t(columnLabel(key))}
              </th>
            ))}
            <th scope="col" className={styles.action} aria-label={t('detail_desk.inspect')} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <DataRow
              key={row.id}
              row={row}
              showContext={showContext}
              columns={columns}
              active={selected === row}
              onSelect={onSelect}
              onError={onError}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
});
