import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  maxUsageDetailColumns,
  sharedColumnLimit,
  validUsageDetailColumns as valid,
} from '@/domain/config/usageDetailColumns';
import { apiClient } from '@/services/api/client';
import { configFieldsApi, supportsConfigFields } from '@/services/api/configFields';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import type { Config } from '@/types/config';

type Columns = readonly string[];
export type SaveIssue = 'conflict' | 'error' | 'changed' | 'reload_failed';
type SaveResult = 'saved' | SaveIssue;
type Auth = ReturnType<typeof useAuthStore.getState>;

const section = 'management-ui';
const field = 'usage-detail-columns';
const path = [section, field];
const localEvent = 'cpa:usage-detail-columns';

function selected(value: unknown) {
  return valid(value) && value.length ? value : undefined;
}

function same(a: Columns | undefined, b: Columns | undefined) {
  return a === b || (!!a && !!b && a.length === b.length && a.every((id, i) => id === b[i]));
}

function mode(config: Config | null) {
  if (!config) return 'loading';
  return config.raw?.['usage-detail-columns-supported'] === true && supportsConfigFields(config)
    ? 'shared'
    : 'local';
}

function preferences(config: Config | null) {
  const ui = config?.raw?.[section];
  return ui && typeof ui === 'object' && !Array.isArray(ui) ? (ui as Record<string, unknown>) : {};
}

function publish(columns: Columns | undefined) {
  const store = useConfigStore.getState();
  const ui = { ...preferences(store.config) };
  if (columns?.length) ui[field] = columns;
  else delete ui[field];
  // The store's raw-section fallback also invalidates older in-flight /config reads.
  store.updateConfigValue(section, ui);
}

function generation(auth: Auth) {
  return auth.isAuthenticated && auth.connectionStatus === 'connected' && !auth.serverIdMismatch
    ? auth.connectionGeneration
    : null;
}

// Keep the access path out of storage, and never include the management key.
function storageKey(server: string) {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < server.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(server.charCodeAt(i))) * 0x100000001b3n);
  }
  return `${localEvent}:${hash.toString(16)}`;
}

function readLocal(key: string) {
  const raw = localStorage.getItem(key);
  try {
    return raw ? selected(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

function saveLocal(key: string, baseline: Columns | undefined, next: Columns): SaveResult {
  try {
    const conflict = !same(baseline, readLocal(key));
    if (!conflict) {
      if (next.length) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    }
    // Native storage events only reach other documents.
    window.dispatchEvent(new Event(key));
    return conflict ? 'conflict' : 'saved';
  } catch {
    return 'error';
  }
}

// React can read a snapshot several times per render. Access storage only on
// subscription or when this server's preferences change.
function localSnapshot(key: string | undefined) {
  let value: Columns | undefined;
  const refresh = () => {
    if (!key) return;
    try {
      const next = readLocal(key);
      if (!same(value, next)) value = next;
    } catch {
      // Preserve the last readable selection if browser storage is unavailable.
    }
  };
  refresh();
  return {
    getSnapshot: () => value,
    subscribe(notify: () => void) {
      if (!key) return () => {};
      const sync = () => {
        refresh();
        notify();
      };
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === key) sync();
      };
      window.addEventListener('storage', onStorage);
      window.addEventListener(key, sync);
      sync();
      return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(key, sync);
      };
    },
  };
}

export function useColumnPreferences() {
  const login = useAuthStore(generation);
  const source = useConfigStore((s) => mode(s.config));
  const shared = source === 'shared';
  const limit = useConfigStore((s) =>
    shared
      ? sharedColumnLimit(s.config?.raw?.['usage-detail-columns-limit'])
      : maxUsageDetailColumns
  );
  const value = useConfigStore((s) => (shared ? preferences(s.config)[field] : undefined));
  const server = useAuthStore((s) =>
    source === 'local' && login !== null
      ? JSON.stringify([s.apiBase, s.managementAccessPath, s.serverId])
      : undefined
  );
  const session = useMemo(
    () => ({ login, source, limit, key: server ? storageKey(server) : undefined }),
    [login, source, server, limit]
  );
  const local = useMemo(() => localSnapshot(session.key), [session.key]);
  const stored = useSyncExternalStore(local.subscribe, local.getSnapshot);
  const baseline = useMemo(() => (shared ? selected(value) : stored), [shared, value, stored]);

  const active = useRef<{
    session: typeof session;
    controller: AbortController;
    busy: boolean;
  } | null>(null);
  const [pending, setPending] = useState<{ session: typeof session; columns?: Columns }>();
  const [failure, setFailure] = useState<{ session: typeof session; issue: SaveIssue }>();
  // A global refresh temporarily clears the configuration without logging out.
  const interrupted = pending && pending.session !== session && pending.session.login === login;
  const report = (issue?: SaveIssue) => {
    if (active.current?.session !== session) return;
    if (interrupted) setPending(undefined);
    setFailure(issue && { session, issue });
  };
  useLayoutEffect(() => {
    const controller = new AbortController();
    active.current = { session, controller, busy: false };
    return () => {
      active.current = null;
      controller.abort();
    };
  }, [session]);

  // A menu can retain this callback with its draft across configuration refreshes.
  const update = useCallback(
    async (columns: Columns | null): Promise<SaveResult> => {
      const owner = active.current;
      const current = () =>
        owner?.session === session &&
        !owner.controller.signal.aborted &&
        session.login !== null &&
        generation(useAuthStore.getState()) === session.login &&
        mode(useConfigStore.getState().config) === session.source;
      if (!owner || !current()) return 'changed';
      if (owner.busy || (columns !== null && (!valid(columns) || columns.length > session.limit)))
        return 'error';
      const next = columns && [...columns];
      const key = session.key;
      if (session.source !== 'shared' && (!key || !next)) return 'changed';
      const cached = () => selected(preferences(useConfigStore.getState().config)[field]);
      const unchanged = () => same(baseline, cached());
      if (!key && !unchanged()) return 'conflict';

      owner.busy = true;
      const selection = next?.length ? next : undefined;
      setPending({ session, columns: next ? selection : baseline });
      const signal = owner.controller.signal;
      const options = { connection: key ? undefined : apiClient.captureConnection(), signal };
      // Never retry a write against a new validator, even on an explicit retry.
      const reload = async (): Promise<SaveResult> => {
        try {
          const latest = await configFieldsApi.get<string[]>(path, options);
          if (!current()) return 'changed';
          if (latest.exists && !valid(latest.value)) return 'reload_failed';
          if (unchanged()) publish(selected(latest.value));
          return 'conflict';
        } catch {
          return current() ? 'reload_failed' : 'changed';
        }
      };
      try {
        if (!next) return await reload();
        if (key) {
          // Serialize the read/compare/write across tabs where Web Locks are available.
          const commit = () => (current() ? saveLocal(key, baseline, next) : 'changed');
          return navigator.locks
            ? await navigator.locks.request(key, { signal }, commit)
            : commit();
        }
        const before = await configFieldsApi.get<string[]>(path, options);
        if (!current()) return 'changed';
        if (!unchanged()) return 'conflict';
        if (before.exists && !valid(before.value)) return 'error';
        const latest = selected(before.value);
        if (!same(baseline, latest)) {
          publish(latest);
          return 'conflict';
        }
        await configFieldsApi.put(path, next, before, options);
        if (!current()) return 'changed';
        if (!unchanged()) return same(cached(), selection) ? 'saved' : 'conflict';
        publish(selection);
        return 'saved';
      } catch (error) {
        if (!current()) return 'changed';
        const status = (error as { status?: number } | null)?.status;
        if (key || (status !== 409 && status !== 412)) return 'error';
        return await reload();
      } finally {
        owner.busy = false;
        if (active.current === owner) setPending(undefined);
      }
    },
    [baseline, session]
  );

  const saving = pending?.session === session;
  const saved = saving ? pending.columns : baseline;
  const issue =
    failure?.session === session ? failure.issue : interrupted ? 'interrupted' : undefined;
  const configLoading = useConfigStore((s) => s.loading);
  return {
    saved,
    shared,
    limit,
    configMissing: source === 'loading',
    configLoading,
    refreshConfig: () => {
      if (login === null || login !== generation(useAuthStore.getState())) return;
      if (useConfigStore.getState().config !== null) return;
      void useConfigStore
        .getState()
        .fetchConfig(undefined, true)
        .catch(() => {});
    },
    saving,
    save: (columns: Columns) => update(columns),
    reload: () => update(null),
    scope: `${login}:${source}:${session.key ?? ''}`,
    notice: issue && (`detail_desk.columns_${issue}` as const),
    report,
  };
}
