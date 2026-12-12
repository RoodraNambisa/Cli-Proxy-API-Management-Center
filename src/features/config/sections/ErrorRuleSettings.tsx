import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import { OAuthRequestScopedErrorsEditor } from '@/components/config/OAuthRequestScopedErrorsEditor';
import type { NonRetryableErrorVisualEntry } from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { PageGroup } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ErrorRuleSettings({
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
  nonRetryableErrorsErrorCount,
  oauthRequestScopedErrorsErrorCount,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const nonRetryableErrorsDirty = hasDirtyConfigField(dirtyFields, ['nonRetryableErrors']);

  const handleNonRetryableErrorsChange = useCallback(
    (nonRetryableErrors: NonRetryableErrorVisualEntry[]) => onChange({ nonRetryableErrors }),
    [onChange]
  );

  const addNonRetryableError = useCallback(() => {
    handleNonRetryableErrorsChange([
      ...values.nonRetryableErrors,
      {
        clientId: makeClientId(),
        statusCode: '',
        type: '',
        code: '',
        messageContains: '',
      },
    ]);
  }, [handleNonRetryableErrorsChange, values.nonRetryableErrors]);

  const updateNonRetryableError = useCallback(
    (clientId: string, patch: Partial<NonRetryableErrorVisualEntry>) => {
      handleNonRetryableErrorsChange(
        values.nonRetryableErrors.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleNonRetryableErrorsChange, values.nonRetryableErrors]
  );

  const removeNonRetryableError = useCallback(
    (clientId: string) => {
      handleNonRetryableErrorsChange(
        values.nonRetryableErrors.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleNonRetryableErrorsChange, values.nonRetryableErrors]
  );

  const getNonRetryableError = useCallback(
    (clientId: string, field: 'statusCode' | 'match') =>
      getValidationMessage(t, validationErrors?.[`nonRetryableErrors.${clientId}.${field}`]),
    [t, validationErrors]
  );
  return (
    <>
      <PageGroup active={activePageId === 'global-request'}>
        <SettingsDisclosure
          id="config-oauth-request-scoped-errors"
          title={t('request_scoped_errors.title')}
          description={t('request_scoped_errors.provider_hint')}
          summary={t('config_management.settings_center.rules_summary', {
            count: Object.values(values.oauthRequestScopedErrors).reduce(
              (count, rules) => count + rules.length,
              0
            ),
          })}
          focusTarget={focusTarget}
          dirty={hasDirtyConfigField(dirtyFields, ['oauthRequestScopedErrors'])}
          errorCount={oauthRequestScopedErrorsErrorCount}
        >
          <OAuthRequestScopedErrorsEditor
            value={values.oauthRequestScopedErrors}
            disabled={disabled}
            onChange={(oauthRequestScopedErrors) => onChange({ oauthRequestScopedErrors })}
          />
        </SettingsDisclosure>
        <SettingsDisclosure
          id="config-non-retryable-errors"
          title={t('config_management.visual.sections.network.non_retryable_errors')}
          description={t('config_management.visual.sections.network.non_retryable_errors_desc')}
          summary={t('config_management.settings_center.rules_summary', {
            count: values.nonRetryableErrors.length,
          })}
          focusTarget={focusTarget}
          dirty={nonRetryableErrorsDirty}
          errorCount={nonRetryableErrorsErrorCount}
        >
          <div className={styles.blockHeaderRow}>
            <ConfigHelp
              title={t('config_management.visual.sections.network.non_retryable_errors')}
              text={t('config_management.visual.sections.network.non_retryable_errors_hint')}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addNonRetryableError}
              disabled={disabled}
            >
              {t('config_management.visual.sections.network.non_retryable_errors_add')}
            </Button>
          </div>
          {values.nonRetryableErrors.length === 0 ? (
            <div className={styles.emptyState}>
              {t('config_management.visual.sections.network.non_retryable_errors_empty')}
            </div>
          ) : (
            <ConfigTable
              numbered
              label={t('config_management.visual.sections.network.non_retryable_errors')}
              columns={[
                t('config_management.visual.common.rule_column'),
                t('config_management.visual.common.match_column'),
                t('config_management.visual.common.effect_column'),
                t('config_management.visual.common.actions'),
              ]}
            >
              {values.nonRetryableErrors.map((rule, index) => {
                const statusCodeError = getNonRetryableError(rule.clientId, 'statusCode');
                const matchError = getNonRetryableError(rule.clientId, 'match');

                return (
                  <ConfigTableRow
                    key={rule.clientId}
                    title={t(
                      'config_management.visual.sections.network.non_retryable_errors_rule',
                      { index: index + 1 }
                    )}
                    initialExpanded={
                      !baselineValues.nonRetryableErrors.some(
                        (saved) => saved.clientId === rule.clientId
                      )
                    }
                    invalid={Object.entries(validationErrors ?? {}).some(
                      ([key, error]) =>
                        Boolean(error) && key.startsWith(`nonRetryableErrors.${rule.clientId}.`)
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
                          ['HTTP', rule.statusCode],
                          ['type', rule.type],
                          ['code', rule.code],
                          ['message-contains', rule.messageContains],
                        ]}
                      />,
                      t('config_management.visual.sections.network.non_retryable_errors'),
                    ]}
                    actions={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        className={styles.destructiveAction}
                        onClick={() => removeNonRetryableError(rule.clientId)}
                      >
                        {t('config_management.visual.common.delete')}
                      </Button>
                    }
                  >
                    <div className={styles.nonRetryableErrorGrid}>
                      <Input
                        label={t(
                          'config_management.visual.sections.network.non_retryable_errors_status_code'
                        )}
                        type="number"
                        placeholder="400"
                        value={rule.statusCode}
                        onChange={(event) =>
                          updateNonRetryableError(rule.clientId, {
                            statusCode: event.target.value,
                          })
                        }
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.non_retryable_errors_status_code_hint'
                        )}
                        error={statusCodeError}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.non_retryable_errors_type'
                        )}
                        placeholder="image_generation_user_error"
                        value={rule.type}
                        onChange={(event) =>
                          updateNonRetryableError(rule.clientId, {
                            type: event.target.value,
                          })
                        }
                        disabled={disabled}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.non_retryable_errors_code'
                        )}
                        placeholder="invalid_value"
                        value={rule.code}
                        onChange={(event) =>
                          updateNonRetryableError(rule.clientId, {
                            code: event.target.value,
                          })
                        }
                        disabled={disabled}
                      />
                    </div>
                    <Input
                      label={t(
                        'config_management.visual.sections.network.non_retryable_errors_message_contains'
                      )}
                      placeholder={t(
                        'config_management.visual.sections.network.non_retryable_errors_message_placeholder'
                      )}
                      value={rule.messageContains}
                      onChange={(event) =>
                        updateNonRetryableError(rule.clientId, {
                          messageContains: event.target.value,
                        })
                      }
                      disabled={disabled}
                      hint={t(
                        'config_management.visual.sections.network.non_retryable_errors_message_hint'
                      )}
                      error={matchError}
                    />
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
