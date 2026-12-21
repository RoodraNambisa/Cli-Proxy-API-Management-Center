import type { KeyboardEvent, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { PoolEditor } from '@/components/proxyPools/PoolEditor';
import { PoolTaskWatcher } from '@/components/proxyPools/PoolTasks';
import { ProxyEntriesTransfer } from '@/components/proxyPools/ProxyEntriesTransfer';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useProxyRegionCapability } from '@/features/proxyIp/useRegionCapability';
import styles from '@/styles/views/ProxyPoolsPage.module.scss';
import type { PoolChecks } from './usePoolChecks';
import type { PoolDialogs } from './usePoolEditor';

const views = ['pools', 'tasks', 'rules', 'bindings', 'ip'] as const;
export type ViewId = (typeof views)[number];

type TabsProps = {
  tabId: string;
  tabs: RefObject<HTMLDivElement | null>;
  view: ViewId;
  select: (view: ViewId, focus?: boolean) => void;
  activeCount: number;
  rulesDirty: boolean;
  healthDirty: boolean;
};

export function PoolTabs({
  tabId,
  tabs,
  view,
  select,
  activeCount,
  rulesDirty,
  healthDirty,
}: TabsProps) {
  const { t } = useTranslation();
  const handleTabKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = views.indexOf(view);
    const target =
      event.key === 'ArrowRight'
        ? (index + 1) % views.length
        : event.key === 'ArrowLeft'
          ? (index + views.length - 1) % views.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? views.length - 1
              : null;
    if (target === null) return;
    event.preventDefault();
    select(views[target], true);
  };

  return (
    <div
      className={styles.viewTabs}
      ref={tabs}
      role="tablist"
      aria-label={t('proxy_workspace.title')}
    >
      {views.map((item) => {
        const label =
          item === 'ip'
            ? t('proxy_ip.title')
            : item === 'tasks'
              ? t('proxy_workspace.tasks')
              : t('proxy_pools.tabs.' + item);
        const changed = (item === 'rules' && rulesDirty) || (item === 'pools' && healthDirty);
        return (
          <button
            key={item}
            type="button"
            role="tab"
            id={tabId + '-' + item}
            aria-label={label}
            data-view={item}
            tabIndex={view === item ? 0 : -1}
            aria-selected={view === item}
            aria-controls={tabId + '-panel'}
            onClick={() => select(item)}
            onKeyDown={handleTabKeys}
          >
            {label}
            {item === 'tasks' && activeCount > 0 && (
              <span className={styles.activeCount} title={t('proxy_workspace.active')}>
                {activeCount}
              </span>
            )}
            {changed && <span className={styles.draftMark}>{t('proxy_workspace.unsaved')}</span>}
          </button>
        );
      })}
    </div>
  );
}

type ActivityProps = {
  watchers: PoolChecks['watchers'];
  issues: [string, PoolChecks['taskIssues'][string]][];
};

export function PoolActivity({
  watchers: { activeTasks, applyCheckTask, handlePollFailure },
  issues,
}: ActivityProps) {
  const { t } = useTranslation();
  return (
    <>
      {activeTasks.map(({ pool, id, deferPoll }) => (
        <PoolTaskWatcher
          key={JSON.stringify([pool, id])}
          pool={pool}
          id={id}
          onSnapshot={applyCheckTask}
          onFailure={handlePollFailure}
          delayFirstRead={Boolean(deferPoll)}
        />
      ))}
      {issues.length > 0 && (
        <div className={styles.compatibilityNotice} role="alert">
          {issues.map(([pool, issue]) => (
            <div key={pool}>
              {t(
                issue === 'missing'
                  ? 'proxy_workspace.pool_missing'
                  : issue === 'lost'
                    ? 'proxy_workspace.task_lost'
                    : 'proxy_workspace.tasks_stale',
                { pool }
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function PoolEditorDialogs({
  dialogs,
  disabled,
}: {
  dialogs: PoolDialogs;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const regionSupported = useProxyRegionCapability();
  const {
    editor,
    copyPool,
    focusProblem,
    savingPool,
    updatePoolDraft,
    savePool,
    closeEditor,
    closeCopy,
  } = dialogs;
  return (
    <>
      <Modal
        open={Boolean(editor)}
        title={editor?.original ? t('proxy_pools.edit_pool') : t('proxy_pools.add_pool')}
        onClose={closeEditor}
        closeDisabled={savingPool}
        width={900}
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor} disabled={savingPool}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void savePool()} disabled={disabled} loading={savingPool}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        {editor ? (
          <PoolEditor
            ref={focusProblem}
            draft={editor.draft}
            initialTransfer={editor.initialTransfer}
            regionSupported={regionSupported}
            disabled={savingPool || disabled}
            updatePoolDraft={updatePoolDraft}
          />
        ) : null}
      </Modal>
      <Modal
        open={Boolean(copyPool)}
        title={
          copyPool ? `${t('proxy_transfer.copy')} · ${copyPool.name}` : t('proxy_transfer.copy')
        }
        onClose={closeCopy}
        width={760}
      >
        {copyPool && (
          <ProxyEntriesTransfer mode="copy" entries={copyPool.entries} disabled={disabled} />
        )}
      </Modal>
    </>
  );
}
