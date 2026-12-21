import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useConfigStore } from '@/stores';
import { oauthApi } from '@/services/api/oauth';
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
  const config = settings as Record<string, unknown> | undefined;
  const original = String(config?.['client-id'] ?? '');
  const [id, setId] = useState(original);
  const [version, setVersion] = useState(String(config?.['client-version'] ?? ''));
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const refresh = useConfigStore((state) => state.fetchConfig);
  const canKeep = configured && original === id.trim();
  const save = async () => {
    setBusy(true);
    setError(false);
    try {
      await oauthApi.saveGoogleUltra({
        'client-id': id.trim(),
        'client-version': version.trim(),
        ...(secret.trim() ? { 'client-secret': secret.trim() } : {}),
      });
      setSecret('');
      await refresh(undefined, true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <details open={!configured}>
      <summary>{t('google_ultra.settings')}</summary>
      <div className={styles.cardContent}>
        <Input
          disabled={busy || disabled}
          label={t('google_ultra.id')}
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
        <Input
          disabled={busy || disabled}
          label={t('google_ultra.secret')}
          type="password"
          autoComplete="new-password"
          placeholder={canKeep ? t('google_ultra.keep') : ''}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
        <Input
          disabled={busy || disabled}
          label={t('google_ultra.version')}
          value={version}
          onChange={(e) => setVersion(e.target.value)}
        />
        {error && (
          <div className="error-box" role="alert">
            {t('google_ultra.error')}
          </div>
        )}
        <Button
          variant="secondary"
          disabled={disabled || !id.trim() || !version.trim() || (!canKeep && !secret.trim())}
          loading={busy}
          onClick={() => void save()}
        >
          {t('common.save')}
        </Button>
      </div>
    </details>
  );
}
