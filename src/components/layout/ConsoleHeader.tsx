import { useState, useRef, useEffect, type SVGProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useLanguageStore, useThemeStore, useAuthStore, useNotificationStore } from '@/stores';
import { hasPendingEdits } from '@/hooks/useUnsavedChangesGuard';
import { LANGUAGE_ORDER, LANGUAGE_LABEL_KEYS } from '@/utils/constants';
import { isSupportedLanguage } from '@/utils/language';
import type { Theme } from '@/types';

// Header action icons - smaller size for header buttons
const headerIconProps: SVGProps<SVGSVGElement> = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
  focusable: 'false',
};

const headerIcons = {
  refresh: (
    <svg {...headerIconProps}>
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  ),
  menu: (
    <svg {...headerIconProps}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  ),
  language: (
    <svg {...headerIconProps}>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  ),
  sun: (
    <svg {...headerIconProps}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  ),
  moon: (
    <svg {...headerIconProps}>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />
    </svg>
  ),
  whiteTheme: (
    <svg {...headerIconProps}>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  ),
  autoTheme: (
    <svg {...headerIconProps}>
      <defs>
        <clipPath id="mainLayoutAutoThemeSunLeftHalf">
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
      </defs>
      <circle cx="12" cy="12" r="4" />
      <circle
        cx="12"
        cy="12"
        r="4"
        clipPath="url(#mainLayoutAutoThemeSunLeftHalf)"
        fill="currentColor"
      />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="M4.93 4.93l1.41 1.41" />
      <path d="M17.66 17.66l1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="M6.34 17.66l-1.41 1.41" />
      <path d="M19.07 4.93l-1.41 1.41" />
    </svg>
  ),
  logout: (
    <svg {...headerIconProps}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  ),
};

const THEME_CARDS: Array<{
  key: Theme;
  labelKey: string;
  colors: { bg: string; card: string; border: string; text: string; textMuted: string };
}> = [
  {
    key: 'auto',
    labelKey: 'theme.auto',
    colors: {
      bg: 'linear-gradient(135deg, #ffffff 0 50%, #111111 50% 100%)',
      card: 'linear-gradient(135deg, #ffffff 0 50%, #1a1a1a 50% 100%)',
      border: '#bdbdbd',
      text: '#2d2a26',
      textMuted: 'linear-gradient(135deg, #c9c9c9 0 50%, #5a5a5a 50% 100%)',
    },
  },
  {
    key: 'white',
    labelKey: 'theme.white',
    colors: {
      bg: '#ffffff',
      card: '#ffffff',
      border: '#e5e5e5',
      text: '#2d2a26',
      textMuted: '#a29c95',
    },
  },
  {
    key: 'light',
    labelKey: 'theme.light',
    colors: {
      bg: '#faf9f5',
      card: '#f0eee8',
      border: '#e3e1db',
      text: '#2d2a26',
      textMuted: '#a29c95',
    },
  },
  {
    key: 'dark',
    labelKey: 'theme.dark',
    colors: {
      bg: '#151412',
      card: '#1d1b18',
      border: '#3a3530',
      text: '#f6f4f1',
      textMuted: '#9c958d',
    },
  },
];

export function ConsoleHeader({
  sidebarCollapsed,
  sidebarOpen,
  toggleSidebar,
  onRefresh,
  children,
}: {
  sidebarCollapsed: boolean;
  sidebarOpen: boolean;
  toggleSidebar: (mobile: boolean) => void;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const logout = useAuthStore((s) => s.logout);
  const signOut = () => {
    if (!hasPendingEdits()) return logout();
    const generation = useAuthStore.getState().connectionGeneration;
    useNotificationStore.getState().showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('header.logout'),
      cancelText: t('common.stay'),
      variant: 'danger',
      onConfirm: () => {
        if (generation === useAuthStore.getState().connectionGeneration) logout();
      },
    });
  };
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  const language = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);

  const [menu, setMenu] = useState<'language' | 'theme'>();
  const languageMenuOpen = menu === 'language',
    themeMenuOpen = menu === 'theme';
  const root = useRef<HTMLDivElement>(null);
  const toggleLanguageMenu = () => setMenu(languageMenuOpen ? undefined : 'language');
  const toggleThemeMenu = () => setMenu(themeMenuOpen ? undefined : 'theme');
  const handleThemeSelect = (next: Theme) => {
    setTheme(next);
    setMenu(undefined);
  };
  const handleLanguageSelect = (next: string) => {
    if (isSupportedLanguage(next)) setLanguage(next);
    setMenu(undefined);
  };
  useEffect(() => {
    if (!menu) return;
    const outside = (e: Event) => {
      if (!root.current?.querySelector('.' + menu + '-menu')?.contains(e.target as Node))
        setMenu(undefined);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      root.current?.querySelector<HTMLButtonElement>('.' + menu + '-menu > button')?.focus();
      setMenu(undefined);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);
  const toggleLabel = t(sidebarCollapsed ? 'sidebar.expand' : 'sidebar.collapse');
  return (
    <header className="main-header" inert={sidebarOpen}>
      <button
        type="button"
        className="sidebar-toggle"
        title={toggleLabel}
        aria-label={toggleLabel}
        aria-keyshortcuts="Control+B Meta+B"
        aria-expanded={!sidebarCollapsed}
        aria-controls="console-sidebar"
        onClick={() => toggleSidebar(false)}
      >
        <svg {...headerIconProps} width={18} height={18}>
          <rect x={3} y={4} width={18} height={16} rx={3} />
          <path d="M9 4v16" />
        </svg>
      </button>
      <button
        type="button"
        className="mobile-menu-btn"
        aria-label={t(sidebarOpen ? 'sidebar.collapse' : 'sidebar.toggle_expand')}
        aria-expanded={sidebarOpen}
        aria-controls="console-sidebar"
        onClick={() => toggleSidebar(true)}
      >
        {headerIcons.menu}
      </button>
      {children}
      <div ref={root} className="header-actions">
        {onRefresh && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onRefresh}
            title={t('header.refresh_all')}
            aria-label={t('header.refresh_all')}
          >
            {headerIcons.refresh}
          </Button>
        )}
        <div className={`language-menu ${languageMenuOpen ? 'open' : ''}`}>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleLanguageMenu}
            title={t('language.switch')}
            aria-label={t('language.switch')}
            aria-haspopup="menu"
            aria-expanded={languageMenuOpen}
          >
            {headerIcons.language}
          </Button>
          {languageMenuOpen && (
            <div
              className="notification entering language-menu-popover"
              role="menu"
              aria-label={t('language.switch')}
            >
              {LANGUAGE_ORDER.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className={`language-menu-option ${language === lang ? 'active' : ''}`}
                  onClick={() => handleLanguageSelect(lang)}
                  role="menuitemradio"
                  aria-checked={language === lang}
                >
                  <span>{t(LANGUAGE_LABEL_KEYS[lang])}</span>
                  {language === lang ? <span className="language-menu-check">✓</span> : null}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className={`theme-menu ${themeMenuOpen ? 'open' : ''}`}>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleThemeMenu}
            title={t('theme.switch')}
            aria-label={t('theme.switch')}
            aria-haspopup="menu"
            aria-expanded={themeMenuOpen}
          >
            {theme === 'auto'
              ? headerIcons.autoTheme
              : theme === 'dark'
                ? headerIcons.moon
                : theme === 'white'
                  ? headerIcons.whiteTheme
                  : headerIcons.sun}
          </Button>
          {themeMenuOpen && (
            <div
              className="notification entering theme-menu-popover"
              role="menu"
              aria-label={t('theme.switch')}
            >
              {THEME_CARDS.map((tc) => (
                <button
                  key={tc.key}
                  type="button"
                  className={`theme-card ${theme === tc.key ? 'active' : ''}`}
                  onClick={() => handleThemeSelect(tc.key)}
                  role="menuitemradio"
                  aria-checked={theme === tc.key}
                >
                  <div
                    className="theme-card-preview"
                    style={{
                      background: tc.colors.bg,
                      border: `1px solid ${tc.colors.border}`,
                    }}
                  >
                    <div
                      className="theme-card-header"
                      style={{
                        background: tc.colors.card,
                        borderBottom: `1px solid ${tc.colors.border}`,
                      }}
                    />
                    <div className="theme-card-body">
                      <div
                        className="theme-card-sidebar"
                        style={{
                          background: tc.colors.card,
                          borderRight: `1px solid ${tc.colors.border}`,
                        }}
                      />
                      <div className="theme-card-content" style={{ background: tc.colors.bg }}>
                        <div
                          className="theme-card-line"
                          style={{ background: tc.colors.textMuted }}
                        />
                        <div
                          className="theme-card-line short"
                          style={{ background: tc.colors.textMuted }}
                        />
                      </div>
                    </div>
                  </div>
                  <span className="theme-card-label">{t(tc.labelKey)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={signOut}
          title={t('header.logout')}
          aria-label={t('header.logout')}
        >
          {headerIcons.logout}
        </Button>
      </div>
    </header>
  );
}
