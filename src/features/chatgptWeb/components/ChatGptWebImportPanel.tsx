import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { forwardRef, useCallback, useImperativeHandle, useMemo } from 'react';
import { usePanelDraft, type PanelAdapter } from './usePanelDraft';
import { usePanelFeedback, useChatGptWebPanelDisclosure } from './useChatGptWebPanelDisclosure';
import { useTranslation } from 'react-i18next';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { Button } from '@/components/ui/Button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconRefreshCw } from '@/components/ui/icons';
import { chatGptWebApi } from '@/services/api';
import type {
  ChatGptWebImportConfig,
  ChatGptWebImportConfigPatch,
  ChatGptWebImportSnapshot,
} from '@/types';
import { readChatGptWebImportConfig, type ChatGptWebImportDraft } from '../chatGptWebImportConfig';
import styles from './ChatGptWebImportPanel.module.scss';

export type ChatGptWebImportPanelHandle = {
  save: (version?: ConfigWriteVersion) => Promise<boolean>;
  reload: () => Promise<void>;
  reset: () => void;
  validate: () => boolean;
};

type ChatGptWebImportPanelProps = {
  active?: boolean;
  disabled?: boolean;
  externalSaving?: boolean;
  focusTarget?: string;
  connectionGenerationKey?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
};

const DEFAULT_DRAFT: ChatGptWebImportDraft = {
  workers: '4',
  validateModelsAfterUpload: false,
  refreshAccountInfoAfterUpload: false,
};

const toDraft = (config: ChatGptWebImportConfig): ChatGptWebImportDraft => ({
  workers: String(config.workers),
  validateModelsAfterUpload: config['validate-models-after-upload'],
  refreshAccountInfoAfterUpload: config['refresh-account-info-after-upload'],
});

const buildPatch = (
  current: ChatGptWebImportConfig,
  next: ChatGptWebImportConfig
): ChatGptWebImportConfigPatch => ({
  ...(current.workers !== next.workers ? { workers: next.workers } : {}),
  ...(current['validate-models-after-upload'] !== next['validate-models-after-upload']
    ? { 'validate-models-after-upload': next['validate-models-after-upload'] }
    : {}),
  ...(current['refresh-account-info-after-upload'] !== next['refresh-account-info-after-upload']
    ? { 'refresh-account-info-after-upload': next['refresh-account-info-after-upload'] }
    : {}),
});

export const ChatGptWebImportPanel = forwardRef<
  ChatGptWebImportPanelHandle,
  ChatGptWebImportPanelProps
>(function ChatGptWebImportPanel(props, ref) {
  const {
    snapshot,
    t,
    loadError,
    dirty,
    expanded,
    errorCount,
    handleExpandedChange,
    controlsDisabled,
    handleReset,
    draft,
    setDraft,
    parsedDraft,
    serverConfigConflict,
    loadSnapshot,
    loading,
    disabled,
    externalSaving,
    saving,
  } = useImportSettings(props, ref);
  const runtime = snapshot?.runtime;
  const summary = !snapshot
    ? t(loadError ? 'chatgpt_web.import.load_failed' : 'chatgpt_web.import.loading')
    : t('chatgpt_web.import.summary', {
        workers: snapshot.config.workers,
        queued: runtime?.queued_entries ?? 0,
        running: runtime?.running_entries ?? 0,
      });

  return (
    <ConfigDisclosure
      id="config-chatgpt-web-import"
      title={t('chatgpt_web.import.title')}
      description={t('chatgpt_web.import.description')}
      summary={summary}
      expanded={dirty || expanded || errorCount > 0}
      onExpandedChange={handleExpandedChange}
      dirty={dirty}
      errorCount={errorCount}
      actions={
        dirty ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={controlsDisabled}
            onClick={handleReset}
          >
            {t('chatgpt_web.import.reset')}
          </Button>
        ) : null
      }
    >
      <div className={styles.content}>
        <label className={styles.workerField} htmlFor="chatgpt-web-import-workers">
          <span>{t('chatgpt_web.import.workers')}</span>
          <input
            id="chatgpt-web-import-workers"
            type="number"
            min={1}
            max={32}
            step={1}
            value={draft.workers}
            onChange={(event) =>
              setDraft((current) => ({ ...current, workers: event.target.value }))
            }
            disabled={controlsDisabled}
          />
          <small>{t('chatgpt_web.import.workers_hint')}</small>
        </label>

        <div className={styles.toggleRow}>
          <div>
            <strong>{t('chatgpt_web.import.validate_models')}</strong>
            <span>{t('chatgpt_web.import.validate_models_description')}</span>
          </div>
          <ToggleSwitch
            checked={draft.validateModelsAfterUpload}
            onChange={(validateModelsAfterUpload) =>
              setDraft((current) => ({ ...current, validateModelsAfterUpload }))
            }
            disabled={controlsDisabled}
            ariaLabel={t('chatgpt_web.import.validate_models')}
          />
        </div>

        <div className={styles.toggleRow}>
          <div>
            <strong>{t('chatgpt_web.import.refresh_account_info')}</strong>
            <span>{t('chatgpt_web.import.refresh_account_info_description')}</span>
          </div>
          <ToggleSwitch
            checked={draft.refreshAccountInfoAfterUpload}
            onChange={(refreshAccountInfoAfterUpload) =>
              setDraft((current) => ({ ...current, refreshAccountInfoAfterUpload }))
            }
            disabled={controlsDisabled}
            ariaLabel={t('chatgpt_web.import.refresh_account_info')}
          />
        </div>

        {serverConfigConflict && (
          <p className={styles.validationError} role="alert">
            {t('chatgpt_web.import.server_configuration_changed_draft_retained')}
          </p>
        )}
        {parsedDraft.errorKey ? (
          <p className={styles.validationError} role="alert">
            {t(parsedDraft.errorKey)}
          </p>
        ) : null}

        <div className={styles.statusHeading}>
          <div>
            <h3>{t('chatgpt_web.import.runtime_title')}</h3>
            <p>{t('chatgpt_web.import.runtime_description')}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadSnapshot()}
            loading={loading}
            disabled={disabled || externalSaving || saving || dirty}
          >
            <IconRefreshCw size={15} />
            {t('common.refresh')}
          </Button>
        </div>

        {!snapshot ? (
          <div className={styles.statusEmpty} role={loadError ? 'alert' : undefined}>
            {loading ? <LoadingSpinner size={18} /> : null}
            <span>
              {loadError
                ? `${t('chatgpt_web.import.load_failed')}: ${loadError}`
                : t('chatgpt_web.import.loading')}
            </span>
          </div>
        ) : (
          <dl className={styles.statusGrid}>
            {(
              [
                ['queued_entries', runtime?.queued_entries ?? 0],
                ['running_entries', runtime?.running_entries ?? 0],
                ['active_workers', runtime?.active_workers ?? 0],
                ['worker_limit', runtime?.worker_limit ?? snapshot.config.workers],
              ] as const
            ).map(([key, value]) => (
              <div key={key}>
                <dt>{t(`chatgpt_web.import.runtime.${key}`)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </ConfigDisclosure>
  );
});

const importPanel: PanelAdapter<
  ChatGptWebImportSnapshot,
  ChatGptWebImportDraft,
  ChatGptWebImportConfig
> = {
  section: 'import',
  initial: DEFAULT_DRAFT,
  project: (snapshot) => toDraft(snapshot.config),
  read: (connection, signal) => chatGptWebApi.getImport(connection, signal),
  write: (snapshot, config, ...version) =>
    chatGptWebApi.patchImport(buildPatch(snapshot.config, config), ...version),
  afterWrite: (snapshot, config) => ({ ...snapshot, config: { ...snapshot.config, ...config } }),
  discardOnSwitch: true,
  notifySaved: true,
};

function useImportSettings(
  {
    active = true,
    disabled = false,
    externalSaving = false,
    focusTarget,
    connectionGenerationKey,
    onDirtyChange,
    onErrorCountChange,
  }: ChatGptWebImportPanelProps,
  ref: React.ForwardedRef<ChatGptWebImportPanelHandle>
) {
  const { t } = useTranslation();

  const {
    expanded,
    setExpanded,
    onExpandedChange: handleExpandedChange,
  } = useChatGptWebPanelDisclosure('import', focusTarget);
  const {
    snapshot,
    draft,
    setDraft,
    loading,
    saving,
    loadError,
    dirty,
    save,
    reset: handleReset,
    reload,
    refresh: loadSnapshot,
    serverConfigConflict,
  } = usePanelDraft(importPanel, { active, disabled, connectionGenerationKey });
  const parsedDraft = useMemo(() => readChatGptWebImportConfig(draft), [draft]);
  const controlsDisabled = disabled || externalSaving || loading || saving || !snapshot;
  const errorCount =
    Number(!!parsedDraft.errorKey) + Number(!!loadError) + Number(serverConfigConflict);
  usePanelFeedback(dirty, errorCount, onDirtyChange, onErrorCountChange);
  const handleSave = useCallback(
    async (...version: [ConfigWriteVersion?]) => {
      if (
        snapshot &&
        parsedDraft.config &&
        !serverConfigConflict &&
        !Object.keys(buildPatch(snapshot.config, parsedDraft.config)).length
      ) {
        handleReset();
        return true;
      }
      return save(parsedDraft.config, ...version);
    },
    [snapshot, parsedDraft.config, serverConfigConflict, handleReset, save]
  );
  useImperativeHandle(
    ref,
    () => ({
      save: handleSave,
      reload,
      reset: handleReset,
      validate: () => {
        const valid = parsedDraft.config !== null && !serverConfigConflict;
        if (!valid) setExpanded(true);
        return valid;
      },
    }),
    [handleSave, handleReset, parsedDraft.config, reload, serverConfigConflict, setExpanded]
  );
  return {
    snapshot,
    t,
    loadError,
    dirty,
    expanded,
    errorCount,
    handleExpandedChange,
    controlsDisabled,
    handleReset,
    draft,
    setDraft,
    parsedDraft,
    serverConfigConflict,
    loadSnapshot,
    loading,
    disabled,
    externalSaving,
    saving,
  };
}
