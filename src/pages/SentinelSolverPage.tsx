import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useAuthStore } from '@/stores';
import { sentinelEndpointURL } from '@/features/chatgptWeb/sentinelRemote';
import type { SentinelSolverSnapshot } from '@/types/sentinelCompute';
import { SentinelCompatibilityEditor } from '@/features/chatgptWeb/components/SentinelCompatibilityEditor';
import { numericFields, useSolverSettings } from '@/features/chatgptWeb/useSolverSettings';
import styles from '@/features/chatgptWeb/components/ChatGptWebSentinelPanel.module.scss';

export function SentinelSolverPage() {
  const { t } = useTranslation();
  const apiBase = useAuthStore((state) => state.apiBase);
  const {
    draft,
    rules,
    setRules,
    busy,
    valid,
    canSave,
    update,
    status,
    message,
    blocked,
    refresh,
    save,
    reload,
  } = useSolverSettings();
  const notice = message && (
    <p className={blocked ? styles.validationError : undefined} role={blocked ? 'alert' : 'status'}>
      {t(message)}
    </p>
  );
  return (
    <div className={styles.panel}>
      <div className={styles.heading}>
        <div>
          <h2>{t('sentinel_compute.server_title')}</h2>
          <p>{t('sentinel_compute.server_hint')}</p>
        </div>
      </div>
      {!draft && notice}
      {draft && (
        <>
          <Card title={t('sentinel_compute.listener')}>
            <div className={styles.runtimeRow}>
              <strong>{t('sentinel_compute.enabled')}</strong>
              <ToggleSwitch
                checked={draft.enabled}
                onChange={(enabled) => update({ enabled })}
                disabled={busy}
                ariaLabel={t('sentinel_compute.enabled')}
              />
            </div>
            <div className={styles.settingsGrid}>
              <label>
                {t('sentinel_compute.access_path')}
                <input
                  value={draft['access-path']}
                  placeholder="/v1/sentinel"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={busy}
                  onChange={(event) => update({ 'access-path': event.target.value })}
                />
              </label>
            </div>
            <p className="text-secondary">{t('sentinel_compute.access_path_hint')}</p>
            <p className="text-secondary" style={{ overflowWrap: 'anywhere' }}>
              {t('sentinel_compute.endpoint')}:{' '}
              <code>{sentinelEndpointURL(apiBase, draft['access-path'])}</code>
            </p>
            <p className="text-secondary">{t('sentinel_compute.shared_listener_hint')}</p>
            <p className="text-secondary">{t('sentinel_compute.keys_hint')}</p>
            {(draft['api-keys'] ?? []).map((key, index) => (
              <div className={`${styles.settingsGrid} ${styles.solverKeyRow}`} key={index}>
                <label>
                  {t('sentinel_compute.api-key')} {index + 1}
                  <input
                    type="password"
                    autoComplete="off"
                    disabled={busy}
                    value={key}
                    onChange={(event) =>
                      update({
                        'api-keys': draft['api-keys']!.map((entry, at) =>
                          at === index ? event.target.value : entry
                        ),
                      })
                    }
                  />
                </label>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    update({ 'api-keys': draft['api-keys']!.filter((_, at) => at !== index) })
                  }
                >
                  {t('common.delete')}
                </Button>
              </div>
            ))}
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => update({ 'api-keys': [...(draft['api-keys'] ?? []), ''] })}
            >
              {t('sentinel_compute.add_key')}
            </Button>
          </Card>
          <Card title={t('sentinel_compute.resources')}>
            <div className={styles.runtimeRow}>
              <strong>{t('sentinel_compute.server_sdk')}</strong>
              <ToggleSwitch
                checked={draft['sdk-fallback-enabled']}
                disabled={busy}
                onChange={(value) => update({ 'sdk-fallback-enabled': value })}
                ariaLabel={t('sentinel_compute.server_sdk')}
              />
            </div>
            <div className={styles.settingsGrid}>
              {numericFields.map(([key, , min, max]) => (
                <label key={key}>
                  {t(`sentinel_compute.${key}`)}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    disabled={busy}
                    value={Number.isFinite(draft[key]) ? draft[key] : ''}
                    onChange={(event) =>
                      update({
                        [key]: event.target.value === '' ? NaN : Number(event.target.value),
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <p className="text-secondary">{t('sentinel_compute.resources_hint')}</p>
            <SentinelCompatibilityEditor
              draft={rules}
              onChange={setRules}
              disabled={busy}
              supported
            />
          </Card>
          {notice}
          {!valid && <p className={styles.validationError}>{t('sentinel_compute.invalid')}</p>}
          <div className={styles.footerActions}>
            <Button variant="secondary" disabled={busy} onClick={reload}>
              {t('sentinel_compute.reload')}
            </Button>
            <Button disabled={!canSave} onClick={save}>
              {t('common.save')}
            </Button>
          </div>
        </>
      )}
      <Card
        title={t('sentinel_compute.status')}
        extra={
          <Button variant="secondary" disabled={busy} onClick={refresh}>
            {t('sentinel_compute.refresh')}
          </Button>
        }
      >
        <RuntimeStatus status={status} apiBase={apiBase} />
      </Card>
    </div>
  );
}

function RuntimeStatus({
  status,
  apiBase,
}: {
  status: SentinelSolverSnapshot['status'] | undefined;
  apiBase: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      {status?.restart_required && <p role="status">{t('sentinel_compute.restart_required')}</p>}
      {status && (
        <dl className={styles.statusGrid}>
          <div>
            <dt>{t('sentinel_compute.active_endpoint')}</dt>
            <dd style={{ overflowWrap: 'anywhere' }}>
              {sentinelEndpointURL(apiBase, status.access_path)}
            </dd>
          </div>
          <div>
            <dt>{t('sentinel_compute.running')}</dt>
            <dd>{String(status.running)}</dd>
          </div>
          {Object.entries(status.runtime)
            .filter(([key]) => !['sdk', 'limits', 'instance', 'protocol', 'enabled'].includes(key))
            .map(([key, value]) => (
              <div key={key}>
                <dt>{t(`sentinel_compute.${key}`, { defaultValue: key })}</dt>
                <dd>{String(value)}</dd>
              </div>
            ))}
          <div>
            <dt>SDK</dt>
            <dd>{status.runtime.sdk?.sdk_version || '-'}</dd>
          </div>
        </dl>
      )}
    </>
  );
}
