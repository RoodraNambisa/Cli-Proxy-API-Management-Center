import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  startupMutationsBlocked,
  useAuthStore,
  useConfigStore,
  useStartupStatusStore,
} from '@/stores';
import { VersionPanel } from '@/features/system/VersionPanel';
import { StartupHistoryPanel } from '@/features/system/StartupHistoryPanel';
import { SystemMetricsPanel } from '@/features/system/SystemMetricsPanel';
import { ModelsPanel } from '@/features/system/ModelsPanel';
import { ModelCaptureMenu } from '@/features/models/ModelCaptureMenu';
import { LocalMaintenance, PanelUpdate } from '@/features/system/Maintenance';
import { managementConnectionKey } from '@/utils/managementConnectionKey';
import styles from '@/styles/views/SystemPage.module.scss';

export function SystemPage({ showModels = false }: { showModels?: boolean }) {
  const { t } = useTranslation();
  const key = useAuthStore(managementConnectionKey);
  const status = useAuthStore((state) => state.connectionStatus);
  const connected = status === 'connected';
  const startup = useStartupStatusStore((state) =>
    state.connectionKey === key ? state.snapshot : null
  );
  const canWrite = connected && !startupMutationsBlocked(startup);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);

  useEffect(() => {
    if (connected) void fetchConfig().catch(() => {});
  }, [connected, fetchConfig, key]);

  return (
    <div className={styles.container} key={key + status}>
      <h1 className={styles.pageTitle}>{t('console_find.system')}</h1>
      <VersionPanel />
      <StartupHistoryPanel connected={connected} connectionKey={key}>
        <SystemMetricsPanel connected={connected} canWrite={canWrite} />
        <ModelsPanel connected={connected} reveal={showModels} />
        <ModelCaptureMenu />
      </StartupHistoryPanel>
      <section className={styles.section}>
        <h2>{t('system_workspace.maintenance')}</h2>
        <div className={styles.group}>
          <PanelUpdate connected={connected} canWrite={canWrite} />
          <LocalMaintenance />
        </div>
      </section>
    </div>
  );
}
