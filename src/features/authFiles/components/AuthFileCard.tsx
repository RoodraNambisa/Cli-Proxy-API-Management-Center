import { useTranslation } from 'react-i18next';
import { TierSummary } from '@/components/providers/ServiceTierPolicy';
import { Button } from '@/components/ui/Button';
import { TrafficSummary } from '@/features/traffic/TrafficSummary';
import { AuthFileStateStatus } from './AuthFileStateStatus';
import { AuthFileProxyStatus } from './AuthFileProxyStatus';
import { AuthFileErrorHistory } from './AuthFileErrorHistory';
import { AuthFileResponseModelStatus } from './AuthFileResponseModelStatus';
import type { QuotaProviderType } from '../constants';
import type { AuthFileCardProps } from '../card/types';
import {
  describeCardProvider,
  describeCardHealth,
  readLifecycle,
  describeWebLifecycle,
} from '../card/cardState';
import {
  describeCardIdentity,
  renderCardHeader,
  renderCardInsights,
  renderFileMetadata,
} from '../card/CardOverview';
import { renderCodexSettings, renderXaiSettings } from '../card/ProviderSettings';
import { renderChatGptWebPanel } from '../card/ChatGptWebPanel';
import { renderCooldowns, renderHealthNotice } from '../card/CardNotices';
import { renderCardActions } from '../card/CardActions';
import styles from '@/styles/views/AuthFilesPage.module.scss';

export type { AuthFileCardProps } from '../card/types';

const providerClasses: Record<QuotaProviderType, string> = {
  antigravity: styles.antigravityCard,
  claude: styles.claudeCard,
  codex: styles.codexCard,
  kimi: styles.kimiCard,
  xai: styles.xaiCard,
};

export function AuthFileCard(props: AuthFileCardProps) {
  const { t } = useTranslation();
  const { file, compact, selected, disableControls, onTargetCredential } = props;
  const provider = describeCardProvider(file, props.quotaFilterType);
  const { providerKey, quotaType, isRetiredGeminiCli } = provider;
  const providerCardClass = quotaType ? providerClasses[quotaType] : '';
  const identity = describeCardIdentity(file, providerKey, t);
  const { name, authIndexKey } = identity;
  const lifecycle = readLifecycle(file);
  const web = provider.isChatGptWeb ? describeWebLifecycle(file, lifecycle, t) : undefined;
  const health = describeCardHealth(file, provider, web, t);
  const reloginBusy = props.chatGptWebReloginUpdating?.[file.name] === true;
  const detailsDisabled = disableControls || isRetiredGeminiCli;

  return (
    <div
      className={`${styles.fileCard} ${compact ? styles.fileCardCompact : ''} ${providerCardClass} ${selected ? styles.fileCardSelected : ''} ${file.disabled ? styles.fileCardDisabled : ''}`}
    >
      <div className={styles.fileCardLayout}>
        <div className={styles.fileCardMain}>
          {renderCardHeader(props, provider, identity, health, t)}
          {props.trafficVisible !== false && (
            <TrafficSummary
              value={props.traffic}
              stale={props.trafficStale}
              unsupported={props.trafficUnsupported}
              credential
            />
          )}

          {onTargetCredential && authIndexKey && !isRetiredGeminiCli && (
            <button
              type="button"
              className={styles.credentialTargetLink}
              onClick={() => onTargetCredential(file)}
              disabled={disableControls}
              title={t('credential_target.title')}
              aria-label={`${t('credential_target.title')}: ${name}`}
            >
              <span>{t('credential_target.title')}</span>
              {file.routing_alias && <strong>{String(file.routing_alias)}</strong>}
            </button>
          )}

          {renderFileMetadata(file, compact, t)}
          {file.fill_order && props.onReorder && (
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>{t('fill_order.position')}</span>
              <span className={styles.metaValue}>{file.fill_order.position}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={disableControls}
                onClick={() => props.onReorder?.(file)}
              >
                {t('fill_order.adjust')}
              </Button>
            </div>
          )}
          <TierSummary file={file} />
          <AuthFileProxyStatus
            file={file}
            disabled={detailsDisabled}
            traffic={props.traffic}
            trafficStale={props.trafficStale}
          />
          <AuthFileStateStatus file={file} disabled={detailsDisabled} />
          <AuthFileResponseModelStatus file={file} disabled={detailsDisabled} />

          {providerKey === 'codex' && renderCodexSettings(props, provider.isRetainedCodex, t)}
          {provider.isXai && renderXaiSettings(props, t)}
          {web && renderChatGptWebPanel(props, web, reloginBusy, t)}
          {renderCooldowns(props, provider, lifecycle, web?.imageQuotaState, t)}
          {renderHealthNotice(file, health, t)}
          <AuthFileErrorHistory file={file} disabled={detailsDisabled} />
        </div>
        {renderCardInsights(props, provider, authIndexKey, t)}
        {renderCardActions(props, provider, reloginBusy, t)}
      </div>
    </div>
  );
}
