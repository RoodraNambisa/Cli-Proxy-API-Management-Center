import { AuthImagePriorityFields } from '@/components/config/AuthImagePriorityFields';
import { useConfigStore } from '@/stores/useConfigStore';
import {
  AUTH_IMAGE_PRIORITY_CAPABILITY,
  authImagePriorityScope,
} from '@/utils/authModelExclusions';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import { OAuthSettingsEditor } from '@/components/config/OAuthSettingsEditor';
import type { AuthModelExclusionVisualEntry } from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import {
  isAuthModelExclusionAllMode,
  normalizeAuthModelExclusionModels,
} from '@/utils/authModelExclusions';
import { TagListEditor } from '@/components/config/VisualConfigEditorBlocks';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, PageGroup, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ExclusionSettings({
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  providerOptions,
  activePageId,
  focusTarget,
  authModelExclusionsErrorCount,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const oauthSettingsSupported = useConfigStore(
    (state) => state.config?.raw?.['oauth-settings-supported'] === true
  );

  const imagePrioritySupported = useConfigStore(
    (state) => state.config?.raw?.[AUTH_IMAGE_PRIORITY_CAPABILITY] === true
  );

  const authModelExclusionsDirty = hasDirtyConfigField(dirtyFields, ['authModelExclusions']);

  const handleAuthModelExclusionsChange = useCallback(
    (authModelExclusions: AuthModelExclusionVisualEntry[]) => onChange({ authModelExclusions }),
    [onChange]
  );

  const addAuthModelExclusion = useCallback(() => {
    handleAuthModelExclusionsChange([
      ...values.authModelExclusions,
      {
        clientId: makeClientId(),
        providers: [],
        models: [''],
        priorities: [],
        keywordContains: [],
        disableImageGeneration: false,
      },
    ]);
  }, [handleAuthModelExclusionsChange, values.authModelExclusions]);

  const updateAuthModelExclusion = useCallback(
    (clientId: string, patch: Partial<AuthModelExclusionVisualEntry>) => {
      handleAuthModelExclusionsChange(
        values.authModelExclusions.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleAuthModelExclusionsChange, values.authModelExclusions]
  );

  const removeAuthModelExclusion = useCallback(
    (clientId: string) => {
      handleAuthModelExclusionsChange(
        values.authModelExclusions.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleAuthModelExclusionsChange, values.authModelExclusions]
  );

  const getAuthModelExclusionError = useCallback(
    (
      clientId: string,
      field: 'models' | 'priorities' | 'match' | 'disableImageGenerationPriorities'
    ) => getValidationMessage(t, validationErrors?.[`authModelExclusions.${clientId}.${field}`]),
    [t, validationErrors]
  );
  return (
    <>
      <PageGroup active={activePageId === 'global-credentials'}>
        {oauthSettingsSupported && (
          <SettingsDisclosure
            id="config-oauth-settings"
            title={t('oauth_model_alias.windows_title')}
            description={t('oauth_model_alias.windows_hint')}
            focusTarget={focusTarget}
            dirty={hasDirtyConfigField(dirtyFields, ['oauthSettings'])}
            errorCount={validationErrors?.oauthSettings ? 1 : 0}
            summary={t('config_management.settings_center.rules_summary', {
              count: values.oauthSettings.length,
            })}
          >
            <OAuthSettingsEditor
              value={values.oauthSettings}
              disabled={disabled}
              onChange={(oauthSettings) => onChange({ oauthSettings })}
            />
          </SettingsDisclosure>
        )}
        <SettingsDisclosure
          id="config-auth-model-exclusions"
          title={t('config_management.visual.sections.auth.auth_model_exclusions')}
          description={t('config_management.visual.sections.auth.auth_model_exclusions_desc')}
          summary={t('config_management.settings_center.rules_summary', {
            count: values.authModelExclusions.length,
          })}
          focusTarget={focusTarget}
          dirty={authModelExclusionsDirty}
          errorCount={authModelExclusionsErrorCount}
        >
          <div className={styles.blockHeaderRow}>
            <ConfigHelp
              title={t('config_management.visual.sections.auth.auth_model_exclusions')}
              text={t('config_management.visual.sections.auth.auth_model_exclusions_hint')}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addAuthModelExclusion}
              disabled={disabled}
            >
              {t('config_management.visual.sections.auth.auth_model_exclusions_add')}
            </Button>
          </div>
          {values.authModelExclusions.length === 0 ? (
            <div className={styles.emptyState}>
              {t('config_management.visual.sections.auth.auth_model_exclusions_empty')}
            </div>
          ) : (
            <ConfigTable
              numbered
              label={t('config_management.visual.sections.auth.auth_model_exclusions')}
              columns={[
                t('config_management.visual.common.rule_column'),
                t('config_management.visual.common.match_column'),
                t('config_management.visual.common.effect_column'),
                t('config_management.visual.common.actions'),
              ]}
            >
              {values.authModelExclusions.map((rule, index) => {
                const modelsError = getAuthModelExclusionError(rule.clientId, 'models');
                const prioritiesError = getAuthModelExclusionError(rule.clientId, 'priorities');
                const matchError = getAuthModelExclusionError(rule.clientId, 'match');
                const modelTags = normalizeAuthModelExclusionModels(rule.models);
                const allModelMode = isAuthModelExclusionAllMode(modelTags);
                const matchedPriorities = rule.priorities.length
                  ? t('auth_image_priority.priority', { priority: rule.priorities.join('、') })
                  : t('auth_image_priority.all');
                const imagePriorities =
                  authImagePriorityScope(rule) === 'selected'
                    ? rule.disableImageGenerationPriorities?.length
                      ? t('auth_image_priority.priority', {
                          priority: rule.disableImageGenerationPriorities.join('、'),
                        })
                      : t('auth_image_priority.empty')
                    : matchedPriorities;

                return (
                  <ConfigTableRow
                    key={rule.clientId}
                    title={t('config_management.visual.sections.auth.auth_model_exclusions_rule', {
                      index: index + 1,
                    })}
                    initialExpanded={
                      !baselineValues.authModelExclusions.some(
                        (saved) => saved.clientId === rule.clientId
                      )
                    }
                    invalid={Object.entries(validationErrors ?? {}).some(
                      ([key, error]) =>
                        Boolean(error) && key.startsWith(`authModelExclusions.${rule.clientId}.`)
                    )}
                    labels={[
                      t('config_management.visual.common.rule_column'),
                      t('config_management.visual.common.match_column'),
                      t('config_management.visual.common.effect_column'),
                    ]}
                    cells={[
                      <strong>#{index + 1}</strong>,
                      <ConfigSummary
                        entries={[
                          ['providers', rule.providers.join(', ')],
                          ['priorities', rule.priorities.join(', ')],
                          ['keyword-contains', rule.keywordContains.join(', ')],
                        ]}
                      />,
                      <div>
                        <ConfigSummary entries={[['models', modelTags.join(', ')]]} />
                        {modelTags.length > 0 && (
                          <div>
                            {t('auth_image_priority.models_summary', {
                              priorities: matchedPriorities,
                            })}
                          </div>
                        )}
                        {rule.disableImageGeneration && (
                          <strong>
                            {t('auth_image_priority.image_summary', {
                              priorities: imagePriorities,
                            })}
                          </strong>
                        )}
                      </div>,
                    ]}
                    actions={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        className={styles.destructiveAction}
                        onClick={() => removeAuthModelExclusion(rule.clientId)}
                      >
                        {t('config_management.visual.common.delete')}
                      </Button>
                    }
                  >
                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.auth.auth_model_exclusions_disable_image_generation'
                      )}
                      description={t(
                        imagePrioritySupported
                          ? 'auth_image_priority.description'
                          : 'config_management.visual.sections.auth.auth_model_exclusions_disable_image_generation_desc'
                      )}
                      checked={rule.disableImageGeneration}
                      disabled={disabled}
                      onChange={(disableImageGeneration) =>
                        updateAuthModelExclusion(rule.clientId, {
                          disableImageGeneration,
                        })
                      }
                    />
                    {rule.disableImageGeneration && imagePrioritySupported && (
                      <AuthImagePriorityFields
                        rule={rule}
                        disabled={disabled}
                        error={getAuthModelExclusionError(
                          rule.clientId,
                          'disableImageGenerationPriorities'
                        )}
                        onChange={(patch) => updateAuthModelExclusion(rule.clientId, patch)}
                      />
                    )}
                    {rule.disableImageGeneration &&
                      !imagePrioritySupported &&
                      authImagePriorityScope(rule) === 'selected' && (
                        <div className="error-box" role="alert">
                          {t('auth_image_priority.upgrade')}
                        </div>
                      )}
                    <FieldShell
                      label={t(
                        'config_management.visual.sections.auth.auth_model_exclusions_models'
                      )}
                      hint={t(
                        rule.disableImageGeneration
                          ? imagePrioritySupported
                            ? 'auth_image_priority.models_hint'
                            : 'config_management.visual.sections.auth.auth_model_exclusions_models_hint_disable_image'
                          : 'config_management.visual.sections.auth.auth_model_exclusions_models_hint'
                      )}
                      error={modelsError}
                    >
                      <TagListEditor
                        value={modelTags}
                        disabled={disabled}
                        placeholder={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_models_placeholder'
                        )}
                        emptyLabel={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_models_empty'
                        )}
                        onChange={(models) =>
                          updateAuthModelExclusion(rule.clientId, {
                            models: normalizeAuthModelExclusionModels(models),
                          })
                        }
                      />
                      {allModelMode ? (
                        <div className={styles.fieldHint}>
                          {t(
                            'config_management.visual.sections.auth.auth_model_exclusions_models_all_mode_hint'
                          )}
                        </div>
                      ) : null}
                    </FieldShell>
                    <FieldShell
                      label={t(
                        'config_management.visual.sections.auth.auth_model_exclusions_providers'
                      )}
                      hint={t(
                        'config_management.visual.sections.auth.auth_model_exclusions_providers_hint'
                      )}
                      error={matchError}
                    >
                      <TagListEditor
                        value={rule.providers}
                        suggestionOptions={providerOptions}
                        disabled={disabled}
                        placeholder={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_providers_placeholder'
                        )}
                        emptyLabel={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_providers_empty'
                        )}
                        onChange={(providers) =>
                          updateAuthModelExclusion(rule.clientId, { providers })
                        }
                      />
                    </FieldShell>
                    <div className={styles.authModelExclusionGrid}>
                      <FieldShell
                        label={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_priorities'
                        )}
                        hint={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_priorities_hint'
                        )}
                        error={prioritiesError}
                      >
                        <TagListEditor
                          value={rule.priorities}
                          disabled={disabled}
                          placeholder={t(
                            'config_management.visual.sections.auth.auth_model_exclusions_priorities_placeholder'
                          )}
                          emptyLabel={t(
                            'config_management.visual.sections.auth.auth_model_exclusions_priorities_empty'
                          )}
                          onChange={(priorities) =>
                            updateAuthModelExclusion(rule.clientId, { priorities })
                          }
                        />
                      </FieldShell>
                      <FieldShell
                        label={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains'
                        )}
                        hint={t(
                          'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains_hint'
                        )}
                      >
                        <TagListEditor
                          value={rule.keywordContains}
                          disabled={disabled}
                          placeholder={t(
                            'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains_placeholder'
                          )}
                          emptyLabel={t(
                            'config_management.visual.sections.auth.auth_model_exclusions_keyword_contains_empty'
                          )}
                          onChange={(keywordContains) =>
                            updateAuthModelExclusion(rule.clientId, { keywordContains })
                          }
                        />
                      </FieldShell>
                    </div>
                  </ConfigTableRow>
                );
              })}
            </ConfigTable>
          )}
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
