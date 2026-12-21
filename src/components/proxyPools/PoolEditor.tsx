import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import {
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconPlus,
  IconTrash2,
} from '@/components/ui/icons';
import { ProxyRegionFields } from '@/features/proxyIp/ProxyRegionFields';
import { useNotificationStore } from '@/stores';
import type { ProxyPool, ProxyPoolEntry } from '@/types';
import { exportProxyEntries } from '@/utils/proxyTransfer';
import { copyToClipboard } from '@/utils/clipboard';
import { ProxyEntriesTransfer } from './ProxyEntriesTransfer';
import { PoolSearch, NoMatches } from './PoolSearch';
import { containsMaskedSecret, createEntry, type PoolFocusTarget } from './poolView';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

const PAGE_SIZE = 20;
type PoolEditorProps = {
  ref: Ref<(target: PoolFocusTarget) => void>;
  draft: ProxyPool;
  updatePoolDraft: (patch: Partial<ProxyPool>) => void;
  initialTransfer: 'import' | null;
  regionSupported: boolean;
  disabled: boolean;
};

export function PoolEditor({
  ref,
  draft,
  updatePoolDraft,
  initialTransfer,
  regionSupported,
  disabled,
}: PoolEditorProps) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [transferMode, setTransferMode] = useState<'import' | 'copy' | null>(initialTransfer);
  const [query, setQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(0);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const root = useRef<HTMLFieldSetElement>(null);
  const [focusTarget, setFocusTarget] = useState<PoolFocusTarget>();

  const { visible, total, pageCount, page } = useEntryPage(
    draft.entries,
    query,
    editingIndex,
    currentPage
  );

  const changeSearch = (value: string) => {
    setQuery(value);
    setEditingIndex(null);
    setCurrentPage(0);
  };
  const appendEntries = (entries: ProxyPoolEntry[], firstNew: number) => {
    changeSearch('');
    setCurrentPage(Math.floor(firstNew / PAGE_SIZE));
    setFocusTarget({ index: firstNew, field: 'id' });
    updatePoolDraft({ entries });
  };

  useImperativeHandle(
    ref,
    () => (target) => {
      if ('index' in target) {
        setQuery('');
        setEditingIndex(null);
        setCurrentPage(Math.floor(target.index / PAGE_SIZE));
      }
      setFocusTarget(target);
    },
    []
  );

  useEffect(() => {
    if (!focusTarget) return;
    const scope =
      'index' in focusTarget
        ? root.current?.querySelector<HTMLElement>('[data-index="' + focusTarget.index + '"]')
        : root.current;
    const field = scope?.querySelector<HTMLElement>('[data-field="' + focusTarget.field + '"]');
    if (field instanceof HTMLDetailsElement) {
      field.open = true;
      field.querySelector<HTMLElement>('summary')?.focus();
    } else field?.focus();
  }, [focusTarget]);

  const copyEntry = async (entry: ProxyPoolEntry) => {
    const result = exportProxyEntries([entry]);
    if (result.issues.length) {
      showNotification(t(`proxy_transfer.errors.${result.issues[0].code}`), 'error');
      return;
    }
    if (!result.count) return;
    const copied = await copyToClipboard(result.text);
    showNotification(
      t(`proxy_transfer.${copied ? 'copied' : 'copy_failed'}`),
      copied ? 'success' : 'error'
    );
  };

  const updatePoolEntry = (index: number, patch: Partial<ProxyPoolEntry>) => {
    updatePoolDraft({
      entries: draft.entries.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry
      ),
    });
  };

  return (
    <fieldset ref={root} disabled={disabled} className={styles.poolEditor}>
      <Input
        data-field="name"
        label={t('proxy_pools.pool_name')}
        value={draft.name}
        onChange={(event) => updatePoolDraft({ name: event.target.value })}
      />
      <PoolRegionOptions
        draft={draft}
        updatePoolDraft={updatePoolDraft}
        regionSupported={regionSupported}
        disabled={disabled}
      />
      <div className={styles.entryHeader}>
        <div>
          <h3>{t('proxy_pools.entries_title')}</h3>
          <p>{t('proxy_pools.entries_description')}</p>
        </div>
        <div className={styles.rowActions}>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            aria-pressed={transferMode === 'import'}
            onClick={() => setTransferMode(transferMode === 'import' ? null : 'import')}
          >
            {t('proxy_transfer.import')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            aria-pressed={transferMode === 'copy'}
            onClick={() => setTransferMode(transferMode === 'copy' ? null : 'copy')}
          >
            <IconCopy size={14} />
            {t('proxy_transfer.copy')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            data-field="add"
            onClick={() => appendEntries([...draft.entries, createEntry()], draft.entries.length)}
          >
            <IconPlus size={14} />
            {t('proxy_pools.add_entry')}
          </Button>
        </div>
      </div>
      {transferMode && (
        <ProxyEntriesTransfer
          key={transferMode}
          mode={transferMode}
          entries={draft.entries}
          disabled={disabled}
          onClose={() => setTransferMode(null)}
          onImport={(added) => {
            const kept = draft.entries.filter(
              (entry) => entry.id.trim() || entry['url-template'].trim() || entry.ports?.trim()
            );
            appendEntries([...kept, ...added], kept.length);
            setTransferMode(null);
            showNotification(t('proxy_transfer.imported', { count: added.length }), 'success');
          }}
        />
      )}
      {(draft.entries.length > 1 || query) && (
        <EntryPageControls
          disabled={disabled}
          query={query}
          changeSearch={changeSearch}
          page={page}
          pageCount={pageCount}
          setCurrentPage={setCurrentPage}
          total={total}
        />
      )}
      {query && !total && <NoMatches reset={() => changeSearch('')} />}
      <div className={styles.entryList}>
        {visible.map(({ entry, index }) => (
          <div key={index} data-index={index} className={styles.entryItem}>
            <Input
              data-field="id"
              label={t('proxy_pools.entry_id')}
              value={entry.id}
              onChange={(event) => {
                if (query) setEditingIndex(index);
                updatePoolEntry(index, { id: event.target.value });
              }}
            />
            <Input
              type="text"
              autoComplete="off"
              data-1p-ignore="true"
              data-lpignore="true"
              spellCheck={false}
              data-field="url"
              label={t('proxy_pools.url_template')}
              value={entry['url-template']}
              onChange={(event) => updatePoolEntry(index, { 'url-template': event.target.value })}
              hint={
                containsMaskedSecret(entry['url-template'])
                  ? t('proxy_pools.masked_url_hint')
                  : undefined
              }
            />
            <Input
              label={t('proxy_pools.ports')}
              value={entry.ports ?? ''}
              onChange={(event) => updatePoolEntry(index, { ports: event.target.value })}
            />
            <div className={styles.entryActions}>
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled || !entry['url-template'].trim()}
                onClick={() => void copyEntry(entry)}
                title={t('proxy_transfer.copy_url')}
                aria-label={t('proxy_transfer.copy_url')}
              >
                <IconCopy size={15} />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingIndex(null);
                  updatePoolDraft({
                    entries: draft.entries.filter((_, entryIndex) => entryIndex !== index),
                  });
                }}
                title={t('common.delete')}
                aria-label={t('common.delete')}
              >
                <IconTrash2 size={15} />
              </Button>
            </div>
            <details data-field="region" className={styles.entryRegion}>
              <summary>{t('proxy_workspace.entry_region')}</summary>
              <ProxyRegionFields
                scope="entry"
                value={entry.region}
                onChange={(region) => updatePoolEntry(index, { region })}
                disabled={!regionSupported || disabled}
              />
            </details>
          </div>
        ))}
      </div>
      <details className={styles.help}>
        <summary>{t('proxy_workspace.entry_help')}</summary>
        <p>{t('proxy_pools.url_template_hint')}</p>
        <p>{t('proxy_pools.ports_hint')}</p>
        <p>{t('proxy_pools.pool_list_description')}</p>
      </details>
    </fieldset>
  );
}

function PoolRegionOptions({
  draft,
  updatePoolDraft,
  regionSupported,
  disabled,
}: Pick<PoolEditorProps, 'draft' | 'updatePoolDraft' | 'regionSupported' | 'disabled'>) {
  const { t } = useTranslation();
  return (
    <details data-field="region" className={styles.advanced}>
      <summary>{t('proxy_workspace.pool_options')}</summary>
      <div className={styles.editorGrid}>
        <Input
          label={t('proxy_pools.placeholder_charset')}
          value={draft['placeholder-charset'] ?? ''}
          onChange={(event) => updatePoolDraft({ 'placeholder-charset': event.target.value })}
          hint={t('proxy_pools.placeholder_charset_hint')}
        />
        <Input
          type="number"
          min="0"
          step="1"
          label={t('proxy_pools.check_interval_seconds')}
          value={draft['check-interval-seconds'] ?? 0}
          onChange={(event) =>
            updatePoolDraft({
              'check-interval-seconds': Math.max(0, Math.trunc(Number(event.target.value) || 0)),
            })
          }
        />
        <Input
          type="number"
          min="0"
          max="20"
          step="1"
          label={t('proxy_pools.bind_attempts_label')}
          value={draft['bind-attempts'] ?? 0}
          onChange={(event) =>
            updatePoolDraft({
              'bind-attempts': Math.min(
                20,
                Math.max(0, Math.trunc(Number(event.target.value) || 0))
              ),
            })
          }
        />
        <div className={styles.toggleField}>
          <div>
            <strong>{t('proxy_pools.spread_bindings')}</strong>
            <p>{t('proxy_pools.spread_bindings_hint')}</p>
          </div>
          <ToggleSwitch
            checked={Boolean(draft['spread-bindings'])}
            onChange={(spreadBindings) => updatePoolDraft({ 'spread-bindings': spreadBindings })}
            ariaLabel={t('proxy_pools.spread_bindings')}
          />
        </div>
      </div>
      <div className={styles.poolRegion}>
        <ProxyRegionFields
          scope="pool"
          value={draft.region}
          onChange={(region) => updatePoolDraft({ region })}
          disabled={!regionSupported || disabled}
        />
      </div>
    </details>
  );
}

function EntryPageControls({
  disabled,
  query,
  changeSearch,
  page,
  pageCount,
  total,
  setCurrentPage,
}: {
  disabled: boolean;
  query: string;
  changeSearch: (next: string) => void;
  page: number;
  pageCount: number;
  total: number;
  setCurrentPage: (next: number) => void;
}) {
  const { t } = useTranslation();
  const start = page * PAGE_SIZE;
  return (
    <div className={styles.toolbar}>
      <PoolSearch
        value={query}
        label={t('proxy_workspace.search_entries')}
        onChange={changeSearch}
      />
      <span className={styles.pageInfo} role="status">
        {t('proxy_workspace.entry_range', {
          first: total ? start + 1 : 0,
          last: Math.min(start + PAGE_SIZE, total),
          total: total,
        })}
      </span>
      {pageCount > 1 && (
        <div className={styles.rowActions}>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || !page}
            aria-label={t('auth_files.pagination_prev')}
            onClick={() => setCurrentPage(page - 1)}
          >
            <IconChevronLeft size={16} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || page >= pageCount - 1}
            aria-label={t('auth_files.pagination_next')}
            onClick={() => setCurrentPage(page + 1)}
          >
            <IconChevronRight size={16} />
          </Button>
        </div>
      )}
    </div>
  );
}

function useEntryPage(
  entries: ProxyPoolEntry[],
  query: string,
  editingIndex: number | null,
  currentPage: number
) {
  const term = query.trim().toLowerCase();
  const matches = useMemo(() => {
    // The unfiltered page only needs to inspect its visible entries.
    if (!term) return;
    const found: number[] = [];
    entries.forEach((entry, index) => {
      if (index === editingIndex || entry.id.toLowerCase().includes(term)) found.push(index);
    });
    return found;
  }, [term, entries, editingIndex]);
  const total = matches?.length ?? entries.length;
  const pageCount = Math.ceil(total / PAGE_SIZE);
  const page = Math.max(0, Math.min(currentPage, pageCount - 1));
  const start = page * PAGE_SIZE;
  const visible = Array.from({ length: Math.min(PAGE_SIZE, total - start) }, (_, i) => {
    const index = matches?.[start + i] ?? start + i;
    return { index, entry: entries[index] };
  });
  return { visible, total, pageCount, page };
}
