import { useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ConsoleHeader } from './ConsoleHeader';
import { ConsoleNavigation } from './ConsoleNavigation';
import { navigationItems, pageTransitions } from './navigation';
import { SearchHost } from '@/features/config/searchNavigation';
import { ConsoleSearch } from '@/features/config/ConsoleSearch';
import { PageTransition } from '@/components/common/PageTransition';
import { StartupStatusBanner } from '@/components/layout/StartupStatusBanner';
import { MainRoutes } from '@/router/MainRoutes';
import {
  useAuthStore,
  useConfigStore,
  useNotificationStore,
  useStartupStatusStore,
} from '@/stores';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';

export function MainLayout() {
  const { t } = useTranslation();
  const { showNotification } = useNotificationStore();
  const location = useLocation();

  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const startupConnectionKey = useAuthStore((state) =>
    JSON.stringify([state.apiBase, state.managementAccessPath, state.connectionGeneration ?? 0])
  );

  const config = useConfigStore((state) => state.config);
  const solverOnly = config?.runtimeRole === 'sentinel-solver';
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const clearCache = useConfigStore((state) => state.clearCache);

  const startup = useStartupStatusStore((state) => state.snapshot);
  const loadStartup = useStartupStatusStore((state) => state.load);
  const resetStartup = useStartupStatusStore((state) => state.reset);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchHost, setSearchHost] = useState<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const isLogsPage = location.pathname.startsWith('/logs');
  const inSettings = location.pathname.replace(/\/+$/, '') === '/config';
  const showSidebarLabels = !sidebarCollapsed || sidebarOpen;

  const toggleSidebar = useCallback((mobile: boolean) => {
    if (mobile) setSidebarOpen((open) => !open);
    else setSidebarCollapsed((collapsed) => !collapsed);
  }, []);
  const drawer = useRef<HTMLElement>(null);
  const closeDrawer = useCallback(() => {
    setSidebarOpen(false);
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.mobile-menu-btn')?.focus()
    );
  }, []);
  useLayoutEffect(() => {
    if (!sidebarOpen) return;
    const panel = drawer.current;
    const tick = requestAnimationFrame(() => {
      const selected =
        panel?.querySelector<HTMLElement>('[aria-current="page"]') ??
        panel?.querySelector<HTMLElement>('a');
      selected?.focus();
    });
    const breakpoint = window.matchMedia?.('(max-width: 768px)');
    const close = () => setSidebarOpen(false);
    breakpoint?.addEventListener?.('change', close);
    return () => {
      cancelAnimationFrame(tick);
      breakpoint?.removeEventListener?.('change', close);
    };
  }, [sidebarOpen]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (sidebarOpen && e.key === 'Tab') {
        const items = drawer.current?.querySelectorAll<HTMLElement>('a,button');
        if (!items?.length) return;
        const first = items[0],
          last = items[items.length - 1];
        if (
          (e.shiftKey && document.activeElement === first) ||
          (!e.shiftKey && document.activeElement === last)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
        return;
      }
      if (e.key === 'Escape' && sidebarOpen) {
        closeDrawer();
        return;
      }
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        !(e.metaKey || e.ctrlKey)
      )
        return;
      if (e.key.toLowerCase() === 'k' && sidebarOpen) {
        e.preventDefault();
        setSidebarOpen(false);
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>('[data-settings-search]')?.focus()
        );
        return;
      }
      if (!sidebarOpen && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (e.key.toLowerCase() !== 'b' || e.repeat) return;
      if (
        e.target instanceof Element &&
        e.target.closest('input,textarea,select,[contenteditable="true"],.cm-editor')
      )
        return;
      e.preventDefault();
      toggleSidebar(window.matchMedia('(max-width:768px)').matches);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [sidebarOpen, toggleSidebar, closeDrawer]);

  // Align selection bars with the content area when the sidebar changes width.
  useLayoutEffect(() => {
    const updateContentCenter = () => {
      const el = contentRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      document.documentElement.style.setProperty('--content-center-x', `${centerX}px`);
    };

    updateContentCenter();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && contentRef.current
        ? new ResizeObserver(updateContentCenter)
        : null;

    if (resizeObserver && contentRef.current) {
      resizeObserver.observe(contentRef.current);
    }

    window.addEventListener('resize', updateContentCenter);

    return () => {
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', updateContentCenter);
      document.documentElement.style.removeProperty('--content-center-x');
    };
  }, []);

  useEffect(() => {
    fetchConfig().catch(() => {
      // ignore initial failure; login flow会提示
    });
  }, [fetchConfig]);

  useEffect(() => {
    if (connectionStatus !== 'connected' || solverOnly) {
      resetStartup();
      return undefined;
    }
    void loadStartup(startupConnectionKey);
    return () => resetStartup();
  }, [connectionStatus, loadStartup, resetStartup, startupConnectionKey, solverOnly]);

  useEffect(() => {
    if (connectionStatus !== 'connected' || startup?.status !== 'initializing') return undefined;
    const timer = window.setInterval(() => {
      void loadStartup(startupConnectionKey);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [connectionStatus, loadStartup, startup?.status, startupConnectionKey]);

  const navItems = useMemo(() => navigationItems(config, t), [config, t]);
  const finder = useMemo(
    () => ({
      host: searchHost,
      routes: navItems.flatMap((item) => [item, ...(item.shortcuts ?? [])]),
    }),
    [searchHost, navItems]
  );
  const { getRouteOrder, getTransitionVariant } = pageTransitions(navItems);

  const handleRefreshAll = async () => {
    clearCache();
    const results = await Promise.allSettled([
      fetchConfig(undefined, true),
      triggerHeaderRefresh(),
    ]);
    const rejected = results.find((result) => result.status === 'rejected');
    if (rejected && rejected.status === 'rejected') {
      const reason = rejected.reason;
      const message =
        typeof reason === 'string' ? reason : reason instanceof Error ? reason.message : '';
      showNotification(
        `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
      return;
    }
    showNotification(t('notification.data_refreshed'), 'success');
  };

  return (
    <SearchHost.Provider value={finder}>
      <div className={`app-shell ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
        <ConsoleHeader
          sidebarCollapsed={sidebarCollapsed}
          sidebarOpen={sidebarOpen}
          toggleSidebar={toggleSidebar}
          onRefresh={
            inSettings || location.pathname.replace(/\/+$/, '') === '/routing'
              ? undefined
              : handleRefreshAll
          }
        >
          {!solverOnly && (
            <div
              className="console-search"
              ref={setSearchHost}
              onFocus={() => setSidebarOpen(false)}
            >
              {!inSettings && <ConsoleSearch key={location.pathname} />}
            </div>
          )}
        </ConsoleHeader>
        <div className="main-body">
          <button
            type="button"
            className={`sidebar-backdrop ${sidebarOpen ? 'visible' : ''}`}
            onClick={closeDrawer}
            aria-label={t('common.close')}
            aria-hidden={!sidebarOpen}
            tabIndex={-1}
          />

          <aside
            ref={drawer}
            id="console-sidebar"
            role={sidebarOpen ? 'dialog' : undefined}
            aria-modal={sidebarOpen || undefined}
            aria-label={t('console_find.navigation')}
            className={`sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}
          >
            {sidebarOpen && (
              <button
                className="drawer-close"
                type="button"
                onClick={closeDrawer}
                aria-label={t('common.close')}
              >
                ×
              </button>
            )}
            <ConsoleNavigation
              items={navItems}
              labels={showSidebarLabels}
              onPick={() => setSidebarOpen(false)}
            />
          </aside>

          <div
            className={`content${isLogsPage ? ' content-logs' : ''}`}
            ref={contentRef}
            inert={sidebarOpen}
          >
            <main className={`main-content${isLogsPage ? ' main-content-logs' : ''}`}>
              <StartupStatusBanner />
              <PageTransition
                render={(location) => <MainRoutes location={location} />}
                getRouteOrder={getRouteOrder}
                getTransitionVariant={getTransitionVariant}
                scrollContainerRef={contentRef}
              />
            </main>
          </div>
        </div>
      </div>
    </SearchHost.Provider>
  );
}
