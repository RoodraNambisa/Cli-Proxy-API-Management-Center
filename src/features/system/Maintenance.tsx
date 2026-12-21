import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { IconGithub, IconBookOpen, IconExternalLink, IconCode } from '@/components/ui/icons';
import { useAuthStore, useNotificationStore } from '@/stores';
import { configApi } from '@/services/api';
import type { ControlPanelUpdateStatus } from '@/services/api/config';
import { STORAGE_KEY_AUTH } from '@/utils/constants';
import { useSystemSession, writesBlocked } from './useSystemSession';
import { errorText, formatDate } from './format';
import styles from '@/styles/views/SystemPage.module.scss';

export function PanelUpdate({ connected, canWrite }: { connected: boolean; canWrite: boolean }) {
  const { t, i18n } = useTranslation();
  const current = useSystemSession();
  const [status, setStatus] = useState<ControlPanelUpdateStatus | null>(null);
  const [action, setAction] = useState<'check' | 'install' | null>(null);
  const [failure, setFailure] = useState('');
  const available = Boolean(status?.updateAvailable && !status.disabled);
  const load = async (operation: 'check' | 'install', manual = true) => {
    if (!connected || !current() || action) return;
    const install = operation === 'install';
    if (install && (!canWrite || writesBlocked() || !available)) return;
    const { showNotification } = useNotificationStore.getState();
    setAction(operation);
    setFailure('');
    try {
      const next = await (install
        ? configApi.updateControlPanel()
        : configApi.getControlPanelUpdateStatus());
      if (!current()) return;
      setStatus(next);
      if (next.error) {
        if (manual) showNotification(t('system_info.control_panel_update_error'), 'error');
      } else if (install) {
        showNotification(
          t(
            next.updated
              ? 'system_info.control_panel_update_success_refresh'
              : 'system_info.control_panel_update_no_change'
          ),
          next.updated ? 'success' : 'info'
        );
      } else if (manual) showNotification(t('system_info.control_panel_update_checked'), 'success');
    } catch (error) {
      if (!current()) return;
      const text = [
        t(
          install
            ? 'system_info.control_panel_update_failed'
            : 'system_info.control_panel_update_check_failed'
        ),
        errorText(error),
      ]
        .filter(Boolean)
        .join(' · ');
      setFailure(text);
      if (manual)
        showNotification(
          t(
            install
              ? 'system_info.control_panel_update_failed'
              : 'system_info.control_panel_update_check_failed'
          ),
          'error'
        );
    } finally {
      if (current()) setAction(null);
    }
  };
  const initialCheck = useEffectEvent(() => void load('check', false));
  useEffect(() => {
    if (connected) initialCheck();
  }, [connected]);
  const error = failure || status?.error;
  const summary =
    action === 'check'
      ? t('common.loading')
      : error
        ? t('system_info.control_panel_update_error')
        : !status
          ? t('system_info.control_panel_update_not_checked')
          : status.disabled
            ? t('system_info.control_panel_update_disabled')
            : status.updated
              ? t('system_info.control_panel_update_success_refresh')
              : status.updateAvailable
                ? t('system_info.control_panel_update_available')
                : t('system_info.control_panel_update_latest');
  return (
    <Card
      collapsible
      defaultOpen={false}
      title={
        <>
          <span>{t('system_info.control_panel_update_title')}</span>
          <span className={styles.summaryValue} data-alert={Boolean(error)}>
            {summary}
          </span>
        </>
      }
      extra={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void load('check')}
          disabled={!connected || Boolean(action)}
          loading={action === 'check'}
        >
          {t('system_info.control_panel_update_check_button')}
        </Button>
      }
    >
      {error && (
        <div role="alert" className="error-box">
          {error}
        </div>
      )}
      {status && (
        <div className={styles.updatePanel}>
          <div className={styles.updateActions}>
            <div>
              <p>{t('system_info.control_panel_update_desc')}</p>
              {status.autoUpdateDisabled && (
                <p>{t('system_info.control_panel_update_auto_disabled')}</p>
              )}
            </div>
            {available && (
              <Button
                type="button"
                size="sm"
                onClick={() => void load('install')}
                disabled={!canWrite || Boolean(action)}
                loading={action === 'install'}
              >
                {t('system_info.control_panel_update_button')}
              </Button>
            )}
          </div>
          <dl className={styles.updateInfoGrid}>
            {[
              ['local_exists', status.localExists ? t('common.yes') : t('common.no')],
              ['checked_at', formatDate(status.checkedAt, i18n.language)],
              ['local_modified_at', formatDate(status.localModifiedAt, i18n.language)],
              ['remote_digest', status.remoteDigestAvailable ? t('common.yes') : t('common.no')],
              ['local_hash', status.localHash || '—'],
              ['remote_hash', status.remoteHash || '—'],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{t('system_info.control_panel_update_' + key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {(status.releaseUrl || status.assetUrl) && (
            <div className={styles.updateLinks}>
              {status.releaseUrl && (
                <a href={status.releaseUrl} target="_blank" rel="noopener noreferrer">
                  {t('system_info.control_panel_update_release_link')}
                </a>
              )}
              {status.assetUrl && (
                <a href={status.assetUrl} target="_blank" rel="noopener noreferrer">
                  {t('system_info.control_panel_update_asset_link')}
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export function LocalMaintenance() {
  const { t } = useTranslation();
  const current = useSystemSession();
  const clear = () => {
    const { showNotification, showConfirmation } = useNotificationStore.getState();
    showConfirmation({
      title: t('system_info.clear_login_title'),
      message: t('system_info.clear_login_confirm'),
      variant: 'danger',
      confirmText: t('system_info.clear_login_button'),
      onConfirm: () => {
        if (!current()) return;
        useAuthStore.getState().logout();
        if (typeof localStorage === 'undefined') return;
        for (const key of [
          STORAGE_KEY_AUTH,
          'isLoggedIn',
          'apiBase',
          'apiUrl',
          'managementAccessPath',
          'managementKey',
        ]) {
          localStorage.removeItem(key);
        }
        showNotification(t('notification.login_storage_cleared'), 'success');
      },
    });
  };
  return (
    <>
      <Card title={t('system_info.quick_links_title')} collapsible defaultOpen={false}>
        <div className={styles.quickLinks}>
          {[
            {
              key: 'main_repo',
              icon: IconGithub,
              url: 'https://github.com/router-for-me/CLIProxyAPI',
            },
            {
              key: 'webui_repo',
              icon: IconCode,
              url: 'https://github.com/router-for-me/Cli-Proxy-API-Management-Center',
            },
            { key: 'docs', icon: IconBookOpen, url: 'https://help.router-for.me/' },
          ].map(({ key, icon: Icon, url }) => (
            <a
              key={key}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              title={t('system_info.link_' + key + '_desc')}
            >
              <Icon size={17} />
              {t('system_info.link_' + key)}
              <IconExternalLink size={13} />
            </a>
          ))}
        </div>
      </Card>
      <Card title={t('system_info.clear_login_title')} collapsible defaultOpen={false}>
        <div className={styles.updateActions}>
          <p>{t('system_info.clear_login_desc')}</p>
          <Button size="sm" variant="danger" onClick={clear}>
            {t('system_info.clear_login_button')}
          </Button>
        </div>
      </Card>
    </>
  );
}
