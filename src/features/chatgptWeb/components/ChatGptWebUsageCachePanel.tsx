import { forwardRef, useImperativeHandle } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { Button } from '@/components/ui/Button';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import {
  ChatGptWebImageUsageProfiles,
  type ImageUsageProfilesDraft,
} from './ChatGptWebImageUsageProfiles';

import { useChatGptWebPanelDisclosure, usePanelFeedback } from './useChatGptWebPanelDisclosure';
import { useUsageCachePanel } from './useUsageCachePanel';
import { UsageCacheSettings } from './UsageCacheSettings';
import { UsageCacheStatus } from './UsageCacheStatus';
import styles from './ChatGptWebUsageCachePanel.module.scss';

export type ChatGptWebUsageCachePanelHandle = {
  save: (version?: ConfigWriteVersion) => Promise<boolean>;
  reload: () => Promise<void>;
  reset: () => void;
  validate: () => boolean;
};

type ChatGptWebUsageCachePanelProps = {
  imageProfiles?: ImageUsageProfilesDraft;
  active?: boolean;
  disabled?: boolean;
  connectionGenerationKey?: string;
  externalSaving?: boolean;
  focusTarget?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
};

export const ChatGptWebUsageCachePanel = forwardRef<
  ChatGptWebUsageCachePanelHandle,
  ChatGptWebUsageCachePanelProps
>(function ChatGptWebUsageCachePanel(
  {
    active = true,
    disabled = false,
    connectionGenerationKey = '',
    externalSaving = false,
    focusTarget,
    imageProfiles,
    onDirtyChange,
    onErrorCountChange,
  },
  ref
) {
  const { t } = useTranslation();
  const { id, expanded, setExpanded, onExpandedChange } = useChatGptWebPanelDisclosure(
    'usage-cache',
    focusTarget
  );
  const {
    snapshot,
    currentSnapshot,
    draft,
    setDraft,
    support,
    loading,
    saving,
    loadError,
    dirty,
    errorKey,
    errorCount,
    connectionConflict,
    serverConfigConflict,
    valid,
    save,
    reload,
    reset,
    refresh,
  } = useUsageCachePanel({ active, disabled, connectionGenerationKey, expanded, imageProfiles });
  const controlsDisabled = disabled || externalSaving || loading || saving || !snapshot;
  const fallbackUsageSupported = support.fallbackUsage === 'supported';

  usePanelFeedback(dirty, errorCount, onDirtyChange, onErrorCountChange);
  useImperativeHandle(
    ref,
    () => ({
      save,
      reload,
      reset,
      validate: () => {
        if (!valid) setExpanded(true);
        return valid;
      },
    }),
    [save, reload, reset, valid, setExpanded]
  );

  return (
    <ConfigDisclosure
      id={id}
      title={t('chatgpt_web.usage_cache.title')}
      description={t('chatgpt_web.usage_cache.description')}
      summary={
        draft.estimate
          ? draft.cacheEnabled
            ? t('chatgpt_web.usage_cache.summary_hybrid')
            : t('chatgpt_web.usage_cache.summary_memory')
          : fallbackUsageSupported && draft.fallbackEnabled
            ? t('chatgpt_web.usage_cache.summary_fallback')
            : t('chatgpt_web.usage_cache.summary_disabled')
      }
      expanded={dirty || imageProfiles?.dirty || expanded || errorCount > 0}
      onExpandedChange={onExpandedChange}
      dirty={dirty || imageProfiles?.dirty}
      errorCount={errorCount}
      actions={
        dirty || imageProfiles?.dirty ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={controlsDisabled}
            onClick={reset}
          >
            {t('chatgpt_web.usage_cache.reset')}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.content}>
        {imageProfiles && (
          <ChatGptWebImageUsageProfiles
            draft={imageProfiles}
            connectionKey={connectionGenerationKey}
            active={active}
            disabled={controlsDisabled || !draft.estimate}
            savedMode={currentSnapshot?.['image-usage']['estimation-profile']}
          />
        )}
        {currentSnapshot?.['image-output-estimator'] === 'gpt-image-2.6-sheet-v1' ? (
          <p className={styles.estimatorNotice}>
            <strong>{t('chatgpt_web.usage_cache.output_estimator_title')}</strong>{' '}
            {t('chatgpt_web.usage_cache.output_estimator_description')}
          </p>
        ) : null}

        <UsageCacheSettings
          draft={draft}
          setDraft={setDraft}
          support={support}
          controlsDisabled={controlsDisabled}
        />
        {errorKey ? (
          <p className={styles.validationError} role="alert">
            {t(errorKey)}
          </p>
        ) : null}
        {connectionConflict ? (
          <p className={styles.validationError} role="alert">
            {t('chatgpt_web.usage_cache.connection_changed_draft_retained')}
          </p>
        ) : null}
        {serverConfigConflict ? (
          <p className={styles.validationError} role="alert">
            {t('chatgpt_web.usage_cache.server_configuration_changed_draft_retained')}
          </p>
        ) : null}

        <UsageCacheStatus
          snapshot={snapshot}
          draft={draft}
          support={support}
          loading={loading}
          loadError={loadError}
          refreshDisabled={disabled || externalSaving || saving}
          onRefresh={refresh}
        />
      </div>
    </ConfigDisclosure>
  );
});
