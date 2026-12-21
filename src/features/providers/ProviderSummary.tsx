import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getStatsForIdentity } from '@/components/providers/utils';
import { Button } from '@/components/ui/Button';
import type { ModelAlias, OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import type { TierFields } from '@/utils/serviceTierPolicy';
import type { KeyStatBucket, KeyStats } from '@/utils/usage';
import { maskApiKey } from '@/utils/format';
import {
  displayEndpoint,
  isDisabled,
  isOpenAI,
  keyModels,
  previewModels,
  providerStats,
  tierSummary,
  type Family,
  type Filters,
  type Provider,
} from './workspace';
import styles from '@/styles/views/AiProvidersPage.module.scss';

function TierSummary({ fields }: { fields?: TierFields }) {
  const { t } = useTranslation();
  const { policy, exceptions } = tierSummary(fields);
  if (!policy && !exceptions.length) return null;
  return (
    <span className={styles.tier}>
      {policy && (
        <span>
          {t('tier_policy.model')} · {t('tier_policy.' + policy)}
        </span>
      )}
      {exceptions.length > 0 && (
        <span>{t('tier_policy.exceptions', { count: exceptions.length })}</span>
      )}
    </span>
  );
}

function TierExceptions({ fields }: { fields?: TierFields }) {
  const { t } = useTranslation();
  const { exceptions } = tierSummary(fields);
  if (!exceptions.length) return null;
  return (
    <div className={styles.modelTagList}>
      {exceptions.map(([name, value]) => (
        <span className={styles.modelTag} key={name}>
          <span className={styles.modelName}>{name}</span>
          {t('tier_policy.' + value)}
        </span>
      ))}
    </div>
  );
}

function Stats({ stats }: { stats: KeyStatBucket }) {
  const { t } = useTranslation();
  return (
    <span className={styles.cardStats}>
      <span>
        {t('stats.success')} {stats.success}
      </span>
      <span className={stats.failure ? styles.failure : undefined}>
        {t('stats.failure')} {stats.failure}
      </span>
    </span>
  );
}

function ModelTags({ models }: { models: ModelAlias[] }) {
  return (
    <>
      {models.map(({ name, alias, displayName }, index) => (
        <span key={index} className={styles.modelTag}>
          <span className={styles.modelName}>{name}</span>
          {alias && alias !== name && <span className={styles.modelAlias}>{alias}</span>}
          {displayName && displayName !== alias && displayName !== name && (
            <span>({displayName})</span>
          )}
        </span>
      ))}
    </>
  );
}

function Headers({ headers }: { headers: Record<string, string> }) {
  const { t } = useTranslation();
  const [reveal, setReveal] = useState(false);
  return (
    <div className={styles.headerBadgeList}>
      <span>{t('common.custom_headers_label')}</span>
      {Object.entries(headers).map(([key, value]) => (
        <span key={key} className={styles.headerBadge}>
          {key}
          {reveal && ' · ' + value}
        </span>
      ))}
      <Button variant="ghost" size="sm" onClick={() => setReveal(!reveal)} aria-pressed={reveal}>
        {t(reveal ? 'provider_workspace.hide_values' : 'provider_workspace.show_values')}
      </Button>
    </div>
  );
}

function EntryDetails({
  provider,
  stats,
  filters,
}: {
  provider: OpenAIProviderConfig;
  stats: KeyStats;
  filters: Filters;
}) {
  const { t } = useTranslation();
  return (
    <>
      {provider.testModel && (
        <div>
          {t('ai_providers.openai_test_model')} · {provider.testModel}
        </div>
      )}
      {provider.apiKeyEntries.map((entry, index) => (
        <div className={styles.entry} key={entry.credentialId || entry.authIndex || index}>
          <span>
            #{index + 1} {entry.channelName}
          </span>
          <code>{maskApiKey(entry.apiKey)}</code>
          {entry.disabled && (
            <span className={styles.failure}>{t('ai_providers.config_disabled_badge')}</span>
          )}
          {entry.proxyUrl && (
            <span>
              {t('common.proxy_url')} · {displayEndpoint(entry.proxyUrl)}
            </span>
          )}
          <Stats stats={getStatsForIdentity(entry, stats)} />
          <TierSummary fields={entry.serviceTiers} />
          <TierExceptions fields={entry.serviceTiers} />
          {Array.isArray(entry.management?.models) && (
            <div className={styles.modelTagList}>
              <span>{t('provider_workspace.key_models')}</span>
              <ModelTags models={previewModels(keyModels(entry), filters)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function NativeDetails({ item, family }: { item: ProviderKeyConfig; family: Family | 'xai' }) {
  const { t } = useTranslation();
  const mode = item.cloak?.mode?.trim().toLowerCase();
  const cloakMode = mode === 'always' || mode === 'never' ? mode : 'auto';
  return (
    <>
      {item.proxyUrl && (
        <div>
          {t('common.proxy_url')} · {displayEndpoint(item.proxyUrl)}
        </div>
      )}
      {(family === 'codex' || family === 'xai') && item.websockets !== undefined && (
        <div>
          {t(`ai_providers.${family}_websockets_label`)} ·{' '}
          {t(item.websockets ? 'common.yes' : 'common.no')}
        </div>
      )}
      {item.cloak && (
        <div className={styles.meta}>
          <span>
            {t('ai_providers.claude_cloak_mode_label')}{' '}
            {t('ai_providers.claude_cloak_mode_' + cloakMode)}
          </span>
          {item.cloak.strictMode && (
            <span>
              {t('ai_providers.claude_cloak_strict_label')} {t('common.yes')}
            </span>
          )}
          {!!item.cloak.sensitiveWords?.length && (
            <span>
              {t('ai_providers.claude_cloak_sensitive_words_count')}{' '}
              {item.cloak.sensitiveWords.length}
            </span>
          )}
        </div>
      )}
      {!!item.excludedModels?.length && (
        <div className={styles.modelTagList}>
          <span>
            {t('ai_providers.excluded_models_count', { count: item.excludedModels.length })}
          </span>
          {item.excludedModels.map((model, index) => (
            <span className={styles.excludedModel} key={index}>
              {model}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

interface SummaryProps {
  item: Provider;
  family: Family | 'xai';
  title: string;
  keyStats: KeyStats;
  filters: Filters;
}

const PREVIEW_LIMIT = 3;

export function ProviderSummary({ item, family, title, keyStats, filters }: SummaryProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const models = previewModels(item.models ?? [], filters);
  const more = models.length - PREVIEW_LIMIT;
  const entries = isOpenAI(item) ? item.apiKeyEntries : [];
  const keyTiers = entries
    .map((entry) => tierSummary(entry.serviceTiers))
    .filter((tier) => tier.policy || tier.exceptions.length);
  const keyPolicies = [...new Set(keyTiers.map((tier) => tier.policy).filter(Boolean))];
  const channelTier = tierSummary(item.serviceTiers);
  const keyExceptions = keyTiers.reduce((count, tier) => count + tier.exceptions.length, 0);
  const hasHeaders = !!Object.keys(item.headers ?? {}).length;
  const hasDetails =
    more > 0 ||
    hasHeaders ||
    channelTier.exceptions.length > 0 ||
    (isOpenAI(item)
      ? entries.length > 0 || item.testModel
      : item.proxyUrl ||
        item.excludedModels?.length ||
        item.cloak ||
        ((family === 'codex' || family === 'xai') && item.websockets !== undefined));
  const disabledKeys = entries.filter((entry) => entry.disabled).length;

  return (
    <>
      <div className={styles.meta}>
        <h3 className={styles.rowTitle}>{title}</h3>
        {item.channelName && item.channelName !== title && <span>{item.channelName}</span>}
        {isDisabled(item) && (
          <span className={styles.disabledBadge}>{t('ai_providers.config_disabled_badge')}</span>
        )}
        {item.priority != null && (
          <span>
            {t('common.priority')} <b>{item.priority}</b>
          </span>
        )}
        {item.prefix && (
          <span>
            {t('common.prefix')} <b>{item.prefix}</b>
          </span>
        )}
        {isOpenAI(item) ? (
          <span>
            {t('ai_providers.openai_keys_count')}{' '}
            {disabledKeys ? `${entries.length - disabledKeys}/` : ''}
            {entries.length}
          </span>
        ) : (
          <code>{maskApiKey(item.apiKey)}</code>
        )}
        <Stats stats={providerStats(item, keyStats)} />
      </div>
      {item.baseUrl && <div className={styles.endpoint}>{displayEndpoint(item.baseUrl)}</div>}
      {(channelTier.policy || channelTier.exceptions.length > 0 || keyTiers.length > 0) && (
        <div className={styles.meta}>
          <TierSummary fields={item.serviceTiers} />
          {keyTiers.length > 0 && (
            <span>
              {t('provider_workspace.key_tiers', { count: keyTiers.length })}
              {keyPolicies.length === 1 && ' · ' + t('tier_policy.' + keyPolicies[0])}
              {keyExceptions > 0 && ' · ' + t('tier_policy.exceptions', { count: keyExceptions })}
            </span>
          )}
        </div>
      )}
      {models.length > 0 && (
        <div className={styles.modelTagList}>
          <span>
            {t('provider_workspace.models')} {models.length}
          </span>
          <ModelTags models={models.slice(0, PREVIEW_LIMIT)} />
        </div>
      )}
      {hasDetails && (
        <details
          className={styles.details}
          onToggle={(event) => setExpanded(event.currentTarget.open)}
        >
          <summary>
            {more > 0 && !expanded
              ? t('provider_workspace.more_models', { count: more })
              : t('provider_workspace.details')}
          </summary>
          {expanded && (
            <div className={styles.detailContent}>
              {more > 0 && (
                <div className={styles.modelTagList}>
                  <ModelTags models={models.slice(PREVIEW_LIMIT)} />
                </div>
              )}
              <TierExceptions fields={item.serviceTiers} />
              {isOpenAI(item) ? (
                <EntryDetails provider={item} stats={keyStats} filters={filters} />
              ) : (
                <NativeDetails item={item} family={family} />
              )}
              {hasHeaders && item.headers && <Headers headers={item.headers} />}
            </div>
          )}
        </details>
      )}
    </>
  );
}
