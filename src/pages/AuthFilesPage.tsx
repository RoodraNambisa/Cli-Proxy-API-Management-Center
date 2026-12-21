import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { useNotificationStore, useThemeStore } from '@/stores';
import { CredentialDeskActions } from '@/features/authFiles/components/CredentialDeskActions';
import { CredentialList } from '@/features/authFiles/components/CredentialList';
import { CodexPlanRefreshPanel } from '@/features/authFiles/desk/CodexPlanRefreshPanel';
import { CredentialResultsPanel } from '@/features/authFiles/desk/CredentialResultsPanel';
import { OAuthRules } from '@/features/authFiles/desk/OAuthRules';
import { credentialRowActions } from '@/features/authFiles/desk/credentialRowActions';
import { deleteAction, renderBatchBar } from '@/features/authFiles/desk/deskActions';
import { planRefreshState } from '@/features/authFiles/planRefreshState';
import { useCredentialEditors } from '@/features/authFiles/desk/useCredentialEditors';
import { useCredentialQuery } from '@/features/authFiles/desk/useCredentialQuery';
import { useCredentialRenewal } from '@/features/authFiles/desk/useCredentialRenewal';
import { useDeskAccountRefresh, useDeskBatch } from '@/features/authFiles/desk/useDeskBatch';
import { useDeskRefresh, useVisibleMetrics } from '@/features/authFiles/desk/useDeskRefresh';
import { useDeskCapabilities, useDeskSession } from '@/features/authFiles/desk/useDeskSession';
import { usePageQuotaActions } from '@/features/authFiles/desk/usePageQuotaActions';
import { useAuthFilesOauth } from '@/features/authFiles/hooks/useAuthFilesOauth';
import { useAuthFilesStats } from '@/features/authFiles/hooks/useAuthFilesStats';
import { useCredentialDesk } from '@/features/authFiles/hooks/useCredentialDesk';
import styles from '@/styles/views/AuthFilesPage.module.scss';

export { CodexPlanRefreshActions } from '@/features/authFiles/desk/CodexPlanRefreshPanel';

export function AuthFilesPage() {
  const session = useDeskSession();
  return <CredentialDeskPage key={session.connectionGenerationKey} session={session} />;
}

function CredentialDeskPage({ session }: { session: ReturnType<typeof useDeskSession> }) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const feedback = { t, showNotification };
  const { connectionGenerationKey, isCurrentLayer, serverIdMismatch, disableControls } = session;
  const theme = useThemeStore((state) => state.resolvedTheme);
  const capabilities = useDeskCapabilities();
  const [viewMode, setViewMode] = useState<'diagram' | 'list'>('list');
  const desk = useCredentialDesk(
    capabilities.apiCredentials,
    capabilities.fillOrder,
    connectionGenerationKey
  );
  const stats = useAuthFilesStats();
  const query = useCredentialQuery(desk, session, stats.refreshKeyStats, feedback);
  const { data, results, queryPending, selection, reload } = query;
  const { files, filesLoadedAtMs, error } = data;
  const { pageItems } = results;

  const oauth = useAuthFilesOauth({ viewMode, files });
  const editors = useCredentialEditors({
    feedback,
    session,
    data,
    workModes: capabilities.workModes,
    excluded: oauth.excluded,
    reload,
  });
  const batch = useDeskBatch({
    data,
    operationFiles: query.operationFiles,
    selected: selection.selected,
    disableControls,
    identityVisible: capabilities.identityConversion,
    reload,
  });
  const renewal = useCredentialRenewal(session, data, queryPending, batch.converting, t);

  const refresh = useDeskRefresh({
    session,
    data,
    oauth,
    queryPending,
    showCost: capabilities.showCost,
    refreshKeyStats: stats.refreshKeyStats,
  });
  const metrics = useVisibleMetrics(session, pageItems, stats, capabilities.showCost);
  const accounts = useDeskAccountRefresh(session, selection.selected, data.loading, reload);
  const quota = usePageQuotaActions(
    pageItems,
    stats,
    {
      files,
      serverPagination: query.serverPagination || desk.source === 'api',
      active: isCurrentLayer && !disableControls && filesLoadedAtMs > 0,
    },
    feedback
  );
  const rows = credentialRowActions({
    session,
    desk,
    data,
    queryPending,
    editors: editors.actions,
    batch,
    renewal,
  });
  const { selectablePageItems } = selection;

  return (
    <div className={styles.container}>
      {serverIdMismatch && isCurrentLayer && (
        <div className={styles.instanceWarning} role="alert">
          {t('server_identity.changed')}
        </div>
      )}
      {editors.apiDialog}
      {editors.orderDialog}
      <span className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
        {accounts.account.manualLiveMessage}
      </span>
      <Card
        className={styles.credentialListCard}
        title={
          <h1 className={styles.pageTitle} title={t('auth_files.title')}>
            {t('console_find.credentials')}
            {filesLoadedAtMs > 0 && !queryPending && (
              <span className={styles.countBadge}>{results.count}</span>
            )}
          </h1>
        }
        extra={
          <CredentialDeskActions
            key={connectionGenerationKey}
            data={data}
            disabled={disableControls}
            sessionBindings={capabilities.sessionBindings}
            selectedIndex={selection.selectedIndex}
            onAddApi={desk.apiSupported ? () => editors.actions.openApiEditor() : undefined}
            onConvertTokens={batch.identityVisible ? batch.identity.openAccessTokens : undefined}
            converting={batch.identity.state.open}
            planActive={planRefreshState(data.codexPlanRefreshTask).active}
            refresh={refresh}
            {...quota}
            {...deleteAction(desk, query, t)}
          />
        }
      >
        {error && !serverIdMismatch && <div className={styles.errorBox}>{error}</div>}
        {renewal.warning}
        <CodexPlanRefreshPanel t={t} data={data} disableControls={disableControls} />

        <CredentialResultsPanel t={t} session={session} desk={desk} query={query} theme={theme}>
          <CredentialList
            key={connectionGenerationKey + ':' + desk.view}
            view={desk.view}
            summaries={metrics.usageSummaryCache}
            showCost={metrics.showCost}
            onReorder={rows.onReorder}
            getStatusAction={rows.getStatusAction}
            files={pageItems}
            selectable={selectablePageItems}
            selected={data.selectedFiles}
            theme={theme}
            asOf={filesLoadedAtMs}
            traffic={metrics.traffic}
            onToggle={data.toggleSelect}
            onSelectPage={(checked) =>
              checked
                ? data.selectAllVisible(selectablePageItems)
                : data.invertVisibleSelection(selectablePageItems)
            }
            getEditAction={rows.getEditAction}
            getCodexRenewalActions={rows.getCodexRenewalActions}
            renderCard={(file, source) =>
              rows.renderCard(file, source, metrics, accounts, theme, t)
            }
          />
        </CredentialResultsPanel>
      </Card>

      <OAuthRules
        t={t}
        oauth={oauth}
        filter={desk.filters.filter}
        apiSource={desk.source === 'api'}
        disableControls={disableControls}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />
      {renewal.dialog}
      {editors.fileDialogs}
      {batch.dialogs}
      {renderBatchBar(
        session,
        query,
        batch,
        accounts,
        desk.sourceUnavailable,
        capabilities.recovery
      )}
    </div>
  );
}
