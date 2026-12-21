import { useEffect, useId, useRef, useState } from 'react';
import { PoolHealthSettings } from '@/components/proxyPools/PoolHealthSettings';
import { PoolList } from '@/components/proxyPools/PoolList';
import { PoolRules } from '@/components/proxyPools/PoolRules';
import { PoolTasks, type TaskFilter } from '@/components/proxyPools/PoolTasks';
import type { ListFilter } from '@/components/proxyPools/PoolSearch';
import { Button } from '@/components/ui/Button';
import { IconPlus, IconRefreshCw } from '@/components/ui/icons';
import { ProxyBindingsPanel } from '@/features/proxyIp/ProxyBindingsPanel';
import { ProxyIPPanel } from '@/features/proxyIp/ProxyIPPanel';
import {
  PoolTabs,
  PoolActivity,
  PoolEditorDialogs,
  type ViewId,
} from '@/features/proxyPools/PoolWorkspaceViews';
import { usePoolCatalog, usePoolStatuses } from '@/features/proxyPools/usePoolCatalog';
import { usePoolChecks } from '@/features/proxyPools/usePoolChecks';
import { usePoolEditor } from '@/features/proxyPools/usePoolEditor';
import { usePoolHealth } from '@/features/proxyPools/usePoolHealth';
import { usePoolRules } from '@/features/proxyPools/usePoolRules';
import { usePoolSession } from '@/features/proxyPools/usePoolSession';
import { useAuthStore } from '@/stores';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';

export function ProxyPoolsPage() {
  const generation = useAuthStore((state) => state.connectionGeneration);
  return <ProxyPoolsWorkspace key={generation} generation={generation} />;
}

function ProxyPoolsWorkspace({ generation }: { generation: number }) {
  const { pageActive, disabled, isCurrentConnection, feedback } = usePoolSession(generation);
  const { t, showConfirmation } = feedback;
  const [view, setView] = useState<ViewId>('pools');
  const tasksVisible = pageActive && (view === 'pools' || view === 'tasks');
  const [poolFilter, setPoolFilter] = useState<ListFilter>({ query: '', scope: 'all' });
  const [taskFilter, setTaskFilter] = useState<TaskFilter>({ query: '', scope: 'all' });
  const settingsRef = useRef<HTMLElement>(null);
  const tabId = useId();
  const tabs = useRef<HTMLDivElement>(null);

  const { settings, healthSupported, loadHealthCheck } = usePoolHealth(
    pageActive && view === 'pools',
    isCurrentConnection,
    feedback
  );
  const { form, replaceRules, hasRuleDraft } = usePoolRules(isCurrentConnection, feedback);
  const { statuses, loadStatuses, refreshStatus, onRebound } = usePoolStatuses(isCurrentConnection);
  const checks = usePoolChecks(isCurrentConnection, refreshStatus, feedback);
  const { pools, bindingRevision, loading, error, loadAll } = usePoolCatalog(
    pageActive,
    isCurrentConnection,
    { replaceRules, resetChecks: checks.resetChecks, loadStatuses, loadHealthCheck }
  );
  const editor = usePoolEditor(isCurrentConnection, hasRuleDraft, loadAll, feedback);
  const { ensureHistory, taskIssues } = checks;
  const { rulesDirty, savingRules } = form;
  const { healthDirty, savingHealth } = settings;
  const busy = loading || editor.dialogs.savingPool || savingRules || savingHealth;

  useEffect(() => {
    if (tasksVisible && (view === 'tasks' || poolFilter.scope !== 'all')) {
      for (const { name } of pools) {
        if (view === 'tasks' && taskFilter.pool && taskFilter.pool !== name) continue;
        void ensureHistory(name);
      }
    }
  }, [tasksVisible, view, poolFilter.scope, taskFilter.pool, pools, ensureHistory]);

  const reload = () => {
    if (!rulesDirty && !healthDirty) {
      void loadAll();
      return;
    }
    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('proxy_workspace.reload_warning'),
      confirmText: t('common.refresh'),
      variant: 'danger',
      onConfirm: () => loadAll(),
    });
  };

  const goToView = (next: ViewId, focus = false) => {
    setView(next);
    if (focus)
      tabs.current?.querySelector<HTMLButtonElement>('[data-view="' + next + '"]')?.focus();
  };
  const openSettings = () => {
    settingsRef.current?.focus({ preventScroll: true });
    settingsRef.current?.scrollIntoView({ block: 'start' });
  };
  const issues = Object.entries(taskIssues).filter(
    ([name]) => view !== 'tasks' || !taskFilter.pool || taskFilter.pool === name
  );

  return (
    <div className={styles.container}>
      <header className={styles.pageHeader}>
        <h1>{t('proxy_workspace.title')}</h1>
        <div className={styles.rowActions}>
          <Button
            size="sm"
            variant="ghost"
            onClick={reload}
            disabled={disabled || busy}
            loading={loading}
          >
            {!loading && <IconRefreshCw size={15} />} {t('common.refresh')}
          </Button>
          {view === 'pools' && (
            <Button size="sm" onClick={editor.openCreatePool} disabled={disabled || busy}>
              <IconPlus size={15} />
              {t('proxy_pools.add_pool')}
            </Button>
          )}
        </div>
      </header>

      <PoolTabs
        tabId={tabId}
        tabs={tabs}
        view={view}
        select={goToView}
        activeCount={checks.watchers.activeTasks.length}
        rulesDirty={rulesDirty}
        healthDirty={healthDirty}
      />
      {error && (
        <div role="alert" className="error-box">
          {error}
        </div>
      )}
      <div
        role="tabpanel"
        id={tabId + '-panel'}
        aria-labelledby={tabId + '-' + view}
        className={styles.viewSection}
      >
        {tasksVisible && <PoolActivity watchers={checks.watchers} issues={issues} />}
        {view === 'pools' && (
          <>
            <PoolList
              pools={pools}
              statuses={statuses}
              {...checks.list}
              {...editor.actions}
              onVisible={tasksVisible ? ensureHistory : undefined}
              disabled={disabled || busy}
              loading={loading}
              filter={poolFilter}
              setFilter={setPoolFilter}
              onSettings={healthSupported ? openSettings : undefined}
              onViewTasks={(name) => {
                setTaskFilter({ scope: 'all', query: '', pool: name });
                goToView('tasks', true);
              }}
            />
            {healthSupported === false ? (
              <div className={styles.compatibilityNotice}>
                {t('proxy_pools.health_settings.legacy_backend')}
              </div>
            ) : (
              healthSupported === true && (
                <PoolHealthSettings
                  sectionRef={settingsRef}
                  {...settings}
                  disabled={disabled || busy}
                />
              )
            )}
          </>
        )}
        {view === 'tasks' && (
          <PoolTasks
            {...checks.history}
            filter={taskFilter}
            setFilter={setTaskFilter}
            loading={loading || checks.taskReads > 0}
            readFailed={issues.length > 0}
          />
        )}
        {view === 'rules' && <PoolRules {...form} pools={pools} disabled={disabled || busy} />}
        {view === 'bindings' && (
          <ProxyBindingsPanel revision={bindingRevision} onRebound={onRebound} />
        )}
        {view === 'ip' && <ProxyIPPanel />}
      </div>
      <PoolEditorDialogs dialogs={editor.dialogs} disabled={disabled} />
    </div>
  );
}
