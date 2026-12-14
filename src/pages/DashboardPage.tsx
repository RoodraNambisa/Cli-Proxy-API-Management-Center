import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { shouldShowLogsNavigation } from '@/components/layout/navigation';
import {
  IconChevronRight,
  IconChartLine,
  IconRefreshCw,
  IconScrollText,
  IconSidebarQuota,
} from '@/components/ui/icons';
import { useDashboardStats } from '@/features/dashboard/useDashboardStats';
import { modelVisibility } from '@/features/models/overview';
import { useAuthStore, useConfigStore } from '@/stores';
import type { Config } from '@/types';
import styles from './DashboardPage.module.scss';

const AUTH_FILE_PATH = '/auth-files?source=file';
const MODEL_LIST_PATH = '/system?section=models';

const strategyKeys = new Map([
  [
    'weighted-round-robin',
    'config_management.visual.sections.network.strategy_weighted_round_robin',
  ],
  ['round-robin', 'config_management.visual.sections.network.strategy_round_robin'],
  ['fill-first', 'config_management.visual.sections.network.strategy_fill_first'],
  ['random', 'config_management.visual.sections.network.strategy_random'],
]);

function CurrentConfig({ config }: { config: Config }) {
  const { t } = useTranslation();
  const strategy = config.routingStrategy?.trim();
  const strategyKey = strategy && strategyKeys.get(strategy);
  const onOff = (enabled?: boolean) => t(enabled ? 'common.enabled' : 'common.disabled');
  const seconds = (value?: number) =>
    value === undefined ? '—' : `${value}${t('dashboard.seconds_short')}`;
  const interval = config.usageStatisticsPersistIntervalSeconds;
  const persistence =
    config.usageStatisticsPersistenceEnabled === false
      ? t('common.disabled')
      : interval !== undefined && interval <= 0
        ? t('dashboard.usage_statistics_shutdown_only')
        : seconds(interval);
  const visible = [
    [
      'config-routing',
      t('dashboard.routing_strategy'),
      strategyKey ? t(strategyKey) : strategy || '—',
    ],
    [
      'config-auth-maintenance',
      t('config_management.visual.sections.maintenance.title'),
      onOff(config.authMaintenance?.enable),
    ],
    ['config-usage-statistics', t('nav.usage_stats'), onOff(config.usageStatisticsEnabled)],
    ['config-logging', t('console_overview.file_logging'), onOff(config.loggingToFile)],
  ];
  const more = [
    ['config-system-mode', t('console_overview.debug'), onOff(config.debug)],
    ['config-ws-auth', t('console_overview.ws_auth'), onOff(config.wsAuth)],
    ['config-usage-statistics', t('dashboard.usage_statistics_persist_interval'), persistence],
    ['config-request-retry', t('console_overview.retries'), String(config.requestRetry ?? 0)],
    [
      'config-max-retry-credentials',
      t('console_overview.retry_credentials'),
      config.maxRetryCredentials === 0
        ? t('dashboard.max_retry_credentials_legacy')
        : String(config.maxRetryCredentials ?? '—'),
    ],
    [
      'config-max-retry-interval',
      t('console_overview.retry_interval'),
      seconds(config.maxRetryInterval),
    ],
  ];
  if (config.proxyUrl) {
    let proxy = t('common.enabled');
    try {
      const url = new URL(config.proxyUrl);
      if (url.host) proxy = `${url.protocol}//${url.host}`;
    } catch {
      // Keep unparsed proxy credentials out of the overview.
    }
    more.push(['config-proxy-url', t('common.proxy_url'), proxy]);
  }

  const row = ([id, label, value]: string[]) => (
    <Link key={id} className={styles.row} to={`/config?section=${id}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <IconChevronRight size={14} />
    </Link>
  );

  return (
    <section>
      <div className={styles.sectionHeader}>
        <h2>{t('dashboard.current_config')}</h2>
        <Link to="/config">{t('dashboard.edit_settings')}</Link>
      </div>
      {visible.map(row)}
      <details className={styles.details}>
        <summary>{t('console_overview.more_settings')}</summary>
        {more.map(row)}
      </details>
    </section>
  );
}

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const connection = useAuthStore((state) => state.connectionStatus);
  const version = useAuthStore((state) => state.serverVersion);
  const buildDate = useAuthStore((state) => state.serverBuildDate);
  const config = useConfigStore((state) => state.config);
  const configError = useConfigStore((state) => state.error);
  const configLoading = useConfigStore((state) => state.loading);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const { stats, refreshing, refresh } = useDashboardStats();
  const refreshOverview = () => refresh(fetchConfig(undefined, true));
  const connected = connection === 'connected';
  const status = connected
    ? 'connected'
    : connection === 'connecting'
      ? 'connecting'
      : 'disconnected';

  const providers: Record<string, number | null> = {
    ...stats?.providers,
    ...(config?.interactionsApiKeys?.length && { Interactions: config.interactionsApiKeys.length }),
    ...(config?.vertexApiKeys?.length && { Vertex: config.vertexApiKeys.length }),
    ...(config?.xaiApiKeys?.length && { Grok: config.xaiApiKeys.length }),
  };
  const counts = Object.values(providers);
  const total = !stats
    ? undefined
    : counts.includes(null)
      ? null
      : counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const visibility = stats?.modelScope && modelVisibility[stats.modelScope];
  const globalEmpty = stats?.modelScope === 'global' && stats.models === 0;
  const modelLabel = t('dashboard.available_models');
  const metrics = [
    { label: t('nav.auth_files'), value: stats?.authFiles, path: AUTH_FILE_PATH },
    {
      label: visibility?.label ? `${modelLabel} · ${t(visibility.label)}` : modelLabel,
      value: stats?.models,
      path: MODEL_LIST_PATH,
    },
    { label: t('console_overview.provider_configs'), value: total, path: '/ai-providers' },
    { label: t('nav.api_keys'), value: stats?.apiKeys, path: '/config?section=config-api-keys' },
  ];
  const failed = metrics.filter(({ value }) => value === null).map(({ label }) => label);
  if (configError) failed.push(t('dashboard.current_config'));
  const built = buildDate && new Date(buildDate);
  const updated = stats?.updatedAt.toLocaleString(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h1>{t('dashboard.title')}</h1>
          <span className={styles.status} data-state={status} role="status">
            {t(`common.${status}`)}
          </span>
          {(version || (built && Number.isFinite(built.getTime()))) && (
            <Link to="/system" className={styles.version}>
              {version && `v${version.trim().replace(/^[vV]+/, '')}`}
              {built && Number.isFinite(built.getTime()) && (
                <span>
                  {t('console_overview.built', { date: built.toLocaleDateString(i18n.language) })}
                </span>
              )}
            </Link>
          )}
        </div>
        <nav className={styles.links} aria-label={t('dashboard.quick_actions')}>
          <Link to="/quota">
            <IconSidebarQuota size={16} />
            {t('nav.quota_management')}
          </Link>
          <Link to="/usage">
            <IconChartLine size={16} />
            {t('nav.usage_stats')}
          </Link>
          {shouldShowLogsNavigation(config) && (
            <Link to="/logs">
              <IconScrollText size={16} />
              {t('nav.logs')}
            </Link>
          )}
        </nav>
      </header>

      {connected && (stats?.restriction || failed.length > 0 || stats?.attention || globalEmpty) ? (
        <div className={styles.issues} role="status">
          {Boolean(stats?.attention) && (
            <Link to={AUTH_FILE_PATH}>
              {t('console_overview.auth_issues', { count: stats?.attention })}
              <IconChevronRight size={16} />
            </Link>
          )}
          {globalEmpty && (
            <Link to={MODEL_LIST_PATH}>
              {t(modelVisibility.global.empty)}
              <IconChevronRight size={16} />
            </Link>
          )}
          {stats?.restriction ? (
            <span>{stats.restriction}</span>
          ) : (
            failed.length > 0 && (
              <span>
                {t('console_overview.unavailable', {
                  sections: failed.join(i18n.language?.startsWith('zh') ? '、' : ', '),
                })}
              </span>
            )
          )}
        </div>
      ) : null}

      <section
        className={styles.metrics}
        aria-label={t('dashboard.system_overview')}
        aria-busy={refreshing}
      >
        {metrics.map(({ label, value, path }) => (
          <Link key={path} to={path}>
            <span>
              {label}
              <IconChevronRight size={15} />
            </span>
            <strong>
              {value?.toLocaleString(i18n.language) ??
                (value === undefined && refreshing ? '…' : '—')}
            </strong>
          </Link>
        ))}
      </section>

      <div className={styles.columns}>
        <section>
          <div className={styles.sectionHeader}>
            <h2>{t('nav.ai_providers')}</h2>
            <Link to="/ai-providers">{t('console_overview.manage')}</Link>
          </div>
          {stats ? (
            <dl>
              {Object.entries(providers).map(([provider, value]) => (
                <div key={provider} className={styles.row}>
                  <dt>{provider}</dt>
                  <dd>{value?.toLocaleString(i18n.language) ?? '—'}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <span className={styles.muted}>{refreshing ? t('common.loading') : '—'}</span>
          )}
        </section>
        {config && <CurrentConfig config={config} />}
      </div>
      {connected && (
        <div className={styles.updated}>
          {stats && updated && (
            <time dateTime={stats.updatedAt.toISOString()}>
              {t('console_overview.updated', { date: updated })}
            </time>
          )}
          <button type="button" onClick={refreshOverview} disabled={refreshing || configLoading}>
            <IconRefreshCw size={14} />
            {refreshing || configLoading ? t('common.loading') : t('common.refresh')}
          </button>
        </div>
      )}
    </div>
  );
}
