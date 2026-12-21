import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores';
import type { StartupStageSnapshot } from '@/types';
import { formatDate } from './format';
import { StoragePanel } from './StoragePanel';
import { useStorageHistory } from './useStorageHistory';
import page from '@/styles/views/SystemPage.module.scss';
import styles from './StartupHistoryPanel.module.scss';

interface StartupHistoryPanelProps {
  connected: boolean;
  connectionKey: string;
  children?: ReactNode;
}

function RunningDuration({ started, minimum }: { started: number; minimum: number }) {
  const { i18n } = useTranslation();
  const [initial] = useState(() => Math.max(minimum, Date.now() - started));
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const observed = performance.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor(performance.now() - observed));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span>{Math.max(minimum, initial + elapsed).toLocaleString(i18n.language)} ms</span>;
}

function StageList({
  items,
  observedAt,
}: {
  items: StartupStageSnapshot[];
  observedAt?: string | null;
}) {
  const observed = observedAt ? Date.parse(observedAt) : NaN;
  const { t, i18n } = useTranslation();
  if (!items.length) return null;
  return (
    <div className={styles.stageList}>
      {items.map((stage, index) => {
        const started = stage.started_at ? Date.parse(stage.started_at) : NaN;
        return (
          <div
            className={styles.stageRow}
            data-status={stage.status}
            key={stage.name + '-' + index}
          >
            <div>
              <strong>
                {t('system_info.startup.stages.' + stage.name, { defaultValue: stage.name })}
              </strong>
              <span>
                {t('system_info.startup.status.' + stage.status, { defaultValue: stage.status })}
              </span>
            </div>
            {stage.status === 'running' && Number.isFinite(started) ? (
              <RunningDuration
                key={started}
                started={started}
                minimum={Math.max(
                  stage.duration_milliseconds,
                  Number.isFinite(observed) ? observed - started : 0
                )}
              />
            ) : (
              <span>{stage.duration_milliseconds.toLocaleString(i18n.language)} ms</span>
            )}
            <span>
              {[
                stage.processed > 0 &&
                  t('system_info.startup.processed', { count: stage.processed }),
                stage.skipped > 0 && t('system_info.startup.skipped', { count: stage.skipped }),
                stage.error_code,
              ]
                .filter(Boolean)
                .join(' · ') || '—'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ConnectedSections({ connectionKey, children }: StartupHistoryPanelProps) {
  const { t, i18n } = useTranslation();
  const startup = useStartupStatusStore((state) =>
    state.connectionKey === connectionKey ? state.snapshot : null
  );
  const startupSupport = useStartupStatusStore((state) =>
    state.connectionKey === connectionKey ? state.support : 'unknown'
  );
  const startupLoading = useStartupStatusStore(
    (state) => state.connectionKey !== connectionKey || state.loading
  );
  const startupError = useStartupStatusStore((state) =>
    state.connectionKey === connectionKey ? state.error : ''
  );
  const storage = useStorageHistory(connectionKey);
  const blocked = startupMutationsBlocked(startup) || (startupLoading && !startup);
  const status = startup
    ? t('system_info.startup.service_status.' + startup.status)
    : startupSupport === 'unsupported'
      ? t('system_info.startup.unsupported')
      : startupLoading
        ? t('common.loading')
        : startupError || t('system_info.startup.unavailable');
  const important = (stage: StartupStageSnapshot) =>
    stage.status === 'running' || stage.status === 'failed';

  return (
    <>
      <section className={page.section}>
        <h2>{t('system_workspace.service')}</h2>
        <div className={page.group}>
          <Card
            collapsible
            defaultOpen={false}
            title={
              <>
                <span>{t('system_info.startup.title')}</span>
                <span className={styles.summary} data-status={startup?.status} role="status">
                  {startup && <span className={styles.statusDot} aria-hidden="true" />}
                  {status}
                </span>
              </>
            }
            extra={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={storage.refresh}
                loading={storage.loading}
                disabled={Boolean(storage.cleaning)}
              >
                {t('common.refresh')}
              </Button>
            }
          >
            <p className={styles.description}>{t('system_info.startup.description')}</p>
            {startup && (
              <div data-testid="startup-status">
                <div className={styles.startupSummary}>
                  <strong>
                    {t('system_info.startup.phases.' + startup.phase, {
                      defaultValue: startup.phase || '—',
                    })}
                  </strong>
                  <time>{formatDate(startup.updated_at, i18n.language)}</time>
                </div>
                <StageList items={startup.stages.filter((stage) => !important(stage))} />
              </div>
            )}
          </Card>
          {startup && (
            <StageList observedAt={startup.updated_at} items={startup.stages.filter(important)} />
          )}
          {startup && startup.issues.length > 0 && (
            <div className={styles.issueList} data-testid="startup-issues">
              {startup.issues.map((issue) => (
                <span key={issue.stage + ':' + issue.code} data-severity={issue.severity}>
                  {t('system_info.startup.issues.' + issue.code, { defaultValue: issue.code })}
                </span>
              ))}
            </div>
          )}
          {children}
        </div>
      </section>
      <section className={page.section}>
        <h2>{t('system_workspace.storage')}</h2>
        <div className={page.group}>
          <StoragePanel storage={storage} blocked={blocked} />
        </div>
      </section>
    </>
  );
}

export function StartupHistoryPanel(props: StartupHistoryPanelProps) {
  const { t } = useTranslation();
  if (!props.connected)
    return props.children ? (
      <section className={page.section}>
        <h2>{t('system_workspace.service')}</h2>
        <div className={page.group}>{props.children}</div>
      </section>
    ) : null;
  return <ConnectedSections key={props.connectionKey} {...props} />;
}
