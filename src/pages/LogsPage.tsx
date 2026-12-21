import { lazy, Suspense, useCallback, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { Button } from '@/components/ui/Button';
import { IconSlidersHorizontal } from '@/components/ui/icons';
import { LogPruneDialog } from '@/features/logViewer/LogPruneDialog';
import { RequestLogs } from '@/features/logViewer/RequestLogs';
import { RuntimeLogs } from '@/features/logViewer/RuntimeLogs';
import { probeLogs, useLogResource } from '@/features/logViewer/logData';
import { useLogMessages } from '@/features/logViewer/logMessages';
import { validRequestId } from '@/domain/requestCapture/settings';
import { RequestCapturePanel } from '@/features/requestCapture/RequestCapturePanel';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import type { LogPruneKind } from '@/services/api/logs';
import { useAuthStore, useConfigStore } from '@/stores';
import styles from '@/styles/views/LogsPage.module.scss';

const LogSettingsDrawer = lazy(() => import('@/features/logViewer/LogSettingsDrawer'));

const tabs = ['run', 'capture', 'files'] as const;
type Tab = (typeof tabs)[number];

function subscribeToVisibility(callback: () => void) {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
}

// Only the source preference is persistent. Keep the management path out of storage.
function preferenceId(service: string) {
  let hash = 2166136261;
  for (let i = 0; i < service.length; i++) hash = Math.imul(hash ^ service.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

export function LogsPage() {
  const scope = useAuthStore(
    useShallow((state) => ({
      apiBase: state.apiBase,
      path: state.managementAccessPath,
      key: state.managementKey,
      generation: state.connectionGeneration,
      server: state.serverId,
      connected: state.connectionStatus === 'connected' && !state.serverIdMismatch,
    }))
  );
  const [session, setSession] = useState({ scope, revision: 0 });
  if (session.scope !== scope) setSession({ scope, revision: session.revision + 1 });
  const { apiBase, path, connected } = scope;
  const detail = useConfigStore(
    (state) => state.config?.remoteManagement?.diagnostics?.detailLevel
  );
  const service = preferenceId(JSON.stringify([apiBase, path]));
  const location = useLocation();
  const destination = new URLSearchParams(location.search);
  // Bind an internal deep link to its first authenticated connection. A history
  // entry may be revisited after switching server, even within the same tab.
  if (connected && ['request_id', 'model', 'auth_index'].some((k) => destination.has(k))) {
    const stamp = JSON.stringify([service, scope.generation, scope.server]);
    const saved = (location.state as { logScope?: string } | null)?.logScope;
    if (!saved)
      return (
        <Navigate
          replace
          to={{ pathname: location.pathname, search: location.search }}
          state={{ ...location.state, logScope: stamp }}
        />
      );
    if (saved !== stamp) return <Navigate replace to="/logs" />;
  }
  // Reset the in-memory workspace on login or instance changes, never on a tab change.
  return (
    <LogsWorkspace key={session.revision} service={service} connected={connected} detail={detail} />
  );
}

function LogsWorkspace({
  service,
  connected,
  detail,
}: {
  service: string;
  connected: boolean;
  detail?: string;
}) {
  const { t } = useTranslation();
  const m = useLogMessages();
  const [settingsTrigger, setSettingsTrigger] = useState<HTMLButtonElement | null>(null);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab');
  const id = params.get('request_id')?.trim() ?? '';
  const requestId = validRequestId(id) && id !== useAuthStore.getState().managementKey ? id : '';
  const activeTab: Tab =
    tab === 'capture'
      ? 'capture'
      : tab === 'files' || tab === 'errors' || (!tab && requestId)
        ? 'files'
        : 'run';
  const switchTab = useCallback(
    (next: Tab, request?: string) => {
      const value = new URLSearchParams({ tab: next });
      if (request && validRequestId(request)) value.set('request_id', request);
      setParams(value, { preventScrollReset: true });
    },
    [setParams]
  );
  const findFiles = useCallback((request: string) => switchTab('files', request), [switchTab]);

  const current = (usePageTransitionLayer()?.isCurrentLayer ?? true) && connected;
  if (settingsTrigger && !current) setSettingsTrigger(null);
  const visible = useSyncExternalStore(subscribeToVisibility, () => !document.hidden);
  const active = current && visible;
  const probe = useLogResource(
    active && activeTab !== 'capture',
    probeLogs,
    activeTab === 'files' ? 1 : 0
  );
  const status = probe.data;
  const [verifiedLevel, setVerifiedLevel] = useState(detail);
  if (detail !== undefined && verifiedLevel !== detail) setVerifiedLevel(detail);
  const level =
    verifiedLevel === 'safe' || status?.diagnostics_detail_level === 'safe'
      ? 'safe'
      : (status?.diagnostics_detail_level ?? verifiedLevel);
  const [prune, setPrune] = useState<{ kind: LogPruneKind; tab: Tab }>();
  if (prune && (prune.tab !== activeTab || !active || !status?.available)) setPrune(undefined);
  const openPrune = (kind: LogPruneKind) => setPrune({ kind, tab: activeTab });
  const [filesRevision, setFilesRevision] = useState(0);
  const [runRevision, setRunRevision] = useState(0);
  useHeaderRefresh(probe.refresh, active && activeTab !== 'capture' && status === undefined);
  const pruned = (kind: LogPruneKind) => {
    probe.refresh();
    if (kind !== 'main') setFilesRevision((value) => value + 1);
    if (kind === 'main' || kind === 'all') setRunRevision((value) => value + 1);
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.pageTitle}>{t('logs.title')}</h1>
        <div className={styles.tabBar} role="group" aria-label={t('logs.title')}>
          {tabs.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={activeTab === key}
              onClick={() => {
                if (key !== activeTab) switchTab(key);
              }}
            >
              {m(key)}
            </button>
          ))}
        </div>
        <Button
          className={styles.settings}
          size="sm"
          variant="secondary"
          aria-haspopup="dialog"
          disabled={!current}
          onClick={(event) => setSettingsTrigger(event.currentTarget)}
        >
          <IconSlidersHorizontal size={15} /> {m('settings')}
        </Button>
        {settingsTrigger && current && (
          <Suspense fallback={<span role="status">{t('common.loading')}</span>}>
            <LogSettingsDrawer
              tab={activeTab}
              status={activeTab === 'capture' ? undefined : status}
              onSaved={probe.refresh}
              onClose={() => {
                setSettingsTrigger(null);
                settingsTrigger.focus({ preventScroll: true });
              }}
            />
          </Suspense>
        )}
      </header>

      <div hidden={activeTab !== 'capture'} className={styles.content}>
        <RequestCapturePanel active={current && visible && activeTab === 'capture'} />
      </div>
      {activeTab !== 'capture' &&
        status === undefined &&
        (!connected || probe.error ? (
          <div role="alert" className="error-box">
            {m(probe.error ?? 'failed')}{' '}
            <Button size="sm" variant="secondary" disabled={!connected} onClick={probe.refresh}>
              {m('retry')}
            </Button>
          </div>
        ) : (
          <span role="status" className="hint">
            {t('common.loading')}
          </span>
        ))}
      {status !== undefined && (
        <>
          <div hidden={activeTab !== 'run'} className={styles.content}>
            <RuntimeLogs
              key={JSON.stringify([
                runRevision,
                level,
                status?.file_logging_enabled,
                status?.live_logs_enabled,
                activeTab === 'run' ? requestId : '',
              ])}
              active={active && activeTab === 'run'}
              status={status}
              service={service}
              requestId={activeTab === 'run' ? requestId : ''}
              onFiles={findFiles}
              onPrune={() => openPrune('main')}
              refreshStatus={probe.refresh}
            />
          </div>
          <div hidden={activeTab !== 'files'} className={styles.content}>
            <RequestLogs
              key={JSON.stringify([requestId, level])}
              requestId={requestId}
              active={active && activeTab === 'files'}
              status={status}
              revision={filesRevision}
              onPrune={openPrune}
              refreshStatus={probe.refresh}
              onRevoked={probe.refresh}
              onCapture={(id) => switchTab('capture', id)}
            />
          </div>
          {active && prune && status?.available && activeTab !== 'capture' && (
            <LogPruneDialog
              initialKind={prune.kind}
              onClose={() => setPrune(undefined)}
              onPruned={pruned}
            />
          )}
        </>
      )}
    </div>
  );
}
