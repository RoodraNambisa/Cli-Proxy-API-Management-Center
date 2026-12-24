import type { ConfigPanelHandle } from '@/components/config/panelHandle';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconRefreshCw } from '@/components/ui/icons';
import { ConfigDisclosure } from '@/components/config/ConfigDisclosure';
import { configApi } from '@/services/api';
import { useConfigPanelDisclosure, usePanelFeedback } from './useConfigPanelDisclosure';
import { useRequestBodySettings } from './useRequestBodySettings';
import type { RequestBodyReleaseConfig } from '@/types';
import styles from './RequestBodyAuditCard.module.scss';

type RequestBodyReleaseDraft = {
  enable: boolean;
  logOnly: boolean;
  afterSeconds: string;
  minBodyBytes: string;
};

type DraftErrors = Partial<Record<'afterSeconds' | 'minBodyBytes', string>>;

export type RequestBodyReleaseCardHandle = ConfigPanelHandle;

type RequestBodyReleaseCardProps = {
  active?: boolean;
  disabled?: boolean;
  externalSaving?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onErrorCountChange?: (count: number) => void;
  embedded?: boolean;
  focusTarget?: string;
};

const defaultDraft = (): RequestBodyReleaseDraft => ({
  enable: false,
  logOnly: false,
  afterSeconds: '0',
  minBodyBytes: '0',
});

const toDraft = (config?: RequestBodyReleaseConfig | null): RequestBodyReleaseDraft => {
  if (!config) return defaultDraft();
  return {
    enable: Boolean(config.enable),
    logOnly: Boolean(config.logOnly),
    afterSeconds: String(config.afterSeconds ?? 0),
    minBodyBytes: String(config.minBodyBytes ?? 0),
  };
};

const parseNonNegativeInteger = (value: string): number | null => {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const toConfig = (draft: RequestBodyReleaseDraft): RequestBodyReleaseConfig => ({
  enable: draft.enable,
  logOnly: draft.logOnly,
  afterSeconds: parseNonNegativeInteger(draft.afterSeconds) ?? 0,
  minBodyBytes: parseNonNegativeInteger(draft.minBodyBytes) ?? 0,
});

const stableConfigString = (draft: RequestBodyReleaseDraft): string =>
  JSON.stringify({
    ...toConfig(draft),
    afterSecondsInput: draft.afterSeconds.trim(),
    minBodyBytesInput: draft.minBodyBytes.trim(),
  });

export const RequestBodyReleaseCard = forwardRef<
  RequestBodyReleaseCardHandle,
  RequestBodyReleaseCardProps
>(function RequestBodyReleaseCard(props, ref) {
  const {
    loadError,
    disabled,
    t,
    draft,
    controlsDisabled,
    setDraft,
    errors,
    embedded,
    dirty,
    expanded,
    handleExpandedChange,
    handleReset,
    loading,
    saving,
    externalSaving,
    loadReleaseConfig,
    handleSave,
  } = useRequestBodyReleaseDraft(props, ref);
  const editorContent = (
    <>
      {loadError && (
        <div className="error-box" role="alert">
          {loadError}
        </div>
      )}
      {disabled && <div className="hint">{t('notification.connection_required')}</div>}

      <div className={styles.section}>
        <div className={styles.toggleGrid}>
          <div className={styles.toggleItem}>
            <ToggleSwitch
              label={t('config_management.request_body_release.enable')}
              checked={draft.enable}
              disabled={controlsDisabled}
              onChange={(value) => setDraft((current) => ({ ...current, enable: value }))}
            />
            <span className={styles.toggleDescription}>
              {t('config_management.request_body_release.enable_desc')}
            </span>
          </div>
          <div className={styles.toggleItem}>
            <ToggleSwitch
              label={t('config_management.request_body_release.log_only')}
              checked={draft.logOnly}
              disabled={controlsDisabled || !draft.enable}
              onChange={(value) => setDraft((current) => ({ ...current, logOnly: value }))}
            />
            <span className={styles.toggleDescription}>
              {t('config_management.request_body_release.log_only_desc')}
            </span>
          </div>
        </div>
      </div>

      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>
          {t('config_management.request_body_release.thresholds')}
        </h3>
        <p className={styles.sectionHint}>
          {t('config_management.request_body_release.thresholds_hint')}
        </p>
        <div className={styles.formGrid}>
          <Input
            id="request-body-release-after-seconds"
            label={t('config_management.request_body_release.after_seconds')}
            type="number"
            min={0}
            step={1}
            placeholder="30"
            value={draft.afterSeconds}
            disabled={controlsDisabled}
            hint={t('config_management.request_body_release.after_seconds_hint')}
            error={errors.afterSeconds}
            onChange={(event) =>
              setDraft((current) => ({ ...current, afterSeconds: event.target.value }))
            }
          />
          <Input
            id="request-body-release-min-body-bytes"
            label={t('config_management.request_body_release.min_body_bytes')}
            type="number"
            min={0}
            step={1}
            placeholder="1048576"
            value={draft.minBodyBytes}
            disabled={controlsDisabled}
            hint={t('config_management.request_body_release.min_body_bytes_hint')}
            error={errors.minBodyBytes}
            onChange={(event) =>
              setDraft((current) => ({ ...current, minBodyBytes: event.target.value }))
            }
          />
        </div>
      </div>
    </>
  );

  if (embedded) {
    const summary = !draft.enable
      ? t('config_management.settings_center.status_disabled')
      : draft.logOnly
        ? t('config_management.request_body_release.status_log_only')
        : t('config_management.request_body_release.status_full_release');

    return (
      <ConfigDisclosure
        id="request-body-release"
        title={t('config_management.request_body_release.title')}
        description={t('config_management.request_body_release.description')}
        summary={summary}
        expanded={dirty || expanded || Object.keys(errors).length > 0 || Boolean(loadError)}
        onExpandedChange={handleExpandedChange}
        dirty={dirty}
        errorCount={Object.keys(errors).length}
        actions={
          dirty ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={controlsDisabled}
              onClick={handleReset}
            >
              {t('config_management.request_body_release.reset')}
            </Button>
          ) : null
        }
      >
        <div className={styles.embeddedContent}>{editorContent}</div>
      </ConfigDisclosure>
    );
  }

  return (
    <Card>
      <div className={styles.panel}>
        <div className={styles.header}>
          <div>
            <h2 className={styles.sectionTitle}>
              {t('config_management.request_body_release.title')}
            </h2>
            <p className={styles.description}>
              {t('config_management.request_body_release.description')}
            </p>
          </div>
          <div className={styles.headerActions}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={loading}
              disabled={disabled || saving || externalSaving || dirty}
              onClick={() => void loadReleaseConfig('preserve', true)}
            >
              <IconRefreshCw size={14} />
              {t('common.refresh')}
            </Button>
          </div>
        </div>

        {editorContent}

        <div className={styles.actions}>
          <Button
            type="button"
            variant="secondary"
            disabled={controlsDisabled || !dirty}
            onClick={handleReset}
          >
            {t('config_management.request_body_release.reset')}
          </Button>
          <Button
            type="button"
            loading={saving}
            disabled={disabled || loading || externalSaving || !dirty}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Card>
  );
});

function useRequestBodyReleaseDraft(
  {
    active = true,
    disabled = false,
    externalSaving = false,
    onDirtyChange,
    onErrorCountChange,
    embedded = false,
    focusTarget,
  }: RequestBodyReleaseCardProps,
  ref: React.ForwardedRef<RequestBodyReleaseCardHandle>
) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<RequestBodyReleaseDraft>(() => defaultDraft());
  const [baseline, setBaseline] = useState<RequestBodyReleaseDraft>(() => defaultDraft());
  const [errors, setErrors] = useState<DraftErrors>({});
  const {
    expanded,
    setExpanded,
    onExpandedChange: handleExpandedChange,
  } = useConfigPanelDisclosure('request-body-release', focusTarget);

  const dirty = useMemo(
    () => stableConfigString(draft) !== stableConfigString(baseline),
    [baseline, draft]
  );
  const {
    loading,
    saving,
    loadError,
    reload: loadReleaseConfig,
    save,
  } = useRequestBodySettings({
    active,
    disabled,
    embedded,
    draft,
    dirty,
    section: 'request-body-release',
    read: configApi.getRequestBodyRelease,
    write: configApi.updateRequestBodyRelease,
    apply: (config, replace) => {
      const nextDraft = toDraft(config);
      setBaseline(nextDraft);
      if (replace) {
        setDraft(nextDraft);
        setErrors({});
      }
    },
  });

  const controlsDisabled = disabled || loading || saving || externalSaving || Boolean(loadError);

  usePanelFeedback(
    dirty,
    dirty ? Object.keys(errors).length : 0,
    onDirtyChange,
    onErrorCountChange
  );

  const validateDraft = useCallback((): DraftErrors => {
    const nextErrors: DraftErrors = {};
    const invalidMessage = t('config_management.request_body_release.error_non_negative');
    if (parseNonNegativeInteger(draft.afterSeconds) === null) {
      nextErrors.afterSeconds = invalidMessage;
    }
    if (parseNonNegativeInteger(draft.minBodyBytes) === null) {
      nextErrors.minBodyBytes = invalidMessage;
    }
    return nextErrors;
  }, [draft.afterSeconds, draft.minBodyBytes, t]);

  const runValidation = useCallback((): boolean => {
    const nextErrors = validateDraft();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) setExpanded(true);
    return Object.keys(nextErrors).length === 0;
  }, [validateDraft, setExpanded]);

  const handleSave = useCallback(
    async (version?: ConfigWriteVersion) => runValidation() && save(toConfig(draft), version),
    [draft, runValidation, save]
  );

  const handleReset = useCallback(() => {
    setDraft(baseline);
    setErrors({});
  }, [baseline]);

  useImperativeHandle(
    ref,
    () => ({
      save: handleSave,
      reload: loadReleaseConfig,
      reset: handleReset,
      validate: runValidation,
    }),
    [handleSave, handleReset, loadReleaseConfig, runValidation]
  );

  return {
    loadError,
    disabled,
    t,
    draft,
    controlsDisabled,
    setDraft,
    errors,
    embedded,
    dirty,
    expanded,
    handleExpandedChange,
    handleReset,
    loading,
    saving,
    externalSaving,
    loadReleaseConfig,
    handleSave,
  };
}
