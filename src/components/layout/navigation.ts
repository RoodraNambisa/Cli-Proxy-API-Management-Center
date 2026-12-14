import type { Config } from '@/types';

export const shouldShowLogsNavigation = (config?: Config | null): boolean =>
  config?.runtimeRole !== 'sentinel-solver';

export type NavigationItem = {
  path: string;
  label: string;
  aliases?: string[];
  shortcuts?: { path: string; label: string; aliases?: string[] }[];
  icon: string;
  end?: boolean;
  group?: 'sources' | 'observe' | 'admin';
};

export function navigationItems(
  config: Config | null | undefined,
  t: (key: string) => string
): NavigationItem[] {
  const solver = {
    path: '/sentinel-solver',
    label: t('sentinel_compute.server_title'),
    icon: 'config',
  };
  if (config?.runtimeRole === 'sentinel-solver') return [solver];
  const channels = config?.raw?.['api-credential-management-supported'] === true;
  const items: NavigationItem[] = [
    { path: '/', label: t('nav.dashboard'), icon: 'dashboard', end: true },
    { path: '/config', label: t('nav.config_management'), icon: 'config' },
    {
      path: '/auth-files',
      label: t('console_find.credentials'),
      aliases: channels
        ? ['credentials']
        : [t('nav.auth_files'), t('auth_files.title'), 'credentials', '认证文件', '認證檔案'],
      shortcuts: channels
        ? [
            {
              path: '/auth-files?source=api',
              label: t('settings_hub.channels_api'),
              aliases: [
                t('api_credentials.source_api'),
                'API 凭证',
                'API 渠道',
                'API 憑證',
                'API 管道',
                'API credential',
                'API channel',
              ],
            },
            {
              path: '/auth-files?source=file',
              label: t('api_credentials.source_file'),
              aliases: [
                t('nav.auth_files'),
                t('auth_files.title'),
                '认证文件',
                '認證檔案',
                'auth files',
              ],
            },
          ]
        : undefined,
      icon: 'authFiles',
      group: 'sources',
    },
    ...(config?.raw?.['routing-board-supported'] === true
      ? [
          {
            path: '/routing',
            label: t('route_board.title'),
            icon: 'routing',
            group: 'sources' as const,
            aliases: [
              'routing',
              'route planner',
              '路由编排',
              '路由预览',
              '路由編排',
              '調度',
              '调档',
              'priority',
              'weight',
              'credential routing',
              'маршрутизация',
            ],
          },
        ]
      : []),
    { path: '/ai-providers', label: t('nav.ai_providers'), icon: 'aiProviders', group: 'sources' },
    { path: '/oauth', label: t('nav.oauth'), icon: 'oauth', group: 'sources' },
    { path: '/usage', label: t('nav.usage_stats'), icon: 'usage', group: 'observe' },
    {
      path: '/quota',
      label: t('nav.quota_management'),
      icon: 'quota',
      group: 'observe',
      end: true,
    },
    {
      path: '/quota/codex-analytics',
      label: t('quota_management.codex_analytics'),
      icon: 'codexAnalytics',
      group: 'observe',
    },
  ];
  if (shouldShowLogsNavigation(config)) {
    items.push({
      path: '/logs',
      label: t('nav.logs'),
      icon: 'logs',
      group: 'observe',
      aliases: ['logs', '运行日志', '執行記錄', 'runtime logs', 'журналы'],
      shortcuts: [{ path: '/logs?tab=files', label: t('observability_workspace.request_files') }],
    });
  }
  items.push({
    path: '/system',
    label: t('console_find.system'),
    aliases: [t('nav.system_info'), '中心信息'],
    icon: 'system',
    group: 'admin',
  });
  if (config?.pprof?.enable)
    items.push({ path: '/pprof', label: t('nav.pprof'), icon: 'pprof', group: 'admin' });
  if (config?.sentinelSolver) items.push(solver);
  return items;
}

export function pageTransitions(navItems: NavigationItem[]) {
  const navOrder = navItems.map((item) => item.path);
  const getRouteOrder = (pathname: string) => {
    const trimmedPath =
      pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    const normalizedPath = trimmedPath === '/dashboard' ? '/' : trimmedPath;

    const aiProvidersIndex = navOrder.indexOf('/ai-providers');
    if (aiProvidersIndex !== -1) {
      if (normalizedPath === '/ai-providers') return aiProvidersIndex;
      if (normalizedPath.startsWith('/ai-providers/')) {
        if (normalizedPath.startsWith('/ai-providers/gemini')) return aiProvidersIndex + 0.1;
        if (normalizedPath.startsWith('/ai-providers/codex')) return aiProvidersIndex + 0.2;
        if (normalizedPath.startsWith('/ai-providers/claude')) return aiProvidersIndex + 0.3;
        if (normalizedPath.startsWith('/ai-providers/vertex')) return aiProvidersIndex + 0.4;
        if (normalizedPath.startsWith('/ai-providers/interactions')) return aiProvidersIndex + 0.5;
        if (normalizedPath.startsWith('/ai-providers/openai')) return aiProvidersIndex + 0.6;
        return aiProvidersIndex + 0.05;
      }
    }

    const authFilesIndex = navOrder.indexOf('/auth-files');
    if (authFilesIndex !== -1) {
      if (normalizedPath === '/auth-files') return authFilesIndex;
      if (normalizedPath.startsWith('/auth-files/')) {
        if (normalizedPath.startsWith('/auth-files/oauth-excluded')) return authFilesIndex + 0.1;
        if (normalizedPath.startsWith('/auth-files/oauth-model-alias')) return authFilesIndex + 0.2;
        return authFilesIndex + 0.05;
      }
    }

    const exactIndex = navOrder.indexOf(normalizedPath);
    if (exactIndex !== -1) return exactIndex;
    const nestedIndex = navOrder.findIndex(
      (path) => path !== '/' && normalizedPath.startsWith(`${path}/`)
    );
    return nestedIndex === -1 ? null : nestedIndex;
  };

  return { getRouteOrder, getTransitionVariant };
}

function getTransitionVariant(fromPathname: string, toPathname: string): 'ios' | 'vertical' {
  const normalize = (pathname: string) => {
    const trimmed =
      pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    return trimmed === '/dashboard' ? '/' : trimmed;
  };

  const from = normalize(fromPathname);
  const to = normalize(toPathname);
  const isAuthFiles = (pathname: string) =>
    pathname === '/auth-files' || pathname.startsWith('/auth-files/');
  const isAiProviders = (pathname: string) =>
    pathname === '/ai-providers' || pathname.startsWith('/ai-providers/');
  if (isAuthFiles(from) && isAuthFiles(to)) return 'ios';
  if (isAiProviders(from) && isAiProviders(to)) return 'ios';
  return 'vertical';
}
