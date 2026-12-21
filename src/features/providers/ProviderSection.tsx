import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { ProviderList } from '@/components/providers/ProviderList';
import { ProviderStatusBar } from '@/components/providers/ProviderStatusBar';
import {
  collectOpenAIProviderUsageDetails,
  collectUsageDetailsForIdentity,
  getOpenAIProviderKey,
  getProviderConfigKey,
} from '@/components/providers/utils';
import type { ProviderKeyConfig } from '@/types';
import { calculateStatusBarData, type KeyStats } from '@/utils/usage';
import type { UsageDetailsByAuthIndex, UsageDetailsBySource } from '@/utils/usageIndex';
import styles from '@/styles/views/AiProvidersPage.module.scss';
import { ProviderSummary } from './ProviderSummary';
import {
  initialFilters,
  isDisabled,
  isOpenAI,
  type Family,
  type Filters,
  type Provider,
} from './workspace';

export interface SectionProps<T = ProviderKeyConfig> {
  configs: T[];
  indices?: number[];
  filters?: Filters;
  compactEmpty?: boolean;
  keyStats: KeyStats;
  usageDetailsBySource: UsageDetailsBySource;
  usageDetailsByAuthIndex: UsageDetailsByAuthIndex;
  loading: boolean;
  disableControls: boolean;
  isSwitching: boolean;
  onAdd: () => void;
  onEdit: (index: number) => void;
  onDelete: (index: number) => void;
}

export interface NativeSectionProps extends SectionProps {
  onToggle: (index: number, enabled: boolean) => void;
}

interface ProviderSectionProps extends SectionProps<Provider> {
  family: Family | 'xai';
  icon?: string;
  onToggle?: NativeSectionProps['onToggle'];
}

function InteractionsEndpoints() {
  const { t } = useTranslation();
  return (
    <details className={styles.details}>
      <summary>{t('provider_workspace.endpoints')}</summary>
      <div className={styles.endpointList}>
        <div className={styles.endpointRow}>
          <code>POST /v1/interactions</code>
          <span className={styles.endpointBadge}>
            {t('ai_providers.interactions_endpoint_recommended')}
          </span>
          <span>{t('ai_providers.interactions_endpoint_stable_desc')}</span>
        </div>
        <div className={styles.endpointRow}>
          <code>POST /v1beta/interactions</code>
          <span>{t('ai_providers.interactions_endpoint_beta_desc')}</span>
        </div>
      </div>
    </details>
  );
}

export function ProviderSection({
  family,
  icon,
  configs,
  filters = initialFilters,
  indices,
  compactEmpty,
  loading,
  disableControls,
  isSwitching,
  keyStats,
  usageDetailsBySource,
  usageDetailsByAuthIndex,
  onAdd,
  onEdit,
  onDelete,
  onToggle,
}: ProviderSectionProps) {
  const { t } = useTranslation();
  const actionsDisabled = disableControls || loading || isSwitching;
  const title = t(`ai_providers.${family}_title`);
  const label = (item: Provider, index: number) =>
    (isOpenAI(item) ? item.name : item.channelName) ||
    `${t(`ai_providers.${family}_item_title`)} #${index + 1}`;
  const statusBars = useMemo(() => {
    if (!usageDetailsBySource.size && !usageDetailsByAuthIndex.size) return [];
    return configs.map((item) => {
      const collect = isOpenAI(item)
        ? collectOpenAIProviderUsageDetails(item, usageDetailsBySource, usageDetailsByAuthIndex)
        : collectUsageDetailsForIdentity(item, usageDetailsBySource, usageDetailsByAuthIndex);
      return collect.length ? calculateStatusBarData(collect) : null;
    });
  }, [configs, usageDetailsByAuthIndex, usageDetailsBySource]);

  const compact = compactEmpty && !configs.length;
  return (
    <Card
      className={compact ? styles.emptySection : styles.providerSection}
      title={
        <h2 className={styles.cardTitle}>
          {icon && <img src={icon} alt="" className={styles.cardTitleIcon} />}
          {title}
        </h2>
      }
      extra={
        <Button size="sm" variant="secondary" onClick={onAdd} disabled={actionsDisabled}>
          {t(`ai_providers.${family}_add_button`)}
        </Button>
      }
    >
      {family === 'interactions' && <InteractionsEndpoints />}
      {!compact && (
        <ProviderList
          items={configs}
          indices={indices}
          loading={loading}
          listClassName={styles.providerList}
          rowClassName={styles.providerRow}
          metaClassName={styles.providerMeta}
          actionsClassName={styles.rowActions}
          rowLabel={label}
          keyField={(item, index) =>
            item.credentialId ||
            (isOpenAI(item) ? getOpenAIProviderKey(item, index) : getProviderConfigKey(item, index))
          }
          emptyTitle={t(`ai_providers.${family}_empty_title`)}
          emptyDescription={t(`ai_providers.${family}_empty_desc`)}
          onEdit={(_, index) => onEdit(index)}
          onDelete={(_, index) => onDelete(index)}
          actionsDisabled={actionsDisabled}
          getRowDisabled={isDisabled}
          renderExtraActions={
            onToggle &&
            ((item, index) => (
              <ToggleSwitch
                ariaLabel={`${t('ai_providers.config_toggle_label')} ${label(item, index)}`}
                checked={!isDisabled(item)}
                disabled={actionsDisabled}
                onChange={(value) => onToggle(index, value)}
              />
            ))
          }
          renderContent={(item, index) => (
            <>
              <ProviderSummary
                item={item}
                title={label(item, index)}
                family={family}
                filters={filters}
                keyStats={keyStats}
              />
              {statusBars[index] && <ProviderStatusBar statusData={statusBars[index]} />}
            </>
          )}
        />
      )}
    </Card>
  );
}
