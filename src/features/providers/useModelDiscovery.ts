import { useEffect, useRef, useState } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';
import { useDiscoveredModelSelection } from './useDiscoveredModelSelection';
import {
  discoverModels,
  discoveryError,
  discoverySource,
  sameDiscoverySource,
  type DiscoveryInput,
  type DiscoveryProvider,
  type ModelSource,
} from './modelDiscovery';

function start(source: ModelSource | null, open: boolean) {
  return { source, open, request: open && source?.auto ? { source } : null, error: '' };
}
function run(source: ModelSource) {
  const controller = new AbortController();
  const connection = apiClient.captureConnection();
  const promise = discoverModels(source, { connection, signal: controller.signal });
  return { controller, promise };
}

type Pending = ReturnType<typeof run> & { request: { source: ModelSource }; active: boolean };

export function useModelDiscovery(
  provider: DiscoveryProvider,
  form: DiscoveryInput,
  open: boolean
) {
  const generation = useAuthStore((state) => state.connectionGeneration);
  const [owner] = useState(generation);
  const current = owner === generation;
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const visible = active && open && current;
  const next =
    visible || (provider === 'codex' && current) ? discoverySource(provider, form) : null;
  const [state, setState] = useState(() => start(next, visible));
  const {
    models,
    setModels,
    search,
    setSearch,
    selected,
    filteredModels,
    allVisibleSelected,
    toggleSelection,
    handleSelectVisible,
    handleClearSelection,
  } = useDiscoveredModelSelection();
  const { source, request } = state;
  const sourceChanged = !sameDiscoverySource(source, next);
  if (sourceChanged || visible !== state.open) {
    setState(start(next, visible));
    // Codex keeps completed results as suggestions after the dialog closes.
    if (sourceChanged || visible) setModels([]);
    setSearch('');
    handleClearSelection();
  }

  const pending = useRef<Pending | null>(null);
  useEffect(() => {
    if (!request || owner !== useAuthStore.getState().connectionGeneration) return;
    // Strict Mode may immediately renew a subscription. Share only the exact
    // request of this mounted picker, never another editor or connection.
    if (pending.current?.request !== request) {
      pending.current?.controller.abort();
      pending.current = { request, active: true, ...run(request.source) };
    }
    const task = pending.current;
    task.active = true;
    let subscribed = true;
    const finish = (list: typeof models, error: string) => {
      if (
        !subscribed ||
        task.controller.signal.aborted ||
        owner !== useAuthStore.getState().connectionGeneration
      )
        return;
      setModels(list);
      setState((previous) =>
        previous.request === request ? { ...previous, request: null, error } : previous
      );
    };
    void task.promise.then(
      (list) => finish(list, ''),
      (err) => finish([], discoveryError(request.source, err))
    );
    return () => {
      subscribed = false;
      task.active = false;
      queueMicrotask(() => {
        if (!task.active) {
          task.controller.abort();
          if (pending.current === task) pending.current = null;
        }
      });
    };
  }, [owner, request, setModels]);

  const refresh = () => {
    if (!visible || !source?.endpoint || request) return;
    setState({ source, open: true, request: { source }, error: '' });
  };

  return {
    models: current ? models : [],
    selected,
    search,
    setSearch,
    allVisibleSelected,
    filtered: current ? filteredModels : [],
    toggle: toggleSelection,
    selectVisible: handleSelectVisible,
    clear: handleClearSelection,
    endpoint: source?.endpoint ?? '',
    fetching: Boolean(request),
    error: state.error,
    refresh,
  };
}

export type ModelDiscovery = ReturnType<typeof useModelDiscovery>;
