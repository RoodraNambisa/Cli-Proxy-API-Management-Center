import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconCopy } from '@/components/ui/icons';
import { copyToClipboard } from '@/utils/clipboard';
import { apiClient } from '@/services/api/client';
import { useInlineServerMismatch } from '@/stores/useAuthStore';
import identityStyles from './ServerIdentity.module.scss';
import { useAuthStore, useNotificationStore } from '@/stores';
import { versionApi } from '@/services/api';
import { INLINE_LOGO_JPEG } from '@/assets/logoInline';
import { errorText, formatDate } from './format';
import { useSystemSession } from './useSystemSession';
import styles from '@/styles/views/SystemPage.module.scss';

const parseVersionSegments = (version?: string | null) => {
  if (!version) return null;
  const cleaned = version.trim().replace(/^v/i, '');
  if (!cleaned) return null;
  const parts = cleaned
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((segment) => Number.parseInt(segment, 10))
    .filter(Number.isFinite);
  return parts.length ? parts : null;
};

const compareVersions = (latest?: string | null, current?: string | null) => {
  const latestParts = parseVersionSegments(latest);
  const currentParts = parseVersionSegments(current);
  if (!latestParts || !currentParts) return null;
  const length = Math.max(latestParts.length, currentParts.length);
  for (let i = 0; i < length; i++) {
    const l = latestParts[i] || 0;
    const c = currentParts[i] || 0;
    if (l > c) return 1;
    if (l < c) return -1;
  }
  return 0;
};

function ApiVersion({ version, connected }: { version: string | null; connected: boolean }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState('');
  const current = useSystemSession();
  const check = useCallback(async () => {
    if (!connected || loading || !current()) return;
    setLoading(true);
    setResult('');
    const display = (message: string, level: 'error' | 'success' | 'warning') => {
      if (!current() || version !== useAuthStore.getState().serverVersion) return;
      setResult(message);
      useNotificationStore.getState().showNotification(message, level);
    };
    try {
      const data = await versionApi.checkLatest();
      const latest = String(
        data?.['latest-version'] ?? data?.latest_version ?? data?.latest ?? ''
      ).trim();
      const comparison = compareVersions(latest, version);
      if (!latest) display(t('system_info.version_check_error'), 'error');
      else if (comparison === null) display(t('system_info.version_current_missing'), 'warning');
      else if (comparison > 0)
        display(t('system_info.version_update_available', { version: latest }), 'warning');
      else display(t('system_info.version_is_latest'), 'success');
    } catch (error) {
      display(
        [t('system_info.version_check_error'), errorText(error)].filter(Boolean).join(' · '),
        'error'
      );
    } finally {
      if (current()) setLoading(false);
    }
  }, [connected, current, loading, t, version]);

  return (
    <div className={styles.serverVersion}>
      <span>{t('footer.api_version')}</span>
      <div>
        <strong>{version || t('system_info.version_unknown')}</strong>
        <Button variant="ghost" size="sm" disabled={!connected} loading={loading} onClick={check}>
          {t('system_info.version_check_button')}
        </Button>
      </div>
      {result && <small role="status">{result}</small>}
    </div>
  );
}

function ServerIdentityRow() {
  const { t } = useTranslation();
  const serverId = useAuthStore((state) => state.serverId);
  const persistent = useAuthStore((state) => state.serverIdPersistent);
  const mismatch = useInlineServerMismatch();
  const generation = useAuthStore((state) => state.connectionGeneration);
  const connected = useAuthStore(
    (state) => state.isAuthenticated && state.connectionStatus === 'connected'
  );
  const current = useSystemSession();

  useEffect(() => {
    if (!connected || mismatch || persistent !== null) return;
    const controller = new AbortController();
    // The optional endpoint provides persistence details. Keep the ID learned
    // via headers when older builds do not implement this endpoint.
    void apiClient
      .get('/server/server-id', {
        signal: controller.signal,
        // Some legacy deployments handle unknown paths with an auth challenge.
        // An optional metadata probe must not sign the active session out.
        validateStatus: () => true,
      })
      .catch(() => {});
    return () => controller.abort();
  }, [connected, generation, mismatch, persistent]);

  const copy = async () => {
    if (!serverId || !current()) return;
    const copied = await copyToClipboard(serverId);
    if (!current() || serverId !== useAuthStore.getState().serverId) return;
    useNotificationStore.getState().showNotification(
      copied
        ? t('server_identity.copied', { defaultValue: 'Server ID copied.' })
        : t('server_identity.copy_failed', {
            defaultValue: 'Select the server ID and copy it manually.',
          }),
      copied ? 'success' : 'error'
    );
  };

  if (!serverId && !mismatch) return null;
  const copyLabel = t('server_identity.copy', { defaultValue: 'Copy server ID' });
  return (
    <div className={identityStyles.identity}>
      {serverId && (
        <>
          <span>
            {mismatch
              ? t('server_identity.previous', { defaultValue: 'Previous server ID' })
              : t('server_identity.label', { defaultValue: 'Server ID' })}
          </span>
          <div className={identityStyles.value}>
            <code dir="ltr">{serverId}</code>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={copy}
              title={copyLabel}
              aria-label={copyLabel}
            >
              <IconCopy size={16} aria-hidden="true" />
            </Button>
          </div>
        </>
      )}
      {mismatch ? (
        <span role="alert">
          {t('server_identity.changed', {
            defaultValue:
              'The server at this address changed. Management requests are paused. Copy any unsaved edits, then sign out and reconnect.',
          })}
        </span>
      ) : (
        persistent === false && (
          <span>
            {t('server_identity.temporary', {
              defaultValue: 'Temporary ID. It changes when the server restarts.',
            })}
          </span>
        )
      )}
    </div>
  );
}

function hasBuildInfo(value: string | null | undefined): value is string {
  return !!value?.trim() && !/^(none|unknown)$/i.test(value.trim());
}

export function VersionPanel() {
  const { t, i18n } = useTranslation();
  const apiBase = useAuthStore((s) => s.apiBase);
  const status = useAuthStore((s) => (s.serverIdMismatch ? 'error' : s.connectionStatus));
  const serverVersion = useAuthStore((s) => s.serverVersion);
  const commit = useAuthStore((s) => s.serverCommit);
  const buildDate = useAuthStore((s) => s.serverBuildDate);
  return (
    <section className={styles.overview} aria-label={t('system_workspace.versions')}>
      <div className={styles.brand}>
        <img src={INLINE_LOGO_JPEG} alt="" width={38} height={38} />
        <div>
          <h2>{t('system_info.about_title')}</h2>
          <span>{apiBase || '—'}</span>
        </div>
        <span className={styles.connection} data-status={status} role="status">
          {status === 'error' ? t('common.error') : t('common.' + status + '_status')}
        </span>
      </div>
      <div className={styles.versions}>
        <ApiVersion
          key={serverVersion}
          version={serverVersion}
          connected={status === 'connected'}
        />
        <div>
          <span>{t('footer.version')}</span>
          <strong>{__APP_VERSION__ || t('system_info.version_unknown')}</strong>
        </div>
        {hasBuildInfo(commit) && (
          <div>
            <span>{t('footer.api_commit')}</span>
            <strong>{commit}</strong>
          </div>
        )}
        {hasBuildInfo(buildDate) && (
          <div>
            <span>{t('footer.build_date')}</span>
            <strong>{formatDate(buildDate, i18n.language)}</strong>
          </div>
        )}
      </div>
      <ServerIdentityRow />
    </section>
  );
}
