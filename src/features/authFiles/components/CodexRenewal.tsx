import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCheck, IconChevronRight, IconRefreshCw } from '@/components/ui/icons';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/utils/format';
import type { AuthFileItem } from '@/types/authFile';
import {
  codexRenewalIssue,
  codexSignInRequired,
  codexTarget,
  isCodexOAuthFile,
  normalizeCodexRenewal,
  renewalTimestamp,
} from '../codexRenewal';
import styles from './CodexRenewal.module.scss';

export type CodexRenewalActions = {
  open: (file: AuthFileItem) => void;
  refresh: () => Promise<unknown>;
  disabled: boolean;
};

function dateText(time: number | undefined, fallback: string, locale: string) {
  return time ? (
    <time dateTime={new Date(time).toISOString()}>{formatDateTime(new Date(time), locale)}</time>
  ) : (
    fallback
  );
}

export function CodexRenewal({
  file,
  actions,
}: {
  file: AuthFileItem;
  actions?: CodexRenewalActions;
}) {
  const { t, i18n } = useTranslation();
  const summaryId = useId();
  const [expanded, setExpanded] = useState(false);
  const [refresh, setRefresh] = useState<'busy' | 'failed'>();
  if (!isCodexOAuthFile(file)) return null;
  const info = normalizeCodexRenewal(file);
  const lastRefresh = renewalTimestamp(
    file.last_refresh ?? file.last_refresh_at ?? file.lastRefresh
  );
  const hasDetails = Object.keys(info).some((key) => key !== 'codex_reauthorize_supported');
  if (
    !hasDetails &&
    !info.codex_reauthorize_supported &&
    !file.access_token_expires_at &&
    !file.token_expires_at &&
    !lastRefresh &&
    file.auth_mode !== 'oauth' &&
    file.authMode !== 'oauth'
  )
    return null;
  const label = (key: string) => t('codex_renewal.' + key);
  const issue = codexRenewalIssue(file);
  const required = codexSignInRequired(file);
  const state =
    (required ? issue : info.renewal_state) ?? issue ?? info.recovery_stage ?? 'unknown';
  const target = codexTarget(file);
  const error = info.refresh_error;
  const disabled = actions?.disabled || refresh === 'busy';
  const open = target && actions && (
    <Button
      variant={required ? 'primary' : 'secondary'}
      size="sm"
      disabled={disabled}
      aria-haspopup="dialog"
      onClick={() => actions.open(file)}
    >
      {label('reauthorize')}
    </Button>
  );
  const reload = async () => {
    if (!actions || disabled) return;
    setRefresh('busy');
    try {
      await actions.refresh();
      setRefresh(undefined);
    } catch {
      setRefresh('failed');
    }
  };
  const evidence = [
    ['adoption', info.adopted],
    ['inference', info.inference_verified],
    ['renewal', info.renewal_verified],
  ] as const;

  return (
    <section className={styles.renewal} data-warning={!!issue} aria-label={label('title')}>
      <div className={styles.summary}>
        <button
          type="button"
          className={styles.disclosure}
          aria-expanded={expanded}
          aria-controls={expanded ? summaryId : undefined}
          onClick={() => setExpanded(!expanded)}
        >
          <IconChevronRight size={15} aria-hidden="true" />
          <span>{label('title')}</span>
          <strong>{label(state)}</strong>
        </button>
        {required && open}
      </div>
      {expanded && (
        <div id={summaryId} className={styles.details}>
          <dl className={styles.times}>
            <dt>{label('expires')}</dt>
            <dd>
              {dateText(
                renewalTimestamp(info.access_token_expires_at ?? file.token_expires_at),
                label('unknown'),
                i18n.language
              )}
            </dd>
            <dt>{label('last_renewal')}</dt>
            <dd>
              {dateText(
                renewalTimestamp(info.renewal_verified_at),
                label('unknown'),
                i18n.language
              )}
            </dd>
            {lastRefresh && (
              <>
                <dt>{label('last_refresh')}</dt>
                <dd>{dateText(lastRefresh, label('unknown'), i18n.language)}</dd>
              </>
            )}
            <dt>{label('refresh_after')}</dt>
            <dd>
              {dateText(renewalTimestamp(info.next_refresh_after), label('unknown'), i18n.language)}
            </dd>
            {info.recovery_stage && (
              <>
                <dt>{label('stage')}</dt>
                <dd>{label(info.recovery_stage)}</dd>
              </>
            )}
          </dl>
          {evidence.some(([, value]) => typeof value === 'boolean') && (
            <ul className={styles.evidence}>
              {evidence.map(([key, value]) => (
                <li key={key} data-confirmed={value}>
                  <span aria-hidden="true">{value === true && <IconCheck size={12} />}</span>
                  {label(key)}
                  <small>
                    {label(value === true ? 'confirmed' : value === false ? 'pending' : 'unknown')}
                  </small>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <div className={styles.failure}>
              <strong>{label('refresh_error')}</strong>
              <span>
                {[error.http_status && 'HTTP ' + error.http_status, error.code, error.stage]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {error.message && <p>{error.message}</p>}
            </div>
          )}
          {issue === 'refresh_outcome_unknown' ? (
            <p>{label('unknown_hint')}</p>
          ) : required ? (
            <p>{label('sign_in_hint')}</p>
          ) : issue === 'retry_scheduled' ? (
            <p>{label('retry_hint')}</p>
          ) : issue === 'quota_blocked' ? (
            <p>{label('quota_hint')}</p>
          ) : null}
          {!target && (
            <p className="hint">
              {label(info.codex_reauthorize_supported === undefined ? 'legacy' : 'unsupported')}
            </p>
          )}
          {actions && (
            <div className={styles.actions}>
              {!required && open}
              <Button
                size="sm"
                variant="ghost"
                loading={refresh === 'busy'}
                disabled={disabled}
                onClick={() => void reload()}
              >
                <IconRefreshCw size={14} aria-hidden="true" /> {label('refresh')}
              </Button>
            </div>
          )}
          {refresh === 'failed' && (
            <p className={styles.error} role="alert">
              {label('refresh_failed')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
