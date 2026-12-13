import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { INLINE_LOGO_JPEG } from '@/assets/logoInline';
import type { NavigationItem } from './navigation';
import {
  IconSidebarAuthFiles,
  IconSidebarConfig,
  IconSidebarDashboard,
  IconSidebarLogs,
  IconSidebarOauth,
  IconSidebarPprof,
  IconSidebarProviders,
  IconSidebarQuota,
  IconSidebarSystem,
  IconSidebarUsage,
  IconChartLine,
} from '@/components/ui/icons';
const sidebarIcons: Record<string, ReactNode> = {
  dashboard: <IconSidebarDashboard size={18} />,
  aiProviders: <IconSidebarProviders size={18} />,
  authFiles: <IconSidebarAuthFiles size={18} />,
  routing: (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="5" cy="12" r="2.5" />
      <circle cx="19" cy="5" r="2.5" />
      <circle cx="19" cy="19" r="2.5" />
      <path d="M7.5 12H9a3 3 0 0 0 3-3V8a3 3 0 0 1 3-3h1.5M9 12a3 3 0 0 1 3 3v1a3 3 0 0 0 3 3h1.5" />
    </svg>
  ),
  oauth: <IconSidebarOauth size={18} />,
  quota: <IconSidebarQuota size={18} />,
  codexAnalytics: <IconChartLine size={18} />,
  usage: <IconSidebarUsage size={18} />,
  config: <IconSidebarConfig size={18} />,
  logs: <IconSidebarLogs size={18} />,
  pprof: <IconSidebarPprof size={18} />,
  system: <IconSidebarSystem size={18} />,
};

export function ConsoleNavigation({
  items,
  labels,
  onPick,
}: {
  items: NavigationItem[];
  labels: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="sidebar-brand" title="CLI Proxy API Management Center">
        <img src={INLINE_LOGO_JPEG} alt="CPAMC" className="sidebar-brand-logo" />
        {labels && <span className="sidebar-brand-title">{t('title.abbr')}</span>}
      </div>
      <nav className="nav-section" aria-label={t('console_find.navigation')}>
        {items.map((item, i) => (
          <div
            key={item.path}
            className={
              item.path === '/sentinel-solver' && items.length > 1 ? 'nav-item-bottom' : undefined
            }
          >
            {item.group && item.group !== items[i - 1]?.group && (
              <div className="nav-heading" aria-hidden={!labels}>
                {labels ? t('console_find.' + item.group) : null}
              </div>
            )}
            <NavLink
              to={item.path}
              end={item.end}
              aria-label={item.label}
              title={labels ? undefined : item.label}
              className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}
              onClick={onPick}
            >
              <span className="nav-icon" aria-hidden="true">
                {sidebarIcons[item.icon]}
              </span>
              {labels && <span className="nav-label">{item.label}</span>}
            </NavLink>
          </div>
        ))}
      </nav>
    </>
  );
}
