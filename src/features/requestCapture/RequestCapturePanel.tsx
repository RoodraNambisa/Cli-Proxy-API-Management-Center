import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useInRouterContext, useLocation } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/Button';
import { IconRefreshCw } from '@/components/ui/icons';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore } from '@/stores';
import { createCaptureApi, type CaptureApi } from './api';
import { useCapture } from './useCapture';
import { CaptureForm, Scope } from './CaptureForm';
import { Records } from './Records';
import { useCaptureOptions, type CaptureOptions } from './options';
import { prefill, type FormValues, type Prefill } from '@/domain/requestCapture/settings';
import { bytes, time, useMessages } from './messages';
import type { Command, Query, Session } from '@/domain/requestCapture/types';
import styles from './Capture.module.scss';

function subscribe(notify: () => void) {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
}

export function RequestCapturePanel({ active }: { active: boolean }) {
  const scope = useAuthStore(
    useShallow((state) => ({
      generation: state.connectionGeneration,
      base: state.apiBase,
      path: state.managementAccessPath,
      managementKey: state.managementKey,
      authenticated: state.isAuthenticated,
      status: state.connectionStatus,
      mismatch: state.serverIdMismatch,
    }))
  );
  const restricted = useConfigStore((state) => state.config?.runtimeRole === 'sentinel-solver');
  const t = useMessages();
  const visible = useSyncExternalStore(subscribe, () => !document.hidden);
  const [binding, setBinding] = useState({ scope, revision: 0 });
  // A numeric key also covers changes to a connection before the login generation advances.
  if (scope !== binding.scope) setBinding({ scope, revision: binding.revision + 1 });
  if (restricted || !scope.authenticated || scope.status !== 'connected' || scope.mismatch) {
    return active ? <p role="status">{t(restricted ? 'denied' : 'disconnected')}</p> : null;
  }
  return <BoundPanel key={binding.revision} active={active && visible} />;
}

function BoundPanel({ active }: { active: boolean }) {
  const [binding] = useState(() => {
    const connection = apiClient.captureConnection();
    try {
      const signal = apiClient.streamSignal(connection);
      return { api: createCaptureApi(connection, signal), signal };
    } catch {
      // The transport may have been retired before the auth store updated.
      return null;
    }
  });
  const [retired, setRetired] = useState(false);
  const routed = useInRouterContext();
  const t = useMessages();
  useLayoutEffect(() => {
    if (!binding) return;
    const { api, signal } = binding;
    const retire = () => {
      api.forget();
      setRetired(true);
    };
    signal?.addEventListener('abort', retire, { once: true });
    return () => {
      signal?.removeEventListener('abort', retire);
      if (!signal) api.forget();
    };
  }, [binding]);
  if (!binding || retired || binding.signal?.aborted)
    return active ? <p role="alert">{t('changed')}</p> : null;
  const { api } = binding;
  if (routed) return <RoutedWorkspace api={api} active={active} />;
  return (
    <Workspace
      api={api}
      active={active}
      seed={prefill(window.location.hash.split('?')[1] ?? window.location.search)}
    />
  );
}

type Bound = { api: CaptureApi; active: boolean };

function RoutedWorkspace({ api, active }: Bound) {
  const { search } = useLocation();
  const incoming = prefill(search || window.location.search);
  const [source, setSource] = useState({ seed: incoming, revision: 0 });
  const { seed, revision } = source;
  // Tab navigation drops the URL filters. Only a different, explicit deep link
  // replaces the draft, including its original scope and historical query.
  if (
    (incoming.model || incoming.authIndex || incoming.requestId) &&
    (incoming.model !== seed.model ||
      incoming.authIndex !== seed.authIndex ||
      incoming.requestId !== seed.requestId)
  ) {
    setSource({ seed: incoming, revision: revision + 1 });
  }
  return <Workspace key={revision} active={active} api={api} seed={seed} />;
}

// Keep the local draft, query and public options across visibility changes. All readers,
// selected records and workers are unmounted until ownership is revalidated.
function Workspace({ api, active, seed }: Bound & { seed: Prefill }) {
  const [query, setQuery] = useState<Query>({
    offset: 0,
    failed: false,
    requestId: seed.requestId,
  });
  const [draft, setDraft] = useState<FormValues>();
  const options = useCaptureOptions(api, active);
  if (!active) return null;
  return (
    <ActivePanel
      api={api}
      options={options}
      seed={seed}
      query={query}
      setQuery={setQuery}
      draft={draft}
      setDraft={setDraft}
    />
  );
}

function ActivePanel({
  api,
  options,
  seed,
  query,
  setQuery,
  draft,
  setDraft,
}: {
  api: CaptureApi;
  options: CaptureOptions;
  seed: Prefill;
  query: Query;
  setQuery: (value: Query) => void;
  draft?: FormValues;
  setDraft: (value?: FormValues) => void;
}) {
  const t = useMessages();
  const { current, page, busy, problem, execute, changeQuery, invalidate, refresh } = useCapture(
    api,
    query,
    setQuery,
    setDraft
  );
  const session = current?.allowed ? current.session : null;
  return (
    <section className={styles.panel} aria-label={t('capture')}>
      <div className={styles.bar}>
        <div className={styles.line}>
          <strong className={session?.running ? styles.running : styles.idle}>
            {session
              ? t(session.running ? 'running' : 'stopped')
              : t(current ? (current.allowed ? 'idle' : 'disabled') : (problem ?? 'loading'))}
          </strong>
          {current?.instance_id && (
            <small title={current.instance_id}>
              {t('instance')} {current.instance_id.slice(0, 8)}
            </small>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('refresh')}
            title={t('refresh')}
            onClick={refresh}
            disabled={!!busy}
          >
            <IconRefreshCw size={15} />
          </Button>
        </div>
        {session && (
          <Actions
            key={session.id + String(session.owned)}
            session={session}
            busy={!!busy}
            execute={execute}
          />
        )}
      </div>
      {problem && current && (
        <div className={styles.warning} role="alert">
          {t(problem)}
        </div>
      )}
      {current?.allowed && !session && (
        <CaptureForm
          api={api}
          options={options}
          limits={current.limits}
          seed={{ ...seed, requestId: query.requestId }}
          draft={draft}
          setDraft={setDraft}
          busy={!!busy}
          start={execute}
        />
      )}
      {session && (
        <>
          <SessionStatus session={session} api={api} options={options} />
          {session.owned && (!busy || busy === 'stop') ? (
            <Records
              key={session.id}
              api={api}
              session={session}
              options={options}
              page={page}
              query={query}
              onQuery={changeQuery}
              invalidate={invalidate}
              problem={problem}
            />
          ) : (
            !session.owned && <p className={styles.hint}>{t('other')}</p>
          )}
        </>
      )}
    </section>
  );
}

function Actions({
  session,
  busy,
  execute,
}: {
  session: Session;
  busy: boolean;
  execute: (command: Command) => void;
}) {
  const t = useMessages();
  const [confirm, setConfirm] = useState<'clear' | 'destroy'>();
  const apply = (command: Command) => {
    setConfirm(undefined);
    execute(command);
  };
  return (
    <div className={styles.line}>
      {confirm ? (
        <>
          <span className={styles.danger} role="alert">
            {t(
              !session.owned
                ? 'confirmOther'
                : confirm === 'clear'
                  ? 'confirmClear'
                  : 'confirmDestroy'
            )}{' '}
            {session.active + session.completed} · {bytes(session.retained_bytes)}
          </span>
          <Button size="sm" variant="secondary" onClick={() => setConfirm(undefined)}>
            {t('cancel')}
          </Button>
          <Button size="sm" variant="danger" disabled={busy} onClick={() => apply(confirm)}>
            {t('confirmDelete')}
          </Button>
        </>
      ) : (
        <>
          {session.owned && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirm('clear')}
            >
              {t('clear')}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setConfirm('destroy')}
          >
            {t(session.running ? 'destroy' : 'discard')}
          </Button>
        </>
      )}
      {session.owned && session.running && (
        <Button size="sm" className={styles.primary} disabled={busy} onClick={() => apply('stop')}>
          {t('stop')}
        </Button>
      )}
    </div>
  );
}

function SessionStatus({
  session,
  api,
  options,
}: {
  session: Session;
  api: CaptureApi;
  options: CaptureOptions;
}) {
  const settings = session.owned ? api.settings() : undefined;
  const t = useMessages();
  const [expanded, setExpanded] = useState(false);
  const startDay = new Date(session.started_at).toDateString();
  const withDate = [session.expires_at, session.stopped_at].some(
    (value) => value && new Date(value).toDateString() !== startDay
  );
  const stamp = (value: string) => (
    <time dateTime={value} title={value}>
      {time(value, withDate)}
    </time>
  );
  return (
    <div className={styles.status}>
      <div className={styles.bar}>
        <div className={styles.line}>
          <span>{t(session.mode)}</span>
          {session.running && (
            <span>
              {t('expires')} {stamp(session.expires_at)}
            </span>
          )}
          {session.active > 0 && (
            <span>
              {t('active')} {session.active}
            </span>
          )}
          <span>
            {t('completed')} {session.completed} / {session.records}
          </span>
          {(session.dropped > 0 || session.truncated > 0) && (
            <span className={styles.danger}>
              {t('dropped')} {session.dropped} · {t('truncated')} {session.truncated}
            </span>
          )}
          <span>
            {bytes(session.retained_bytes)} / {bytes(session.memory_mib * 1024 * 1024)}
          </span>
        </div>
        <button
          type="button"
          className={styles.scopeButton}
          aria-expanded={expanded}
          onClick={() => {
            if (!expanded && settings) options.loadSessionKeys();
            setExpanded(!expanded);
          }}
        >
          {t('scopeDetail')}
        </button>
      </div>
      {expanded && (
        <>
          {settings && <Scope api={api} value={settings} options={options} />}
          <small>
            {t('started')} {stamp(session.started_at)}
            {session.stopped_at && (
              <>
                {' '}
                · {t('stopped')} {stamp(session.stopped_at)}
              </>
            )}{' '}
            · {t('retention_seconds')} {session.retention_seconds}
          </small>
          <small>
            {t('record_kib')} {session.max_record_kib || t('sharedBudget')} · {t('in_flight')}{' '}
            {session.max_in_flight || t('sharedBudget')}
          </small>
          {session.owned && <small>{t('lifetime')}</small>}
        </>
      )}
    </div>
  );
}
