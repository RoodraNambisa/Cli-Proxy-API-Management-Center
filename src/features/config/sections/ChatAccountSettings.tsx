import { ChatGptWebImageFormatsEditor } from '@/features/chatgptWeb/components/ChatGptWebImageFormatsEditor';
import { ChatGptWebTLSSwitch } from '@/features/chatgptWeb/components/ChatGptWebTLSSwitch';
import { ChatGptWebLibraryCleanup } from '@/components/config/ChatGptWebLibraryCleanup';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { chatGptWebApi } from '@/services/api/chatgptWeb';
import { TagListEditor } from '@/components/config/VisualConfigEditorBlocks';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, SectionStack, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

const CHATGPT_WEB_AUTO_DELETE_STATS_POLL_MS = 15_000;

export function ChatAccountSettings(props: SettingsSectionProps) {
  const {
    values,
    baselineValues,
    validationErrors,
    disabled,
    chatGptWebConnectionGenerationKey,
    onChange,
    activePageId,
    focusTarget,
  } = props;
  const { t } = useTranslation();

  return (
    <>
      <div className={styles.providerHubHeader}>
        <div>
          <h3 id="chatgpt-web-provider-hub-title">
            {t('config_management.settings_center.chatgpt_web.title')}
          </h3>
          <p>{t('config_management.settings_center.chatgpt_web.description')}</p>
        </div>
      </div>
      <ChatGptWebTLSSwitch
        enabled={values.chatgptWebTLSTrustAnchorsEnabled}
        disabled={disabled}
        active={activePageId === 'provider-chatgpt-web'}
        connectionKey={chatGptWebConnectionGenerationKey}
        onChange={(chatgptWebTLSTrustAnchorsEnabled) =>
          onChange({ chatgptWebTLSTrustAnchorsEnabled })
        }
      />
      <ToggleRow
        title={t('config_management.settings_center.chatgpt_web.auto_relogin')}
        description={t('config_management.settings_center.chatgpt_web.auto_relogin_description')}
        checked={values.chatgptWebAutoRelogin}
        disabled={disabled}
        onChange={(chatgptWebAutoRelogin) => onChange({ chatgptWebAutoRelogin })}
      />
      <AccountReloginSettings {...props} />
      <DeadAccountCleanupSettings {...props} />
      <SectionGrid>
        <FieldShell
          htmlFor="config-chatgpt-web-image-reasoning-mode"
          label={t('config_management.settings_center.chatgpt_web.image_reasoning_mode')}
          hint={t('config_management.settings_center.chatgpt_web.image_reasoning_mode_description')}
          hintId="config-chatgpt-web-image-reasoning-mode-hint"
          error={getValidationMessage(t, validationErrors?.chatgptWebImageReasoningMode)}
          compactHint
        >
          <Select
            id="config-chatgpt-web-image-reasoning-mode"
            value={values.chatgptWebImageReasoningMode}
            disabled={disabled}
            ariaDescribedBy="config-chatgpt-web-image-reasoning-mode-hint"
            aria-invalid={Boolean(validationErrors?.chatgptWebImageReasoningMode)}
            options={[
              {
                value: 'auto',
                label: t('config_management.settings_center.chatgpt_web.image_reasoning_auto'),
              },
              {
                value: 'instant',
                label: t('config_management.settings_center.chatgpt_web.image_reasoning_instant'),
              },
              ...['low', 'medium', 'high', 'xhigh'].map((value) => ({
                value,
                label: t(`config_management.settings_center.chatgpt_web.image_reasoning_${value}`),
              })),
            ]}
            onChange={(chatgptWebImageReasoningMode) => onChange({ chatgptWebImageReasoningMode })}
          />
        </FieldShell>
        <FieldShell
          htmlFor="config-chatgpt-web-image-upstream-model"
          label={t('config_management.settings_center.chatgpt_web.image_upstream_model')}
          hint={t('config_management.settings_center.chatgpt_web.image_upstream_model_description')}
          hintId="config-chatgpt-web-image-upstream-model-hint"
          compactHint
        >
          <input
            id="config-chatgpt-web-image-upstream-model"
            className="input"
            aria-describedby="config-chatgpt-web-image-upstream-model-hint"
            placeholder="auto"
            value={values.chatgptWebImageUpstreamModel}
            disabled={disabled}
            onChange={(event) => onChange({ chatgptWebImageUpstreamModel: event.target.value })}
          />
        </FieldShell>
      </SectionGrid>
      <div id="config-chatgpt-web-image-models" tabIndex={-1}>
        <FieldShell
          label={t('config_management.settings_center.chatgpt_web.image_models')}
          hint={t('config_management.settings_center.chatgpt_web.image_models_description')}
          compactHint
        >
          <ChatGptWebImageFormatsEditor
            key={chatGptWebConnectionGenerationKey}
            models={values.chatgptWebImageModels}
            overrides={values.chatgptWebModelOutputFormats}
            usageProfiles={values.chatgptWebImageUsageModelProfiles}
            legacyModel={values.images.imageModel}
            connectionKey={chatGptWebConnectionGenerationKey}
            active={activePageId === 'provider-chatgpt-web'}
            disabled={disabled}
            onChange={onChange}
          />
        </FieldShell>
      </div>
      <ToggleRow
        title={t('config_management.settings_center.chatgpt_web.ignore_unsupported_image_params')}
        description={t(
          'config_management.settings_center.chatgpt_web.ignore_unsupported_image_params_description'
        )}
        checked={values.chatgptWebIgnoreUnsupportedImageParams}
        disabled={disabled}
        onChange={(chatgptWebIgnoreUnsupportedImageParams) =>
          onChange({ chatgptWebIgnoreUnsupportedImageParams })
        }
      />
      <div id="config-chatgpt-web-sanitize-image-errors">
        <ToggleRow
          title={t('config_management.settings_center.chatgpt_web.sanitize_error_responses')}
          description={t(
            'config_management.settings_center.chatgpt_web.sanitize_error_responses_description'
          )}
          checked={values.chatgptWebSanitizeErrorResponses}
          disabled={disabled}
          onChange={(chatgptWebSanitizeErrorResponses) =>
            onChange({ chatgptWebSanitizeErrorResponses })
          }
        />
      </div>
      <SettingsDisclosure
        id="config-chatgpt-web-library-cleanup"
        title={t('library_cleanup.title')}
        description={t('library_cleanup.description')}
        focusTarget={focusTarget}
        targetIds={['config-chatgpt-web-auto-library-cleanup']}
        dirty={
          values.chatgptWebAutoCleanupLibraryOnFull !==
          baselineValues.chatgptWebAutoCleanupLibraryOnFull
        }
      >
        <SectionStack>
          <div id="config-chatgpt-web-auto-library-cleanup">
            <ToggleRow
              title={t(
                'config_management.settings_center.chatgpt_web.auto_cleanup_library_on_full'
              )}
              description={t(
                'config_management.settings_center.chatgpt_web.auto_cleanup_library_on_full_description'
              )}
              checked={values.chatgptWebAutoCleanupLibraryOnFull}
              disabled={disabled}
              onChange={(chatgptWebAutoCleanupLibraryOnFull) =>
                onChange({ chatgptWebAutoCleanupLibraryOnFull })
              }
            />
          </div>
          {activePageId === 'provider-chatgpt-web' && (
            <ChatGptWebLibraryCleanup key={chatGptWebConnectionGenerationKey} disabled={disabled} />
          )}
        </SectionStack>
      </SettingsDisclosure>
      <div id="config-chatgpt-web-normalize-image-mime">
        <ToggleRow
          title={t('config_management.settings_center.chatgpt_web.normalize_mismatched_image_mime')}
          description={t(
            'config_management.settings_center.chatgpt_web.normalize_mismatched_image_mime_description'
          )}
          checked={values.chatgptWebNormalizeMismatchedImageMime}
          disabled={disabled}
          onChange={(chatgptWebNormalizeMismatchedImageMime) =>
            onChange({ chatgptWebNormalizeMismatchedImageMime })
          }
        />
      </div>
    </>
  );
}

function AccountReloginSettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  focusTarget,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const chatGptWebAutoReloginWorkersError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAutoReloginWorkers
  );

  const chatGptWebAutoReloginQueueSizeError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAutoReloginQueueSize
  );

  const chatGptWebManualReloginConcurrencyError = getValidationMessage(
    t,
    validationErrors?.chatgptWebManualReloginConcurrency
  );
  return (
    <>
      <SettingsDisclosure
        id="config-chatgpt-web-auto-relogin-capacity"
        title={t('config_management.settings_center.chatgpt_web.auto_relogin_capacity_title')}
        description={t(
          'config_management.settings_center.chatgpt_web.auto_relogin_capacity_description'
        )}
        summary={t('config_management.settings_center.chatgpt_web.auto_relogin_capacity_summary', {
          workers: values.chatgptWebAutoReloginWorkers,
          queue: values.chatgptWebAutoReloginQueueSize,
          manual: values.chatgptWebManualReloginConcurrency,
        })}
        focusTarget={focusTarget}
        targetIds={[
          'config-chatgpt-web-auto-relogin-workers',
          'config-chatgpt-web-auto-relogin-queue-size',
          'config-chatgpt-web-manual-relogin-concurrency',
        ]}
        dirty={hasDirtyConfigField(dirtyFields, [
          'chatgptWebAutoReloginWorkers',
          'chatgptWebAutoReloginQueueSize',
          'chatgptWebManualReloginConcurrency',
        ])}
        errorCount={
          Number(Boolean(chatGptWebAutoReloginWorkersError)) +
          Number(Boolean(chatGptWebAutoReloginQueueSizeError)) +
          Number(Boolean(chatGptWebManualReloginConcurrencyError))
        }
      >
        <SectionGrid>
          <Input
            id="config-chatgpt-web-auto-relogin-workers"
            type="number"
            min={1}
            max={256}
            step={1}
            label={t('config_management.settings_center.chatgpt_web.auto_relogin_workers')}
            hint={t(
              'config_management.settings_center.chatgpt_web.auto_relogin_workers_description'
            )}
            error={chatGptWebAutoReloginWorkersError}
            value={values.chatgptWebAutoReloginWorkers}
            disabled={disabled}
            onChange={(event) => onChange({ chatgptWebAutoReloginWorkers: event.target.value })}
          />
          <Input
            id="config-chatgpt-web-auto-relogin-queue-size"
            type="number"
            min={1}
            max={1_000_000}
            step={1}
            label={t('config_management.settings_center.chatgpt_web.auto_relogin_queue_size')}
            hint={t(
              'config_management.settings_center.chatgpt_web.auto_relogin_queue_size_description'
            )}
            error={chatGptWebAutoReloginQueueSizeError}
            value={values.chatgptWebAutoReloginQueueSize}
            disabled={disabled}
            onChange={(event) => onChange({ chatgptWebAutoReloginQueueSize: event.target.value })}
          />
          <Input
            id="config-chatgpt-web-manual-relogin-concurrency"
            type="number"
            min={1}
            step={1}
            label={t('config_management.settings_center.chatgpt_web.manual_relogin_concurrency')}
            hint={t(
              'config_management.settings_center.chatgpt_web.manual_relogin_concurrency_description'
            )}
            error={chatGptWebManualReloginConcurrencyError}
            value={values.chatgptWebManualReloginConcurrency}
            disabled={disabled}
            onChange={(event) =>
              onChange({ chatgptWebManualReloginConcurrency: event.target.value })
            }
          />
        </SectionGrid>
      </SettingsDisclosure>
      <div id="config-chatgpt-web-api798-auto-login">
        <ToggleRow
          title={t('config_management.settings_center.chatgpt_web.api798_auto_login')}
          description={t(
            'config_management.settings_center.chatgpt_web.api798_auto_login_description'
          )}
          checked={values.chatgptWebApi798AutoLoginEnabled}
          disabled={disabled}
          onChange={(chatgptWebApi798AutoLoginEnabled) =>
            onChange({ chatgptWebApi798AutoLoginEnabled })
          }
        />
      </div>
      <div id="config-chatgpt-web-session-cookie-refresh-on-token-failure">
        <ToggleRow
          title={t(
            'config_management.settings_center.chatgpt_web.session_cookie_refresh_on_token_failure'
          )}
          description={t(
            'config_management.settings_center.chatgpt_web.session_cookie_refresh_on_token_failure_description'
          )}
          checked={values.chatgptWebSessionCookieRefreshOnTokenFailure}
          disabled={disabled}
          onChange={(chatgptWebSessionCookieRefreshOnTokenFailure) =>
            onChange({ chatgptWebSessionCookieRefreshOnTokenFailure })
          }
        />
      </div>
      <div id="config-chatgpt-web-force-session-refresh-on-import">
        <ToggleRow
          title={t('config_management.settings_center.chatgpt_web.force_session_refresh_on_import')}
          description={t(
            'config_management.settings_center.chatgpt_web.force_session_refresh_on_import_description'
          )}
          checked={values.chatgptWebForceSessionRefreshOnImport}
          disabled={disabled}
          onChange={(chatgptWebForceSessionRefreshOnImport) =>
            onChange({ chatgptWebForceSessionRefreshOnImport })
          }
        />
      </div>
    </>
  );
}

function DeadAccountCleanupSettings({
  values,
  validationErrors,
  disabled,
  chatGptWebConnectionGenerationKey,
  onChange,
  activePageId,
}: SettingsSectionProps) {
  const { t } = useTranslation();
  const [chatGptWebAutoDeletedCount, setChatGptWebAutoDeletedCount] = useState<number | null>(null);

  useEffect(() => {
    setChatGptWebAutoDeletedCount(null);
    if (
      disabled ||
      activePageId !== 'provider-chatgpt-web' ||
      chatGptWebConnectionGenerationKey.trim() === ''
    ) {
      return;
    }

    const controller = new AbortController();
    let disposed = false;
    let loadingStats = false;
    const loadStats = async () => {
      if (loadingStats) return;
      loadingStats = true;
      try {
        const stats = await chatGptWebApi.getAutoDeleteDeadStats(controller.signal);
        if (disposed) return;
        const count = Number(stats.deleted_count);
        setChatGptWebAutoDeletedCount(Number.isSafeInteger(count) && count >= 0 ? count : null);
      } catch {
        if (!disposed) setChatGptWebAutoDeletedCount(null);
      } finally {
        loadingStats = false;
      }
    };
    void loadStats();
    const timer = window.setInterval(() => void loadStats(), CHATGPT_WEB_AUTO_DELETE_STATS_POLL_MS);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activePageId, chatGptWebConnectionGenerationKey, disabled]);

  const chatGptWebAutoDeleteDeadPrioritiesError = getValidationMessage(
    t,
    validationErrors?.chatgptWebAutoDeleteDeadPriorities
  );

  return (
    <div id="config-chatgpt-web-auto-delete-dead">
      <ToggleRow
        title={t('config_management.settings_center.chatgpt_web.auto_delete_dead_auths')}
        description={t(
          'config_management.settings_center.chatgpt_web.auto_delete_dead_auths_description'
        )}
        checked={values.chatgptWebAutoDeleteDeadAuths}
        disabled={disabled}
        onChange={(chatgptWebAutoDeleteDeadAuths) => onChange({ chatgptWebAutoDeleteDeadAuths })}
      />
      <div id="config-chatgpt-web-invalid-passkey-response-as-dead">
        <ToggleRow
          title={t(
            'config_management.settings_center.chatgpt_web.invalid_passkey_response_as_dead'
          )}
          description={t(
            'config_management.settings_center.chatgpt_web.invalid_passkey_response_as_dead_description'
          )}
          checked={values.chatgptWebInvalidPasskeyResponseAsDead}
          disabled={disabled}
          onChange={(chatgptWebInvalidPasskeyResponseAsDead) =>
            onChange({ chatgptWebInvalidPasskeyResponseAsDead })
          }
        />
      </div>
      <div className={styles.autoDeleteRuntimeCount} role="status" aria-live="polite">
        <span>
          {t('config_management.settings_center.chatgpt_web.auto_delete_dead_runtime_count')}
        </span>
        <strong>
          {chatGptWebAutoDeletedCount === null ? '—' : chatGptWebAutoDeletedCount.toLocaleString()}
        </strong>
        <small>
          {t('config_management.settings_center.chatgpt_web.auto_delete_dead_runtime_count_hint')}
        </small>
      </div>
      <div id="config-chatgpt-web-auto-delete-dead-priorities">
        <FieldShell
          label={t('config_management.settings_center.chatgpt_web.auto_delete_dead_priorities')}
          hint={t(
            'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities_description'
          )}
          error={chatGptWebAutoDeleteDeadPrioritiesError}
        >
          <TagListEditor
            value={values.chatgptWebAutoDeleteDeadPriorities}
            disabled={disabled}
            placeholder={t(
              'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities_placeholder'
            )}
            emptyLabel={t(
              'config_management.settings_center.chatgpt_web.auto_delete_dead_priorities_empty'
            )}
            onChange={(chatgptWebAutoDeleteDeadPriorities) =>
              onChange({ chatgptWebAutoDeleteDeadPriorities })
            }
          />
        </FieldShell>
      </div>
    </div>
  );
}
