import { useEffect, useState, Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { IconEye } from '@/components/ui/icons';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import { codexIdentityFields, type CodexIdentityPreviewResult } from '@/types/codexIdentity';
import { useCodexIdentitySupport } from './useCodexIdentitySupport';
import styles from './CodexIdentity.module.scss';
export function CodexIdentityPreview({
  authIndex,
  disabled,
}: {
  authIndex: string;
  disabled?: boolean;
}) {
  const supported = useCodexIdentitySupport();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const previewKey = useAuthStore((s) =>
    JSON.stringify([s.apiBase, s.managementAccessPath, s.connectionGeneration, authIndex])
  );
  if (!supported || !authIndex) return null;
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className={styles.previewButton}
        disabled={disabled}
        title={t('codex_identity.preview')}
        aria-label={t('codex_identity.preview')}
        onClick={() => setOpen(true)}
      >
        <IconEye size={14} />
        {t('codex_identity.preview_short')}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('codex_identity.preview')}
        width={760}
      >
        {open && <IdentityPreviewContent key={previewKey} authIndex={authIndex} />}
      </Modal>
    </>
  );
}

function IdentityPreviewContent({ authIndex }: { authIndex: string }) {
  const { t } = useTranslation();
  const [data, setData] = useState<CodexIdentityPreviewResult>();
  const [error, setError] = useState('');
  useEffect(() => {
    const c = new AbortController();
    const connection = apiClient.captureConnection();
    apiClient
      .postAtConnection<CodexIdentityPreviewResult>(
        connection,
        '/auth-files/codex/identity/preview',
        { auth_index: authIndex },
        { signal: c.signal }
      )
      .then((v) => {
        if (!c.signal.aborted) setData(v);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => c.abort();
  }, [authIndex]);
  return (
    <div className={styles.preview}>
      {error ? (
        <div role="alert" className="error-box">
          {error}
        </div>
      ) : !data ? (
        <div role="status">{t('common.loading')}</div>
      ) : (
        <>
          <strong>
            {t('codex_identity.priority', { priority: data.priority })} ·{' '}
            {t(`codex_identity.reason.${data.reason}`)}
          </strong>
          <dl className={styles.policy}>
            {codexIdentityFields.map((key) => (
              <Fragment key={key}>
                <dt>{t(`codex_identity.${key}`)}</dt>
                <dd>
                  {typeof data.policy[key] === 'boolean'
                    ? t(data.policy[key] ? 'codex_identity.on' : 'codex_identity.off')
                    : key === 'fingerprint-mode'
                      ? t(`auth_files.codex_fingerprint_modes.${data.policy[key]}`)
                      : key === 'turn-state-policy'
                        ? t(`codex_identity.turn.${data.policy[key]}`)
                        : String(data.policy[key] ?? '—') || '—'}
                  <span className={styles.source}>
                    {t(`codex_identity.source.${data.sources[key] ?? 'global'}`)}
                  </span>
                </dd>
              </Fragment>
            ))}
          </dl>
          {data.policy['enforce-software-identity'] && (
            <dl className={styles.policy}>
              {Object.entries(data.software).map(([key, value]) => (
                <Fragment key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>
          )}
          <div className={styles.hint}>
            {t('codex_identity.version', { version: data.version })}
            <br />
            {t('codex_identity.protected', { fields: data.protected_fields.join(', ') || '—' })}
            <br />
            {t('codex_identity.migration')}
          </div>
        </>
      )}
    </div>
  );
}
