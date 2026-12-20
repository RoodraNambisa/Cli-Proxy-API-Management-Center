import { useRef, useState } from 'react';
import {
  createPool,
  clonePool,
  containsMaskedSecret,
  type PoolEditorState,
  type PoolFocusTarget,
} from '@/components/proxyPools/poolView';
import { validProxyRegion } from '@/features/proxyIp/settings';
import { proxyPoolsApi } from '@/services/api';
import type { ProxyPool } from '@/types';
import { getErrorMessage, type PoolFeedback } from './usePoolSession';

type Draft = PoolEditorState & { initialTransfer: 'import' | null };

export function validatePool({ draft, original }: PoolEditorState) {
  const invalid = (key: string, target: PoolFocusTarget) => ({ key, target });
  if (!validProxyRegion(draft.region ?? {}))
    return invalid('proxy_ip.manual_invalid', { field: 'region' });
  const regionIndex = draft.entries.findIndex((entry) => !validProxyRegion(entry.region ?? {}));
  if (regionIndex !== -1)
    return invalid('proxy_ip.manual_invalid', { index: regionIndex, field: 'region' });
  if (!draft.name.trim()) return invalid('proxy_pools.validation_name', { field: 'name' });
  if (draft.entries.length === 0)
    return invalid('proxy_pools.validation_entries', { field: 'add' });
  const entryIds = new Set<string>();
  for (const [index, entry] of draft.entries.entries()) {
    const id = entry.id.trim().toLowerCase();
    const urlTemplate = entry['url-template'].trim();
    if (!id || !urlTemplate)
      return invalid('proxy_pools.validation_entry_required', {
        index,
        field: id ? 'url' : 'id',
      });
    if (entryIds.has(id))
      return invalid('proxy_pools.validation_entry_duplicate', { index, field: 'id' });
    entryIds.add(id);
    if (containsMaskedSecret(urlTemplate)) {
      const originalEntry = original?.entries.find((item) => item.id.trim().toLowerCase() === id);
      if (!originalEntry || originalEntry['url-template'].trim() !== urlTemplate)
        return invalid('proxy_pools.validation_masked_url', { index, field: 'url' });
    }
  }
  return null;
}

async function writePool(editor: PoolEditorState) {
  const draft: ProxyPool = {
    ...editor.draft,
    name: editor.draft.name.trim(),
    'placeholder-charset': editor.draft['placeholder-charset']?.trim() || undefined,
    entries: editor.draft.entries.map((entry) => ({
      id: entry.id.trim(),
      region: entry.region,
      'url-template': entry['url-template'].trim(),
      ports: entry.ports?.trim() || undefined,
    })),
  };
  if (editor.original) {
    const nextIds = new Set(draft.entries.map((entry) => entry.id.toLowerCase()));
    await proxyPoolsApi.updatePool(editor.original.name, {
      name: draft.name,
      region: draft.region,
      'placeholder-charset': draft['placeholder-charset'] ?? '',
      'check-interval-seconds': draft['check-interval-seconds'] ?? 0,
      'bind-attempts': draft['bind-attempts'] ?? 0,
      'spread-bindings': Boolean(draft['spread-bindings']),
      entries: draft.entries,
      'delete-entry-ids': editor.original.entries
        .filter((entry) => !nextIds.has(entry.id.toLowerCase()))
        .map((entry) => entry.id),
    });
  } else {
    await proxyPoolsApi.createPool(draft);
  }
}

export function usePoolEditor(
  isCurrentConnection: () => boolean,
  hasRuleDraft: () => boolean,
  loadAll: (reason: 'pool-change') => Promise<void>,
  { t, showNotification, showConfirmation }: PoolFeedback
) {
  const [editor, setEditor] = useState<Draft | null>(null);
  const [copyPool, setCopyPool] = useState<ProxyPool | null>(null);
  const [savingPool, setSavingPool] = useState(false);
  const focusProblem = useRef<(target: PoolFocusTarget) => void>(null);

  const openCreatePool = () =>
    setEditor({ original: null, draft: createPool(), initialTransfer: null });
  const openEditPool = (pool: ProxyPool, mode?: 'import') => {
    setEditor({ original: clonePool(pool), draft: clonePool(pool), initialTransfer: mode ?? null });
  };
  const updatePoolDraft = (patch: Partial<ProxyPool>) => {
    setEditor((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current
    );
  };

  const canChangePools = () => {
    if (!isCurrentConnection()) return false;
    if (!hasRuleDraft()) return true;
    showNotification(t('proxy_pools.save_rules_before_pool_change'), 'warning');
    return false;
  };

  const savePool = async () => {
    if (!editor || savingPool || !canChangePools()) return;
    const issue = validatePool(editor);
    if (issue) {
      focusProblem.current?.(issue.target);
      showNotification(t(issue.key), 'error');
      return;
    }
    setSavingPool(true);
    try {
      await writePool(editor);
      if (!isCurrentConnection()) return;
      setEditor(null);
      showNotification(t('proxy_pools.pool_saved'), 'success');
      await loadAll('pool-change');
    } catch (saveError) {
      if (!isCurrentConnection()) return;
      showNotification(
        `${t('proxy_pools.pool_save_failed')}: ${getErrorMessage(saveError)}`,
        'error'
      );
    } finally {
      setSavingPool(false);
    }
  };

  const deletePool = (pool: ProxyPool) => {
    if (!canChangePools()) return;
    showConfirmation({
      title: t('proxy_pools.delete_pool_title'),
      message: t('proxy_pools.delete_pool_message', { name: pool.name }),
      confirmText: t('common.delete'),
      variant: 'danger',
      onConfirm: async () => {
        if (!canChangePools()) return;
        try {
          await proxyPoolsApi.deletePool(pool.name);
          if (!isCurrentConnection()) return;
          showNotification(t('proxy_pools.pool_deleted'), 'success');
          await loadAll('pool-change');
        } catch (deleteError) {
          if (!isCurrentConnection()) return;
          showNotification(
            `${t('proxy_pools.pool_delete_failed')}: ${getErrorMessage(deleteError)}`,
            'error'
          );
        }
      },
    });
  };

  return {
    openCreatePool,
    actions: {
      onDelete: deletePool,
      onEdit: openEditPool,
      onCopy: (pool: ProxyPool) => setCopyPool(clonePool(pool)),
    },
    dialogs: {
      editor,
      copyPool,
      focusProblem,
      savingPool,
      updatePoolDraft,
      savePool,
      closeEditor: () => {
        if (!savingPool) setEditor(null);
      },
      closeCopy: () => setCopyPool(null),
    },
  };
}

export type PoolDialogs = ReturnType<typeof usePoolEditor>['dialogs'];
