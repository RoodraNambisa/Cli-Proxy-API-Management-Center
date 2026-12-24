import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from 'react';
import type { PanelReloadIntent } from '@/components/config/panelHandle';
import { useTranslation } from 'react-i18next';
import { apiClient, type ApiClientConnectionSnapshot } from '@/services/api/client';
import { isCurrentManagementConnection } from '@/services/api/connection';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { useNotificationStore } from '@/stores';
import { getChatGptWebErrorMessage } from '@/utils/chatgptWeb';

export type PanelAdapter<Snapshot, Draft, Config> = {
  section: 'login_proxy' | 'usage_cache' | 'import' | 'sentinel';
  equal?: (a: Draft, b: Draft) => boolean;
  initial: Draft;
  project: (snapshot: Snapshot) => Draft;
  read: (connection: ApiClientConnectionSnapshot, signal: AbortSignal) => Promise<Snapshot>;
  write: (
    snapshot: Snapshot,
    config: Config,
    ...version: [ConfigWriteVersion?]
  ) => Promise<unknown>;
  afterWrite: (snapshot: Snapshot, config: Config) => Snapshot;
  unsupported?: (error: unknown) => boolean;
  discardOnSwitch?: boolean;
  notifySaved?: boolean;
};

type Options = {
  active: boolean;
  disabled: boolean;
  connectionGenerationKey?: string;
  pollMs?: number;
};
type Owner = { connection: ApiClientConnectionSnapshot; key: string };
type Lifetime = { owner: Owner; started: boolean; reading?: AbortController; writing: boolean };
type ReadOptions<D> = {
  notify?: boolean;
  background?: boolean;
  afterSave?: boolean;
  replace?: D;
};
type State<S, D> = {
  owner: Owner;
  snapshot: S | null;
  baseline: D | null;
  draft: D;
  loading: boolean;
  saving: boolean;
  loadError: string;
  unsupported: boolean;
  connectionConflict: boolean;
  serverConfigConflict: boolean;
};

function initialState<S, D>(owner: Owner, draft: D, connectionConflict = false): State<S, D> {
  return {
    owner,
    snapshot: null,
    baseline: null,
    draft,
    loading: false,
    saving: false,
    loadError: '',
    unsupported: false,
    connectionConflict,
    serverConfigConflict: false,
  };
}

// Only the editable fields determine conflicts. Polling can freely update
// runtime counters and filesystem information while a draft is open.
function fieldsEqual<D extends object>(a: D, b: D) {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof D)[];
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}

type Compare<D> = (left: D, right: D) => boolean;

function dirtyDraft<S, D extends object>(state: State<S, D>, equal: Compare<D>) {
  return (
    state.connectionConflict ||
    state.serverConfigConflict ||
    (state.baseline !== null && !equal(state.draft, state.baseline))
  );
}

function received<S, D extends object>(
  state: State<S, D>,
  snapshot: S,
  next: D,
  replaceDraft: boolean,
  equal: Compare<D>
) {
  const keep = !replaceDraft && dirtyDraft(state, equal);
  const changed = keep && state.baseline !== null && !equal(state.baseline, next);
  return {
    ...state,
    snapshot,
    baseline: next,
    draft: keep ? state.draft : next,
    loadError: '',
    unsupported: false,
    serverConfigConflict: keep && (state.serverConfigConflict || changed),
    connectionConflict: keep && state.connectionConflict,
  };
}

export function usePanelDraft<S extends object, D extends object, C extends object>(
  adapter: PanelAdapter<S, D, C>,
  { active, disabled, connectionGenerationKey = '', pollMs }: Options
) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const owner = useMemo(
    () => ({ key: connectionGenerationKey, connection: apiClient.captureConnection() }),
    [connectionGenerationKey]
  );
  const lifetime = useRef<Lifetime | null>(null);
  const [state, setState] = useState(() => initialState<S, D>(owner, adapter.initial));
  const equal = adapter.equal ?? fieldsEqual;
  const dirty = dirtyDraft(state, equal);
  if (state.owner !== owner) {
    const keep = dirty && !adapter.discardOnSwitch;
    setState(initialState(owner, keep ? state.draft : adapter.initial, keep));
  }
  useLayoutEffect(() => {
    const session: Lifetime = { owner, started: false, writing: false };
    lifetime.current = session;
    return () => {
      lifetime.current = null;
      session.reading?.abort();
    };
  }, [owner]);

  const update = useCallback(
    (apply: (previous: State<S, D>) => State<S, D>) => {
      setState((prev) => (prev.owner === owner ? apply(prev) : prev));
    },
    [owner]
  );
  const setDraft = useCallback(
    (action: SetStateAction<D>) => {
      update((prev) => ({
        ...prev,
        draft: typeof action === 'function' ? action(prev.draft) : action,
      }));
    },
    [update]
  );
  const reset = useCallback(() => {
    update((prev) =>
      prev.snapshot && prev.baseline
        ? { ...prev, draft: prev.baseline, connectionConflict: false, serverConfigConflict: false }
        : prev
    );
  }, [update]);

  const load = useCallback(
    async (options: ReadOptions<D> = {}) => {
      const session = lifetime.current;
      if (!session || session.owner !== owner || disabled) return null;
      if (session.writing && !options.afterSave) return null;
      if (!isCurrentManagementConnection(owner.connection)) return null;
      if (options.background && session.reading) return null;
      session.started = true;
      session.reading?.abort();
      const controller = new AbortController();
      session.reading = controller;
      const current = () => lifetime.current === session && session.reading === controller;
      if (!options.background) update((prev) => ({ ...prev, loading: true }));
      try {
        const snapshot = await adapter.read(owner.connection, controller.signal);
        if (!current() || !isCurrentManagementConnection(owner.connection)) return null;
        // Normalize before entering React's state updater so bad responses
        // follow the same error handling path as a failed read.
        const baseline = adapter.project(snapshot);
        // Discard applies only to the exact draft present at confirmation.
        update((prev) => received(prev, snapshot, baseline, prev.draft === options.replace, equal));
        return snapshot;
      } catch (error) {
        if (!current() || !isCurrentManagementConnection(owner.connection)) return null;
        const unsupported = adapter.unsupported?.(error) ?? false;
        const message = unsupported ? '' : getChatGptWebErrorMessage(error, t);
        update((prev) => ({ ...prev, unsupported, loadError: message }));
        if (options.notify !== false && !unsupported)
          notify(t('chatgpt_web.' + adapter.section + '.load_failed') + ': ' + message, 'error');
        return null;
      } finally {
        if (current()) {
          session.reading = undefined;
          if (!options.background) update((prev) => ({ ...prev, loading: false }));
        }
      }
    },
    [adapter, disabled, equal, notify, owner, t, update]
  );

  useEffect(() => {
    const session = lifetime.current;
    if (!active || disabled || !session) return;
    // Commit a single initial read even if Strict Mode immediately remounts.
    let activeEffect = true;
    queueMicrotask(() => {
      if (activeEffect && session === lifetime.current && !session.started) void load();
    });
    const timer = pollMs
      ? window.setInterval(() => void load({ background: true, notify: false }), pollMs)
      : undefined;
    return () => {
      activeEffect = false;
      window.clearInterval(timer);
    };
  }, [active, disabled, load, pollMs]);

  const reload = useCallback(
    async (intent: PanelReloadIntent = 'preserve') => {
      if (active || lifetime.current?.started)
        await load({ notify: false, replace: intent === 'discard' ? state.draft : undefined });
    },
    [active, load, state.draft]
  );

  const save = useCallback(
    async (config: C | null, ...version: [ConfigWriteVersion?]) => {
      const session = lifetime.current;
      if (!session || session.owner !== owner || disabled || session.writing) return false;
      if (!isCurrentManagementConnection(owner.connection)) return false;
      if (!dirty) return true;
      const { snapshot, connectionConflict, serverConfigConflict, unsupported } = state;
      if (
        !snapshot ||
        !config ||
        connectionConflict ||
        serverConfigConflict ||
        unsupported ||
        state.loading
      )
        return false;
      session.writing = true;
      session.reading?.abort();
      session.reading = undefined;
      update((prev) => ({ ...prev, saving: true }));
      try {
        await adapter.write(snapshot, config, ...version);
        if (session !== lifetime.current || !isCurrentManagementConnection(owner.connection))
          return false;
        const result = await load({ notify: false, afterSave: true, replace: state.draft });
        if (session !== lifetime.current || !isCurrentManagementConnection(owner.connection))
          return false;
        if (!result) {
          const fallback = adapter.afterWrite(snapshot, config);
          const baseline = adapter.project(fallback);
          update((prev) => received(prev, fallback, baseline, prev.draft === state.draft, equal));
          notify(t('chatgpt_web.' + adapter.section + '.saved_refresh_failed'), 'warning');
        } else if (adapter.notifySaved)
          notify(t('chatgpt_web.' + adapter.section + '.save_success'), 'success');
        return true;
      } catch (error) {
        if (session === lifetime.current && isCurrentManagementConnection(owner.connection))
          notify(
            t('chatgpt_web.' + adapter.section + '.save_failed') +
              ': ' +
              getChatGptWebErrorMessage(error, t),
            'error'
          );
        return false;
      } finally {
        if (session === lifetime.current) {
          session.writing = false;
          update((prev) => ({ ...prev, saving: false }));
        }
      }
    },
    [adapter, dirty, disabled, equal, load, notify, owner, state, t, update]
  );
  const {
    snapshot,
    draft,
    loading,
    saving,
    loadError,
    unsupported,
    connectionConflict,
    serverConfigConflict,
  } = state;
  return {
    snapshot,
    draft,
    loading,
    saving,
    loadError,
    unsupported,
    connectionConflict,
    serverConfigConflict,
    dirty,
    setDraft,
    reset,
    save,
    reload,
    refresh: () => void load(),
  };
}
