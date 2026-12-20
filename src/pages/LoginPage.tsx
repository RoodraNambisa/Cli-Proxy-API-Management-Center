import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { IconEye, IconEyeOff } from '@/components/ui/icons';
import { useAuthStore, useLanguageStore, useNotificationStore } from '@/stores';
import {
  detectApiBaseFromLocation,
  detectManagementAccessPathFromLocation,
  parseConnectionTarget,
} from '@/utils/connection';
import { LANGUAGE_LABEL_KEYS, LANGUAGE_ORDER } from '@/utils/constants';
import { isSupportedLanguage } from '@/utils/language';
import { retryStartupLogin, type StartupLoginRetryProgress } from '@/utils/loginRetry';
import { INLINE_LOGO_JPEG } from '@/assets/logoInline';
import { MANAGEMENT_IP_BANNED } from '@/services/api/managementAccess';
import type { ApiError } from '@/types';
import styles from './LoginPage.module.scss';

/**
 * 将 API 错误转换为本地化的用户友好消息
 */
type RedirectState = { from?: { pathname?: string; search?: string; hash?: string } };

function loginDestination(state: unknown, restored = false) {
  const from = (state as RedirectState | null)?.from;
  // A manual sign-in can target a different instance. Never carry over a
  // previous request, model or credential query to that new connection.
  if (!restored && from?.pathname === '/logs') return { pathname: '/logs', search: '', hash: '' };
  return { pathname: from?.pathname || '/', search: from?.search || '', hash: from?.hash || '' };
}

function getLocalizedErrorMessage(error: unknown, t: (key: string) => string): string {
  const apiError = error as Partial<ApiError>;
  const status = typeof apiError.status === 'number' ? apiError.status : undefined;
  const code = typeof apiError.code === 'string' ? apiError.code : undefined;
  const message =
    error instanceof Error
      ? error.message
      : typeof apiError.message === 'string'
        ? apiError.message
        : typeof error === 'string'
          ? error
          : '';

  // 根据 HTTP 状态码判断
  if (status === 401) {
    return t('login.error_unauthorized');
  }
  if (status === 403) {
    return code === MANAGEMENT_IP_BANNED && message ? message : t('login.error_forbidden');
  }
  if (status === 404) {
    return t('login.error_not_found');
  }
  if (status && status >= 500) {
    return t('login.error_server');
  }

  // 根据 axios 错误码判断
  if (code === 'ECONNABORTED' || message.toLowerCase().includes('timeout')) {
    return t('login.error_timeout');
  }
  if (code === 'ERR_NETWORK' || message.toLowerCase().includes('network error')) {
    return t('login.error_network');
  }
  if (code === 'ERR_CERT_AUTHORITY_INVALID' || message.toLowerCase().includes('certificate')) {
    return t('login.error_ssl');
  }

  // 检查 CORS 错误
  if (message.toLowerCase().includes('cors') || message.toLowerCase().includes('cross-origin')) {
    return t('login.error_cors');
  }

  // 默认错误消息
  return t('login.error_invalid');
}

export function LoginPage() {
  const {
    isAuthenticated,
    autoLoading,
    location,
    t,
    language,
    languageOptions,
    handleLanguageChange,
    currentConnectionDisplay,
    showCustomBase,
    setShowCustomBase,
    apiBase,
    setApiBase,
    managementAccessPath,
    setManagementAccessPath,
    showKey,
    managementKey,
    setManagementKey,
    handleSubmitKeyDown,
    setShowKey,
    rememberPassword,
    setRememberPassword,
    handleSubmit,
    loading,
    retryProgress,
    error,
  } = useLoginSession();

  if (isAuthenticated && !autoLoading) {
    return <Navigate to={loginDestination(location.state)} replace />;
  }

  // Show the splash only while restoring the session.
  const showSplash = autoLoading;

  return (
    <div className={styles.container}>
      {/* 左侧品牌展示区 */}
      <div className={styles.brandPanel}>
        <div className={styles.brandContent}>
          <span className={styles.brandWord}>CLI</span>
          <span className={styles.brandWord}>PROXY</span>
          <span className={styles.brandWord}>API</span>
        </div>
      </div>

      {/* 右侧功能交互区 */}
      <div className={styles.formPanel}>
        {showSplash ? (
          /* 启动动画 */
          <div className={styles.splashContent}>
            <img src={INLINE_LOGO_JPEG} alt="CPAMC" className={styles.splashLogo} />
            <h1 className={styles.splashTitle}>{t('splash.title')}</h1>
            <p className={styles.splashSubtitle}>{t('splash.subtitle')}</p>
            <div className={styles.splashLoader}>
              <div className={styles.splashLoaderBar} />
            </div>
          </div>
        ) : (
          /* 登录表单 */
          <div className={styles.formContent}>
            {/* Logo */}
            <img src={INLINE_LOGO_JPEG} alt="Logo" className={styles.logo} />

            {/* 登录表单卡片 */}
            <div className={styles.loginCard}>
              <div className={styles.loginHeader}>
                <div className={styles.titleRow}>
                  <div className={styles.title}>{t('title.login')}</div>
                  <Select
                    className={styles.languageSelect}
                    value={language}
                    options={languageOptions}
                    onChange={handleLanguageChange}
                    fullWidth={false}
                    ariaLabel={t('language.switch')}
                  />
                </div>
                <div className={styles.subtitle}>{t('login.subtitle')}</div>
              </div>

              <div className={styles.connectionBox}>
                <div className={styles.label}>{t('login.connection_current')}</div>
                <div className={styles.value}>{currentConnectionDisplay}</div>
                <div className={styles.hint}>{t('login.connection_auto_hint')}</div>
              </div>

              <div className={styles.toggleAdvanced}>
                <SelectionCheckbox
                  checked={showCustomBase}
                  onChange={setShowCustomBase}
                  ariaLabel={t('login.custom_connection_label')}
                  label={t('login.custom_connection_label')}
                  labelClassName={styles.toggleLabel}
                />
              </div>

              {showCustomBase && (
                <>
                  <Input
                    label={t('login.custom_connection_label')}
                    placeholder={t('login.custom_connection_placeholder')}
                    value={apiBase}
                    onChange={(e) => setApiBase(e.target.value)}
                    hint={t('login.custom_connection_hint')}
                  />
                  <Input
                    label={t('login.management_access_path_label')}
                    placeholder={t('login.management_access_path_placeholder')}
                    value={managementAccessPath}
                    onChange={(e) => setManagementAccessPath(e.target.value)}
                    hint={t('login.management_access_path_hint')}
                  />
                </>
              )}

              <Input
                autoFocus
                label={t('login.management_key_label')}
                placeholder={t('login.management_key_placeholder')}
                type={showKey ? 'text' : 'password'}
                value={managementKey}
                onChange={(e) => setManagementKey(e.target.value)}
                onKeyDown={handleSubmitKeyDown}
                rightElement={
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={
                      showKey
                        ? t('login.hide_key', { defaultValue: '隐藏密钥' })
                        : t('login.show_key', { defaultValue: '显示密钥' })
                    }
                    title={
                      showKey
                        ? t('login.hide_key', { defaultValue: '隐藏密钥' })
                        : t('login.show_key', { defaultValue: '显示密钥' })
                    }
                  >
                    {showKey ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                  </button>
                }
              />

              <div className={styles.toggleAdvanced}>
                <SelectionCheckbox
                  checked={rememberPassword}
                  onChange={setRememberPassword}
                  ariaLabel={t('login.remember_password_label')}
                  label={t('login.remember_password_label')}
                  labelClassName={styles.toggleLabel}
                />
              </div>

              <Button fullWidth onClick={handleSubmit} loading={loading}>
                {loading
                  ? retryProgress
                    ? t('login.retrying_startup', {
                        attempt: retryProgress.attempt,
                        total: retryProgress.total,
                      })
                    : t('login.submitting')
                  : t('login.submit_button')}
              </Button>

              {retryProgress ? (
                <div className={styles.retryNotice} role="status">
                  {t('login.retrying_startup_hint')}
                </div>
              ) : null}

              {error && <div className={styles.errorBox}>{error}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function useLoginSession() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { showNotification } = useNotificationStore();
  const language = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const login = useAuthStore((state) => state.login);
  const restoreSession = useAuthStore((state) => state.restoreSession);
  const storedBase = useAuthStore((state) => state.apiBase);
  const storedManagementAccessPath = useAuthStore((state) => state.managementAccessPath);
  const restoreRestriction = useAuthStore((state) => state.restoreRestriction);
  const storedKey = useAuthStore((state) => state.managementKey);
  const storedRememberPassword = useAuthStore((state) => state.rememberPassword);

  const [apiBase, setApiBase] = useState('');
  const [managementAccessPath, setManagementAccessPath] = useState('');
  const [managementKey, setManagementKey] = useState('');
  const [showCustomBase, setShowCustomBase] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [rememberPassword, setRememberPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [autoLoading, setAutoLoading] = useState(true);
  const [loginError, setError] = useState('');
  const error =
    loginError ||
    (restoreRestriction &&
    !loading &&
    (!showCustomBase ||
      (apiBase === storedBase && managementAccessPath === storedManagementAccessPath))
      ? restoreRestriction
      : '');
  const [retryProgress, setRetryProgress] = useState<StartupLoginRetryProgress | null>(null);
  const loginAbortRef = useRef<AbortController | null>(null);

  const detectedBase = useMemo(() => detectApiBaseFromLocation(), []);
  const detectedManagementAccessPath = useMemo(() => detectManagementAccessPathFromLocation(), []);
  const effectiveAccessPathForCustomConnection = showCustomBase
    ? managementAccessPath
    : detectedManagementAccessPath;
  const currentConnectionDisplay = useMemo(() => {
    const parsed = parseConnectionTarget(
      apiBase || detectedBase,
      effectiveAccessPathForCustomConnection
    );
    return `${parsed.apiBase}${parsed.managementAccessPath}`;
  }, [apiBase, detectedBase, effectiveAccessPathForCustomConnection]);
  const languageOptions = useMemo(
    () =>
      LANGUAGE_ORDER.map((lang) => ({
        value: lang,
        label: t(LANGUAGE_LABEL_KEYS[lang]),
      })),
    [t]
  );
  const handleLanguageChange = useCallback(
    (selectedLanguage: string) => {
      if (!isSupportedLanguage(selectedLanguage)) {
        return;
      }
      setLanguage(selectedLanguage);
    },
    [setLanguage]
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const autoLoggedIn = await restoreSession();
        if (!active) return;
        if (autoLoggedIn) {
          navigate(loginDestination(location.state, true), { replace: true });
        } else {
          const parsedStoredTarget = parseConnectionTarget(
            storedBase || detectedBase,
            storedManagementAccessPath || detectedManagementAccessPath
          );
          setApiBase(parsedStoredTarget.apiBase);
          setManagementAccessPath(parsedStoredTarget.managementAccessPath);
          setManagementKey(storedKey || '');
          setRememberPassword(storedRememberPassword || Boolean(storedKey));
        }
      } finally {
        if (active) {
          setAutoLoading(false);
        }
      }
    };

    init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      loginAbortRef.current?.abort();
      loginAbortRef.current = null;
    },
    []
  );

  const handleSubmit = useCallback(async () => {
    if (!managementKey.trim()) {
      setError(t('login.error_required'));
      return;
    }

    const target = parseConnectionTarget(
      apiBase || detectedBase,
      effectiveAccessPathForCustomConnection
    );
    loginAbortRef.current?.abort();
    const abortController = new AbortController();
    loginAbortRef.current = abortController;
    setLoading(true);
    setError('');
    setRetryProgress(null);
    try {
      await retryStartupLogin(
        () =>
          login({
            apiBase: target.apiBase,
            managementAccessPath: target.managementAccessPath,
            managementKey: managementKey.trim(),
            rememberPassword,
          }),
        {
          signal: abortController.signal,
          onRetry: setRetryProgress,
        }
      );
      if (abortController.signal.aborted) return;
      navigate(loginDestination(location.state), { replace: true });
    } catch (err: unknown) {
      if (abortController.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      const message = getLocalizedErrorMessage(err, t);
      setError(message);
      showNotification(`${t('notification.login_failed')}: ${message}`, 'error');
    } finally {
      if (loginAbortRef.current === abortController) {
        loginAbortRef.current = null;
        setLoading(false);
        setRetryProgress(null);
      }
    }
  }, [
    apiBase,
    detectedBase,
    effectiveAccessPathForCustomConnection,
    login,
    managementKey,
    navigate,
    location.state,
    rememberPassword,
    showNotification,
    t,
  ]);

  const handleSubmitKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' && !loading) {
        event.preventDefault();
        handleSubmit();
      }
    },
    [loading, handleSubmit]
  );
  return {
    isAuthenticated,
    autoLoading,
    location,
    t,
    language,
    languageOptions,
    handleLanguageChange,
    currentConnectionDisplay,
    showCustomBase,
    setShowCustomBase,
    apiBase,
    setApiBase,
    managementAccessPath,
    setManagementAccessPath,
    showKey,
    managementKey,
    setManagementKey,
    handleSubmitKeyDown,
    setShowKey,
    rememberPassword,
    setRememberPassword,
    handleSubmit,
    loading,
    retryProgress,
    error,
  };
}
