import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiClient } from '@/services/api/client';
import { createBoardApi } from '@/services/api/routing';
import { bindingNumber } from './bindings';
import { maxBatch, type Binding, type Query } from '@/domain/routing/types';
import { useBoardQuery } from './useBoardQuery';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores/useStartupStatusStore';
import { useRoutingSnapshot } from './useRoutingSnapshot';
import { useRoutingEdits, useRoutingShortcuts } from './useRoutingEdits';
import { useRoutingDialogs, useRoutingInteractions } from './useRoutingInteractions';

function useBoardConnection(generation: number) {
  const config = useConfigStore((s) => s.config);
  const configFailure = useConfigStore((s) => s.error);
  const fields = config?.raw?.['config-fields-supported'] === true;
  const available = config?.raw?.['routing-board-supported'] === true;
  const blocked = startupMutationsBlocked(useStartupStatusStore((s) => s.snapshot));
  const [api] = useState(() => createBoardApi(apiClient.captureConnection()));
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const mismatch = useInlineServerMismatch();
  const connected = useAuthStore((s) => s.connectionStatus === 'connected') && !mismatch;
  const sameBoard = () =>
    alive.current && generation === useAuthStore.getState().connectionGeneration;
  const current = () =>
    sameBoard() &&
    !useAuthStore.getState().serverIdMismatch &&
    useAuthStore.getState().connectionStatus === 'connected';
  return {
    api,
    fields,
    available,
    blocked,
    mismatch,
    connected,
    current,
    sameBoard,
    configLoaded: !!config,
    configFailure,
  };
}

export function useRoutingBoard(generation: number) {
  const { t } = useTranslation();
  const notify = useNotificationStore((s) => s.showNotification);
  const {
    api,
    fields,
    available,
    blocked,
    mismatch,
    connected,
    current,
    sameBoard,
    configLoaded,
    configFailure,
  } = useBoardConnection(generation);
  const { raw, query, filters, request, change, setFilters, typing, invalid, search } =
    useBoardQuery();

  const dialogs = useRoutingDialogs(connected);
  const { dialog, close, rememberHistoryFocus } = dialogs;
  const onLimit = useCallback(
    () => notify(t('route_board.maximum', { count: maxBatch }), 'warning'),
    [notify, t]
  );
  const edits = useRoutingEdits({ search, setFilters, close, rememberHistoryFocus, onLimit });
  const { history, failed, setFailed, clearSelection, recordSave } = edits;
  const pendingEdits = history.current;
  const edited = pendingEdits.size;
  const [writing, setWriting] = useState(false);
  const saving = writing && connected;
  // While reviewing, only compare the remaining edits. Load the paged board
  // once the review closes, or when a write requires an explicit recovery.
  const reviewing = dialog?.type === 'review' && !failed;
  const { view, pending, refresh, error, stale, page, identity, expandedIndexes } =
    useRoutingSnapshot(
      api,
      query,
      pendingEdits,
      request,
      typing || invalid || !available || blocked || !connected || reviewing
    );
  const waiting = pending || (typing && !invalid);
  const outdated = stale || raw !== query || invalid || !connected || blocked;
  const problem =
    !connected && (view || mismatch)
      ? writing || failed === 'uncertain_save'
        ? 'uncertain_save'
        : 'instance'
      : invalid
        ? 'query'
        : blocked
          ? 'starting'
          : !configLoaded && configFailure
            ? 'network'
            : configLoaded && !available
              ? 'upgrade'
              : (error ?? failed);
  const disabled = saving || !available || !connected || !!error || invalid || blocked || waiting;
  useRoutingShortcuts(edits, !!dialog || saving);
  const interactions = useRoutingInteractions(identity, disabled, dialogs, edits);

  const changeConditions = useCallback(
    (update: Partial<Query>, defer = false) => {
      change(update, defer);
      clearSelection();
    },
    [change, clearSelection]
  );

  // Keep the display name out of the query sent to diagnostics and comparison.
  const [bindingName, setBindingName] = useState('');
  const bindingLabel = raw.binding
    ? [bindingName, bindingNumber(t, raw.binding)].filter(Boolean).join(' · ')
    : '';
  const chooseBinding = (binding: Binding, name: string) => {
    setBindingName(name);
    changeConditions({
      provider: binding.provider === 'mixed' ? '' : binding.provider,
      model: binding.model || raw.model,
      binding: binding.session_id,
    });
    close();
  };

  const reloadConfig = () => {
    if (!current()) return;
    const store = useConfigStore.getState();
    store.clearCache('routing/strategy');
    void store.fetchConfig(undefined, true).catch(() => {
      if (current()) notify(t('route_board.reload_config'), 'warning');
    });
  };
  const save = async (tag: string) => {
    if (disabled || !edited || !current() || !tag) return;
    setWriting(true);
    setFailed(undefined);
    const {
      saved,
      error: writeError,
      failures,
      restartRequired,
    } = await api.save(pendingEdits, tag, current);
    if (!sameBoard()) return;
    setWriting(false);
    // A paused instance is still mounted. Release the dialog but never merge
    // late results (including partial successes) into this or a new login.
    if (!current() || writeError === 'instance') {
      setFailed('uncertain_save');
      return;
    }
    recordSave(saved, failures);
    if (saved.length) {
      if (saved.some((id) => pendingEdits.get(id)?.before.kind === 'api')) reloadConfig();
      notify(
        t(restartRequired ? 'route_board.restart' : 'route_board.saved', { count: saved.length }),
        restartRequired ? 'info' : 'success'
      );
    }
    setFailed(writeError);
    if (!writeError || saved.length) close();
    refresh();
  };

  const strategySaved = (restart: boolean) => {
    if (!current()) return;
    close();
    clearSelection();
    refresh();
    reloadConfig();
    notify(
      t(restart ? 'route_board.restart' : 'route_board.strategy_saved'),
      restart ? 'info' : 'success'
    );
  };

  const retry = () => {
    setFailed(undefined);
    refresh();
  };
  useHeaderRefresh(refresh, connected && !saving && !reviewing);
  const explain = !!raw.key_id || !!raw.model.trim() || raw.websocket || !!raw.binding;
  return {
    api,
    dialogs,
    edits,
    interactions,
    view,
    page: typing || invalid ? undefined : page,
    expandedIndexes,
    raw,
    query,
    filters,
    setFilters,
    bindingLabel,
    chooseBinding,
    changeConditions,
    save,
    strategySaved,
    retry,
    redirect: configLoaded && !available && !edited,
    status: {
      connected,
      fields,
      waiting,
      saving,
      outdated,
      problem,
      disabled,
      explain,
      refreshDisabled: waiting || saving || !connected || invalid || blocked,
      retryDisabled: invalid || blocked || waiting,
    },
  };
}
