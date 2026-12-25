import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useGoogleUltraSettings } from './useGoogleUltraSettings';
import styles from '@/styles/views/OAuthPage.module.scss';

export function GoogleUltraClientEditor({
  settings,
  configured,
  disabled,
}: {
  settings: unknown;
  configured: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { id, version, secret, canKeep, canSave, busy, blocked, problem, change, save, reload } =
    useGoogleUltraSettings(settings, configured, !!disabled);
  const messages = {
    save: 'google_ultra.error',
    reload: 'google_ultra.reload_failed',
    conflict: 'config_management.version_conflict',
    unconfirmed: 'config_management.panel_saved_refresh_failed',
  } as const;
  return (
    <details open={!configured}>
      <summary>{t('google_ultra.settings')}</summary>
      <div className={styles.cardContent}>
        <Input
          disabled={busy || disabled || blocked}
          label={t('google_ultra.id')}
          value={id}
          onChange={(e) => change({ id: e.target.value })}
        />
        <Input
          disabled={busy || disabled || blocked}
          label={t('google_ultra.secret')}
          type="password"
          autoComplete="new-password"
          placeholder={canKeep ? t('google_ultra.keep') : ''}
          value={secret}
          onChange={(e) => change({ secret: e.target.value })}
        />
        <Input
          disabled={busy || disabled || blocked}
          label={t('google_ultra.version')}
          value={version}
          onChange={(e) => change({ version: e.target.value })}
        />
        {problem && (
          <div className="error-box" role="alert">
            {t(messages[problem])}
          </div>
        )}
        {blocked && (
          <Button variant="secondary" disabled={busy || disabled} onClick={() => void reload()}>
            {t('config_management.reload')}
          </Button>
        )}
        <Button variant="secondary" disabled={!canSave} loading={busy} onClick={() => void save()}>
          {t('common.save')}
        </Button>
      </div>
    </details>
  );
}
