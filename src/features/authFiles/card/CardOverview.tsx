import type { TFunction } from 'i18next';
import type { AuthFileItem } from '@/types';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { ProviderStatusBar } from '@/components/providers/ProviderStatusBar';
import { formatFileSize } from '@/utils/format';
import { normalizeAuthIndex } from '@/utils/usage';
import {
  formatModified,
  getAuthFileIcon,
  getTypeColor,
  getTypeLabel,
  parsePriorityValue,
  resolveAuthFileStats,
} from '../constants';
import { ChannelAccountDetails } from '../components/ChannelAccountDetails';
import { CredentialCaptureLink } from '../components/CredentialCaptureLink';
import { credentialLabel } from '@/domain/credentials/labels';
import { AuthFileQuotaSection } from '../components/AuthFileQuotaSection';
import { CodexQuotaObservationPanel } from '../components/CodexQuotaObservationPanel';
import { AuthFileUsageStatsPanel } from '../components/AuthFileUsageStatsPanel';
import type { CardHealth, CardProvider } from './cardState';
import type { AuthFileCardProps } from './types';
import styles from '@/styles/views/AuthFilesPage.module.scss';

const badgeClasses = {
  warning: styles.stateBadgeWarning,
  virtual: styles.stateBadgeVirtual,
  disabled: styles.stateBadgeDisabled,
  active: styles.stateBadgeActive,
};

export function describeCardIdentity(file: AuthFileItem, providerKey: string, t: TFunction) {
  const authIndexKey = normalizeAuthIndex(file.auth_index ?? file.authIndex);
  const typeLabel = getTypeLabel(t, providerKey);
  return { authIndexKey, typeLabel, name: credentialLabel(file, typeLabel, authIndexKey) };
}

export function renderCardHeader(
  {
    file,
    compact,
    selected,
    onToggleSelect,
    resolvedTheme,
  }: Pick<AuthFileCardProps, 'file' | 'compact' | 'selected' | 'onToggleSelect' | 'resolvedTheme'>,
  { providerKey, isRuntimeOnly, isRetiredGeminiCli }: CardProvider,
  { authIndexKey, typeLabel, name }: ReturnType<typeof describeCardIdentity>,
  health: CardHealth,
  t: TFunction
) {
  const typeColor = getTypeColor(providerKey, resolvedTheme);
  const providerIcon = getAuthFileIcon(providerKey, resolvedTheme);
  const providerStyle = {
    backgroundColor: typeColor.bg,
    color: typeColor.text,
    ...(typeColor.border ? { border: typeColor.border } : {}),
  };
  const noteValue = typeof file.note === 'string' ? file.note.trim() : '';
  return (
    <div className={styles.cardHeader}>
      {onToggleSelect && !isRuntimeOnly && !isRetiredGeminiCli && (
        <SelectionCheckbox
          checked={selected}
          onChange={() => onToggleSelect(file.name)}
          className={styles.cardSelection}
          ariaLabel={selected ? t('auth_files.batch_deselect') : t('auth_files.batch_select_all')}
          title={selected ? t('auth_files.batch_deselect') : t('auth_files.batch_select_all')}
        />
      )}
      <div className={styles.providerAvatar} style={providerStyle}>
        {providerIcon ? (
          <img src={providerIcon} alt="" className={styles.providerAvatarImage} />
        ) : (
          <span className={styles.providerAvatarFallback}>
            {typeLabel.slice(0, 1).toUpperCase()}
          </span>
        )}
      </div>
      <div className={styles.cardHeaderContent}>
        <div className={styles.cardBadgeRow}>
          <span className={styles.typeBadge} style={providerStyle}>
            {typeLabel}
          </span>
          <span className={`${styles.stateBadge} ${badgeClasses[health.tone]}`}>
            {health.label}
          </span>
          <CredentialCaptureLink authIndex={authIndexKey} />
        </div>
        <span className={styles.fileName} title={[name, authIndexKey].filter(Boolean).join(' · ')}>
          {name}
        </span>
        {!compact &&
          (providerKey === 'devin' || providerKey === 'meta' || providerKey === 'copilot') && (
            <ChannelAccountDetails provider={providerKey} file={file} />
          )}
        {!compact && noteValue && (
          <div className={styles.noteText} title={noteValue}>
            <span className={styles.noteLabel}>{t('auth_files.note_display')}</span>
            <span className={styles.noteValue}>{noteValue}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function renderFileMetadata(file: AuthFileItem, compact: boolean, t: TFunction) {
  const modified = formatModified(file);
  const priorityValue = parsePriorityValue(file.priority);
  return (
    <div className={`${styles.cardMeta} ${compact ? styles.cardMetaCompact : ''}`}>
      {typeof file.size === 'number' && (
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{t('auth_files.file_size')}</span>
          <span className={styles.metaValue}>{formatFileSize(file.size)}</span>
        </div>
      )}
      {modified !== '-' && (
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{t('auth_files.file_modified')}</span>
          <span className={styles.metaValue}>{modified}</span>
        </div>
      )}
      <div className={`${styles.metaItem} ${styles.priorityBadge}`}>
        <span className={styles.metaLabel}>{t('auth_files.priority_display')}</span>
        <span className={`${styles.metaValue} ${styles.priorityValue}`}>{priorityValue ?? 0}</span>
      </div>
    </div>
  );
}

type InsightsProps = Pick<
  AuthFileCardProps,
  | 'file'
  | 'keyStats'
  | 'compact'
  | 'disableControls'
  | 'statusUpdating'
  | 'quotaSource'
  | 'usageSummaryCache'
  | 'usageLoading'
  | 'statusBarCache'
>;

export function renderCardInsights(
  props: InsightsProps,
  { providerKey, quotaType, isRuntimeOnly }: CardProvider,
  authIndexKey: string | null,
  t: TFunction
) {
  const { file, compact, disableControls, statusUpdating, usageLoading } = props;
  const fileStats = resolveAuthFileStats(file, props.keyStats);
  const statusData = authIndexKey ? props.statusBarCache.get(authIndexKey) : undefined;
  const usageSummary = authIndexKey ? props.usageSummaryCache.get(authIndexKey) : undefined;
  const showQuotaLayout = !isRuntimeOnly && !compact;
  return (
    <div className={`${styles.cardInsights} ${compact ? styles.cardInsightsCompact : ''}`}>
      <div className={`${styles.cardStats} ${compact ? styles.cardStatsCompact : ''}`}>
        <div className={`${styles.statPill} ${styles.statSuccess}`}>
          <span className={styles.statLabel}>{t('stats.success')}</span>
          <span className={styles.statValue}>{fileStats.success}</span>
        </div>
        <div className={`${styles.statPill} ${styles.statFailure}`}>
          <span className={styles.statLabel}>{t('stats.failure')}</span>
          <span className={styles.statValue}>{fileStats.failure}</span>
        </div>
      </div>

      {statusData && statusData.totalSuccess + statusData.totalFailure > 0 && (
        <div className={`${styles.statusPanel} ${compact ? styles.statusPanelCompact : ''}`}>
          <div className={styles.statusPanelLabel}>
            <span>{t('auth_files.health_status_label')}</span>
          </div>
          <ProviderStatusBar statusData={statusData} styles={styles} />
        </div>
      )}

      <AuthFileUsageStatsPanel summary={usageSummary} loading={usageLoading} compact={compact} />

      {providerKey === 'codex' && (
        <CodexQuotaObservationPanel file={props.quotaSource ?? file} compact={compact} />
      )}

      {showQuotaLayout && quotaType && (
        <AuthFileQuotaSection
          file={file}
          quotaType={quotaType}
          disableControls={disableControls}
          statusUpdating={statusUpdating[file.name] === true}
        />
      )}
    </div>
  );
}
