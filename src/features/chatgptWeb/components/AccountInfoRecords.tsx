import { Component, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { IconRefreshCw, IconTrash2 } from '@/components/ui/icons';
import { shortCredentialId } from '@/features/authFiles/components/credentialLabels';
import type {
  ChatGptWebAccountInfoDiagnosticRecord,
  ChatGptWebAccountInfoDiagnosticsSnapshot,
  ChatGptWebAccountInfoRawQuotaRecord,
  ChatGptWebAccountInfoRawQuotaSnapshot,
} from '@/types';
import { formatDateTime } from '@/utils/format';
import type { AccountInfoRecordsView } from './useAccountInfoRecords';
import styles from './ChatGptWebSentinelPanel.module.scss';

type DiagnosticContentBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode;
  resetKey: unknown;
};

class DiagnosticContentBoundary extends Component<
  DiagnosticContentBoundaryProps,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: DiagnosticContentBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function DiagnosticRecord({ record }: { record: ChatGptWebAccountInfoDiagnosticRecord }) {
  const { t } = useTranslation();
  const remainingRange = (() => {
    if (typeof record.last_remaining !== 'number') return '';
    if (
      typeof record.min_remaining === 'number' &&
      typeof record.max_remaining === 'number' &&
      record.min_remaining !== record.max_remaining
    ) {
      return `${record.min_remaining} – ${record.max_remaining} (${t(
        'chatgpt_web.account_info.diagnostics.latest_value',
        { value: record.last_remaining }
      )})`;
    }
    return String(record.last_remaining);
  })();
  const candidateFields: Array<[string, string | number]> = [
    ['phase', record.phase],
    ['stage', record.stage],
    ['reason', record.reason],
    ['error_type', record.error_type ?? ''],
    ['http_status', record.http_status ?? ''],
    ['content_type', record.content_type ?? ''],
    [
      'cloudflare',
      typeof record.cloudflare === 'boolean'
        ? t(record.cloudflare ? 'common.yes' : 'common.no')
        : '',
    ],
    ['body_kind', record.body_kind ?? ''],
    ['accounts_kind', record.accounts_kind ?? ''],
    [
      'limits_progress',
      record.limits_progress_kind
        ? `${record.limits_progress_kind} (${record.limits_progress_count ?? 0})`
        : '',
    ],
    [
      'image_quota_feature_present',
      typeof record.image_quota_feature_present === 'boolean'
        ? t(record.image_quota_feature_present ? 'common.yes' : 'common.no')
        : '',
    ],
    ['image_quota_remaining_kind', record.image_quota_remaining_kind ?? ''],
    ['remaining_range', remainingRange],
    [
      'image_quota_reset_after',
      record.image_quota_reset_after ? formatDateTime(record.image_quota_reset_after) : '',
    ],
    ['error_envelope_kind', record.error_envelope_kind ?? ''],
    ['response_bytes', record.response_bytes],
    ['content_length', record.content_length ?? ''],
    ['upstream_error_code', record.upstream_error_code ?? ''],
    ['error_message', record.error_message ?? ''],
    ['first_seen', formatDateTime(record.first_seen)],
    ['last_seen', formatDateTime(record.last_seen)],
    ['last_auth_index', record.last_auth_index ?? ''],
    ['last_attempt', record.last_attempt ?? ''],
  ];
  const fields = candidateFields.filter(([, value]) => value !== '');

  return (
    <article className={styles.diagnosticRecord}>
      <header>
        <div>
          <strong>{record.reason}</strong>
          <span>
            {record.phase} · {record.stage}
          </span>
        </div>
        <span className={styles.diagnosticCount}>
          {t('chatgpt_web.account_info.diagnostics.count', { count: record.count })}
        </span>
      </header>
      <dl className={styles.diagnosticDetails}>
        {fields.map(([key, value]) => (
          <div key={key} data-field={key}>
            <dt>{t(`chatgpt_web.account_info.diagnostics.fields.${key}`)}</dt>
            <dd title={key === 'last_auth_index' ? String(value) : undefined}>
              {key === 'last_auth_index'
                ? record.last_auth_name || shortCredentialId(String(value))
                : value}
            </dd>
          </div>
        ))}
      </dl>
      {record.response_body ? (
        <>
          <div className={styles.diagnosticBodyLabel}>
            {t('chatgpt_web.account_info.diagnostics.fields.response_body')}
            {record.response_body_truncated
              ? ` · ${t('chatgpt_web.account_info.diagnostics.response_body_truncated')}`
              : ''}
          </div>
          <pre className={styles.rawQuotaBody}>{record.response_body}</pre>
        </>
      ) : null}
    </article>
  );
}

function RawQuotaRecord({ record }: { record: ChatGptWebAccountInfoRawQuotaRecord }) {
  const { t } = useTranslation();
  const parsedQuota = record.parsed_quota;
  return (
    <article className={styles.diagnosticRecord}>
      <header>
        <div>
          <strong>{formatDateTime(record.captured_at)}</strong>
          <span title={record.auth_index}>
            {t('usage_stats.credential_name')}{' '}
            {record.auth_name || shortCredentialId(record.auth_index)}
          </span>
        </div>
        <span className={styles.diagnosticCount}>
          {record.http_status ?? t('chatgpt_web.account_info.raw_quota.unknown_status')}
        </span>
      </header>
      <dl className={styles.diagnosticDetails}>
        <div>
          <dt>{t('chatgpt_web.account_info.raw_quota.fields.attempt')}</dt>
          <dd>{record.attempt ?? '—'}</dd>
        </div>
        <div>
          <dt>{t('chatgpt_web.account_info.raw_quota.fields.content_type')}</dt>
          <dd>{record.content_type || '—'}</dd>
        </div>
        <div>
          <dt>{t('chatgpt_web.account_info.raw_quota.fields.response_bytes')}</dt>
          <dd>{record.response_bytes}</dd>
        </div>
        <div>
          <dt>{t('chatgpt_web.account_info.raw_quota.fields.remaining')}</dt>
          <dd>{parsedQuota ? parsedQuota.remaining : '—'}</dd>
        </div>
        <div>
          <dt>{t('chatgpt_web.account_info.raw_quota.fields.reset_at')}</dt>
          <dd>{parsedQuota?.reset_at ? formatDateTime(parsedQuota.reset_at) : '—'}</dd>
        </div>
        <div>
          <dt>{t('chatgpt_web.account_info.raw_quota.fields.parse_error')}</dt>
          <dd>{record.parse_error || '—'}</dd>
        </div>
      </dl>
      <pre className={styles.rawQuotaBody}>{record.body}</pre>
      {record.truncated ? (
        <p className={styles.rawQuotaNotice}>{t('chatgpt_web.account_info.raw_quota.truncated')}</p>
      ) : null}
    </article>
  );
}

type RecordDisclosureProps = {
  kind: 'diagnostics' | 'raw_quota';
  state: AccountInfoRecordsView;
  summary: string;
  disabled: boolean;
  canClear: boolean;
  children: ReactNode;
};

function RecordDisclosure({
  kind,
  state,
  summary,
  disabled,
  canClear,
  children,
}: RecordDisclosureProps) {
  const { t } = useTranslation();
  const prefix = `chatgpt_web.account_info.${kind}`;
  const {
    snapshot,
    supported,
    expanded,
    onExpandedChange,
    loading,
    clearing,
    refresh,
    clear,
    error,
  } = state;
  return (
    <ConfigDisclosure
      id={
        kind === 'diagnostics'
          ? 'config-chatgpt-web-account-info-diagnostics'
          : 'config-chatgpt-web-account-info-raw-quota'
      }
      title={t(`${prefix}.title`)}
      description={t(`${prefix}.description`)}
      summary={summary}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      actions={
        expanded && supported ? (
          <div className={styles.diagnosticsActions}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={loading}
              disabled={disabled || clearing}
              onClick={refresh}
            >
              <IconRefreshCw size={15} />
              {t('common.refresh')}
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={clearing}
              disabled={disabled || loading || !canClear}
              onClick={clear}
            >
              <IconTrash2 size={15} />
              {t(`${prefix}.clear_button`)}
            </Button>
          </div>
        ) : undefined
      }
    >
      <DiagnosticContentBoundary
        resetKey={snapshot}
        fallback={
          <div className={styles.statusEmpty} role="alert">
            <span>{t(`${prefix}.load_failed`)}</span>
          </div>
        }
      >
        <div className={styles.diagnosticsContent} aria-busy={loading}>
          {!supported ? (
            <div className={styles.statusEmpty}>
              <span>{t(`${prefix}.unsupported`)}</span>
            </div>
          ) : error ? (
            <div className={styles.statusEmpty} role="alert">
              <span>
                {t(`${prefix}.load_failed`)}: {error}
              </span>
            </div>
          ) : !snapshot ? (
            <div className={styles.statusEmpty}>
              {loading ? <LoadingSpinner size={18} /> : null}
              <span>{t(`${prefix}.loading`)}</span>
            </div>
          ) : (
            children
          )}
        </div>
      </DiagnosticContentBoundary>
    </ConfigDisclosure>
  );
}

type RecordsProps<
  T extends ChatGptWebAccountInfoDiagnosticsSnapshot | ChatGptWebAccountInfoRawQuotaSnapshot,
> = {
  state: AccountInfoRecordsView<T>;
  enabled: boolean;
  disabled: boolean;
};

export function AccountInfoDiagnostics({
  state,
  enabled,
  disabled,
}: RecordsProps<ChatGptWebAccountInfoDiagnosticsSnapshot>) {
  const { t } = useTranslation();
  const { snapshot: diagnostics, supported: diagnosticsSupported } = state;
  const diagnosticRecords = Array.isArray(diagnostics?.records) ? diagnostics.records : [];
  const diagnosticsSummary = diagnostics
    ? t('chatgpt_web.account_info.diagnostics.summary_counts', {
        unique: diagnostics.unique_count,
        total: diagnostics.total_count,
        evicted: diagnostics.evicted_count,
      })
    : t(
        diagnosticsSupported
          ? enabled
            ? 'chatgpt_web.account_info.diagnostics.summary_enabled'
            : 'chatgpt_web.account_info.diagnostics.summary_disabled'
          : 'chatgpt_web.account_info.diagnostics.summary_unsupported'
      );
  return (
    <RecordDisclosure
      kind="diagnostics"
      state={state}
      summary={diagnosticsSummary}
      disabled={disabled}
      canClear={!!diagnostics && diagnostics.total_count !== 0}
    >
      {state.expanded && diagnostics ? (
        <>
          <dl className={styles.diagnosticsStats}>
            {[
              ['unique_count', diagnostics.unique_count],
              ['total_count', diagnostics.total_count],
              ['evicted_count', diagnostics.evicted_count],
              ['capacity', diagnostics.capacity],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{t(`chatgpt_web.account_info.diagnostics.stats.${key}`)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {diagnosticRecords.length === 0 ? (
            <div className={styles.statusEmpty}>
              <span>{t('chatgpt_web.account_info.diagnostics.empty')}</span>
            </div>
          ) : (
            <div className={styles.diagnosticsList}>
              {diagnosticRecords.map((record, index) => (
                <DiagnosticRecord
                  key={record?.id ?? `invalid-diagnostic-${index}`}
                  record={record}
                />
              ))}
            </div>
          )}
        </>
      ) : null}
    </RecordDisclosure>
  );
}

export function AccountInfoRawQuota({
  state,
  enabled,
  disabled,
}: RecordsProps<ChatGptWebAccountInfoRawQuotaSnapshot>) {
  const { t } = useTranslation();
  const { snapshot: rawQuota, supported: rawQuotaSupported } = state;
  const rawQuotaRecords = Array.isArray(rawQuota?.records) ? rawQuota.records : [];
  const rawQuotaSummary = rawQuota
    ? t('chatgpt_web.account_info.raw_quota.summary_counts', {
        count: rawQuotaRecords.length,
        bytes: rawQuota.total_bytes,
        evicted: rawQuota.evicted_count,
      })
    : t(
        rawQuotaSupported
          ? enabled
            ? 'chatgpt_web.account_info.raw_quota.summary_enabled'
            : 'chatgpt_web.account_info.raw_quota.summary_disabled'
          : 'chatgpt_web.account_info.raw_quota.summary_unsupported'
      );
  return (
    <RecordDisclosure
      kind="raw_quota"
      state={state}
      summary={rawQuotaSummary}
      disabled={disabled}
      canClear={!!rawQuota && rawQuotaRecords.length > 0}
    >
      {state.expanded && rawQuota ? (
        <>
          <dl className={styles.diagnosticsStats}>
            {[
              ['records', rawQuotaRecords.length],
              ['total_bytes', rawQuota.total_bytes],
              ['evicted_count', rawQuota.evicted_count],
              ['capacity', rawQuota.capacity],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{t(`chatgpt_web.account_info.raw_quota.stats.${key}`)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {rawQuotaRecords.length === 0 ? (
            <div className={styles.statusEmpty}>
              <span>{t('chatgpt_web.account_info.raw_quota.empty')}</span>
            </div>
          ) : (
            <div className={styles.diagnosticsList}>
              {rawQuotaRecords.map((record, index) => (
                <RawQuotaRecord
                  key={
                    record
                      ? `${record.auth_index}:${record.captured_at}`
                      : `invalid-raw-quota-${index}`
                  }
                  record={record}
                />
              ))}
            </div>
          )}
        </>
      ) : null}
    </RecordDisclosure>
  );
}
