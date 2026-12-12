import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconExternalLink } from '@/components/ui/icons';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import type { VisualConfigValues } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, PageGroup, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CodexImageToolSettings({
  values,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  navigate,
  activePageId,
  focusTarget,
  credentialImagesSupported,
  countErrors,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const disabledImageGenerationToolActionOptions = useMemo(
    () => [
      {
        value: 'remove',
        label: t('config_management.visual.sections.auth.disabled_image_tool_action_remove'),
      },
      {
        value: 'error',
        label: t('config_management.visual.sections.auth.disabled_image_tool_action_error'),
      },
    ],
    [t]
  );

  const disabledImageGenerationToolStatusCodeError = getValidationMessage(
    t,
    validationErrors?.['disabledImageGenerationToolError.statusCode']
  );
  return (
    <>
      <PageGroup active={activePageId === 'provider-codex'}>
        <SettingsDisclosure
          id="config-codex-image-tool"
          title={t('config_management.visual.sections.auth.disabled_image_tool_policy')}
          description={t('config_management.visual.sections.auth.disabled_image_tool_policy_desc')}
          focusTarget={focusTarget}
          targetIds={['config-codex-credential-images']}
          dirty={hasDirtyConfigField(dirtyFields, [
            'disabledImageGenerationToolFallback',
            'disabledImageGenerationToolAction',
            'disabledImageGenerationToolError',
          ])}
          errorCount={countErrors(['disabledImageGenerationToolError.statusCode'])}
        >
          {credentialImagesSupported && (
            <div id="config-codex-credential-images">
              <ConfigHelp
                title={t('codex_image_policy.label')}
                text={t('codex_image_policy.manage_hint')}
              />
              <div className={styles.providerHubActions}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/auth-files?provider=codex')}
                >
                  {t('codex_image_policy.files')}
                  <IconExternalLink size={14} />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/ai-providers?provider=codex&section=image-generation')}
                >
                  {t('codex_image_policy.channels')}
                  <IconExternalLink size={14} />
                </Button>
              </div>
            </div>
          )}
          <ToggleRow
            title={t('config_management.visual.sections.auth.disabled_image_tool_fallback')}
            description={t(
              'config_management.visual.sections.auth.disabled_image_tool_fallback_desc'
            )}
            checked={values.disabledImageGenerationToolFallback}
            disabled={disabled}
            onChange={(disabledImageGenerationToolFallback) =>
              onChange({ disabledImageGenerationToolFallback })
            }
          />
          <SectionGrid>
            <FieldShell
              label={t('config_management.visual.sections.auth.disabled_image_tool_action')}
              hint={t('config_management.visual.sections.auth.disabled_image_tool_action_hint')}
            >
              <Select
                value={values.disabledImageGenerationToolAction}
                options={disabledImageGenerationToolActionOptions}
                disabled={disabled}
                ariaLabel={t('config_management.visual.sections.auth.disabled_image_tool_action')}
                onChange={(disabledImageGenerationToolAction) =>
                  onChange({
                    disabledImageGenerationToolAction:
                      disabledImageGenerationToolAction as VisualConfigValues['disabledImageGenerationToolAction'],
                  })
                }
              />
            </FieldShell>
          </SectionGrid>
          {values.disabledImageGenerationToolAction === 'error' ? (
            <SectionGrid>
              <Input
                label={t(
                  'config_management.visual.sections.auth.disabled_image_tool_error_status_code'
                )}
                type="number"
                placeholder="400"
                value={values.disabledImageGenerationToolError.statusCode}
                onChange={(event) =>
                  onChange({
                    disabledImageGenerationToolError: {
                      ...values.disabledImageGenerationToolError,
                      statusCode: event.target.value,
                    },
                  })
                }
                disabled={disabled}
                error={disabledImageGenerationToolStatusCodeError}
              />
              <Input
                label={t('config_management.visual.sections.auth.disabled_image_tool_error_type')}
                placeholder="image_generation_disabled"
                value={values.disabledImageGenerationToolError.type}
                onChange={(event) =>
                  onChange({
                    disabledImageGenerationToolError: {
                      ...values.disabledImageGenerationToolError,
                      type: event.target.value,
                    },
                  })
                }
                disabled={disabled}
              />
              <Input
                label={t('config_management.visual.sections.auth.disabled_image_tool_error_code')}
                placeholder="image_generation_disabled"
                value={values.disabledImageGenerationToolError.code}
                onChange={(event) =>
                  onChange({
                    disabledImageGenerationToolError: {
                      ...values.disabledImageGenerationToolError,
                      code: event.target.value,
                    },
                  })
                }
                disabled={disabled}
              />
              <Input
                label={t(
                  'config_management.visual.sections.auth.disabled_image_tool_error_message'
                )}
                placeholder="image_generation tool is disabled for this credential"
                value={values.disabledImageGenerationToolError.message}
                onChange={(event) =>
                  onChange({
                    disabledImageGenerationToolError: {
                      ...values.disabledImageGenerationToolError,
                      message: event.target.value,
                    },
                  })
                }
                disabled={disabled}
              />
            </SectionGrid>
          ) : null}
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
