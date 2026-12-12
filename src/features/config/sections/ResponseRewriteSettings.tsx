import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ResponseModelRewriteEditor } from '@/components/config/ResponseModelRewriteEditor';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import type { ErrorResponseRewriteVisualEntry } from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import { TagListEditor } from '@/components/config/VisualConfigEditorBlocks';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, PageGroup, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function ResponseRewriteSettings({
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  providerOptions,
  activePageId,
  focusTarget,
  errorResponseRewritesErrorCount,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const errorSources = [{ value: 'local', label: 'Local' }, ...providerOptions];

  const errorResponseRewritesDirty = hasDirtyConfigField(dirtyFields, ['errorResponseRewrites']);

  const handleErrorResponseRewritesChange = useCallback(
    (errorResponseRewrites: ErrorResponseRewriteVisualEntry[]) =>
      onChange({ errorResponseRewrites }),
    [onChange]
  );

  const addErrorResponseRewrite = useCallback(() => {
    handleErrorResponseRewritesChange([
      ...values.errorResponseRewrites,
      {
        clientId: makeClientId(),
        sources: [],
        authPriorities: [],
        statusCode: '',
        messageContains: '',
        responseStatusCode: '',
        responseBodyEnabled: false,
        responseBody: '{}',
      },
    ]);
  }, [handleErrorResponseRewritesChange, values.errorResponseRewrites]);

  const updateErrorResponseRewrite = useCallback(
    (clientId: string, patch: Partial<ErrorResponseRewriteVisualEntry>) => {
      handleErrorResponseRewritesChange(
        values.errorResponseRewrites.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleErrorResponseRewritesChange, values.errorResponseRewrites]
  );

  const removeErrorResponseRewrite = useCallback(
    (clientId: string) => {
      handleErrorResponseRewritesChange(
        values.errorResponseRewrites.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleErrorResponseRewritesChange, values.errorResponseRewrites]
  );

  const getErrorResponseRewriteError = useCallback(
    (
      clientId: string,
      field:
        | 'authPriorities'
        | 'statusCode'
        | 'messageContains'
        | 'responseStatusCode'
        | 'responseBody'
    ) => getValidationMessage(t, validationErrors?.[`errorResponseRewrites.${clientId}.${field}`]),
    [t, validationErrors]
  );
  return (
    <>
      <PageGroup active={activePageId === 'global-request'}>
        <ResponseModelRewriteEditor
          value={values.responseModelRewrite}
          onChange={(responseModelRewrite) => onChange({ responseModelRewrite })}
          disabled={disabled}
          focusTarget={focusTarget}
          dirty={hasDirtyConfigField(dirtyFields, ['responseModelRewrite'])}
        />
        <SettingsDisclosure
          id="config-error-response-rewrites"
          title={t('config_management.visual.sections.network.error_response_rewrites')}
          description={t('config_management.visual.sections.network.error_response_rewrites_desc')}
          summary={t('config_management.settings_center.rules_summary', {
            count: values.errorResponseRewrites.length,
          })}
          focusTarget={focusTarget}
          dirty={errorResponseRewritesDirty}
          errorCount={errorResponseRewritesErrorCount}
        >
          <div className={styles.blockHeaderRow}>
            <ConfigHelp
              title={t('config_management.visual.sections.network.error_response_rewrites')}
              text={t('config_management.visual.sections.network.error_response_rewrites_hint')}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addErrorResponseRewrite}
              disabled={disabled}
            >
              {t('config_management.visual.sections.network.error_response_rewrites_add')}
            </Button>
          </div>

          <ConfigHelp
            title={t('config_management.visual.sections.network.error_response_rewrites')}
            text={[
              t(
                'config_management.visual.sections.network.error_response_rewrites_streaming_notice'
              ),
              t(
                'config_management.visual.sections.network.error_response_rewrites_trust_sse_notice'
              ),
            ].join('\n')}
          />

          {values.errorResponseRewrites.length === 0 ? (
            <div className={styles.emptyState}>
              {t('config_management.visual.sections.network.error_response_rewrites_empty')}
            </div>
          ) : (
            <ConfigTable
              numbered
              label={t('config_management.visual.sections.network.error_response_rewrites')}
              columns={[
                t('config_management.visual.common.rule_column'),
                t('config_management.visual.common.match_column'),
                t('config_management.visual.common.effect_column'),
                t('config_management.visual.common.actions'),
              ]}
            >
              {values.errorResponseRewrites.map((rule, index) => {
                const statusCodeError = getErrorResponseRewriteError(rule.clientId, 'statusCode');
                const authPrioritiesError = getErrorResponseRewriteError(
                  rule.clientId,
                  'authPriorities'
                );
                const messageContainsError = getErrorResponseRewriteError(
                  rule.clientId,
                  'messageContains'
                );
                const responseStatusCodeError = getErrorResponseRewriteError(
                  rule.clientId,
                  'responseStatusCode'
                );
                const responseBodyError = getErrorResponseRewriteError(
                  rule.clientId,
                  'responseBody'
                );
                const responseBodyId = `error-response-rewrite-body-${rule.clientId}`;
                const responseBodyHintId = `${responseBodyId}-hint`;
                const responseBodyErrorId = `${responseBodyId}-error`;
                const sourcesInputId = `error-response-rewrite-sources-${rule.clientId}`;
                const sourcesHintId = `${sourcesInputId}-hint`;
                const authPrioritiesInputId = `error-response-rewrite-auth-priorities-${rule.clientId}`;
                const authPrioritiesHintId = `${authPrioritiesInputId}-hint`;
                const authPrioritiesErrorId = `${authPrioritiesInputId}-error`;
                const ruleSources = rule.sources ?? [];
                const ruleAuthPriorities = rule.authPriorities ?? [];
                const hasLocalPriorityConflict =
                  ruleSources.some((source) => source.trim().toLowerCase() === 'local') &&
                  ruleAuthPriorities.some((priority) => priority.trim() !== '');

                return (
                  <ConfigTableRow
                    key={rule.clientId}
                    title={t(
                      'config_management.visual.sections.network.error_response_rewrites_rule',
                      { index: index + 1 }
                    )}
                    initialExpanded={
                      !baselineValues.errorResponseRewrites.some(
                        (saved) => saved.clientId === rule.clientId
                      )
                    }
                    invalid={Boolean(
                      statusCodeError ||
                      authPrioritiesError ||
                      messageContainsError ||
                      responseStatusCodeError ||
                      responseBodyError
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
                          ['sources', ruleSources.join(', ')],
                          ['priorities', ruleAuthPriorities.join(', ')],
                          ['HTTP', rule.statusCode],
                          ['message-contains', rule.messageContains],
                        ]}
                      />,
                      <ConfigSummary
                        entries={[
                          ['HTTP', rule.responseStatusCode],
                          ['JSON', rule.responseBodyEnabled ? rule.responseBody : undefined],
                        ]}
                      />,
                    ]}
                    actions={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        className={styles.destructiveAction}
                        onClick={() => removeErrorResponseRewrite(rule.clientId)}
                      >
                        {t('config_management.visual.common.delete')}
                      </Button>
                    }
                  >
                    <div className={styles.errorResponseRewriteFilterGrid}>
                      <FieldShell
                        label={t(
                          'config_management.visual.sections.network.error_response_rewrites_sources'
                        )}
                        htmlFor={sourcesInputId}
                        hint={t(
                          'config_management.visual.sections.network.error_response_rewrites_sources_hint'
                        )}
                        hintId={sourcesHintId}
                      >
                        <TagListEditor
                          value={ruleSources}
                          disabled={disabled}
                          inputId={sourcesInputId}
                          inputAriaLabel={t(
                            'config_management.visual.sections.network.error_response_rewrites_sources'
                          )}
                          ariaDescribedBy={sourcesHintId}
                          placeholder={t(
                            'config_management.visual.sections.network.error_response_rewrites_sources_placeholder'
                          )}
                          emptyLabel={t(
                            'config_management.visual.sections.network.error_response_rewrites_sources_empty'
                          )}
                          suggestionOptions={errorSources}
                          suggestionButtonLabel={t(
                            'config_management.visual.sections.network.error_response_rewrites_sources_choose'
                          )}
                          suggestionTitle={t(
                            'config_management.visual.sections.network.error_response_rewrites_sources_choose_title'
                          )}
                          suggestionDescription={t(
                            'config_management.visual.sections.network.error_response_rewrites_sources_choose_desc'
                          )}
                          onChange={(sources) =>
                            updateErrorResponseRewrite(rule.clientId, {
                              sources: sources.map((source) => source.trim().toLowerCase()),
                            })
                          }
                        />
                      </FieldShell>
                      <FieldShell
                        label={t(
                          'config_management.visual.sections.network.error_response_rewrites_auth_priorities'
                        )}
                        htmlFor={authPrioritiesInputId}
                        hint={t(
                          'config_management.visual.sections.network.error_response_rewrites_auth_priorities_hint'
                        )}
                        hintId={authPrioritiesHintId}
                        error={authPrioritiesError}
                        errorId={authPrioritiesErrorId}
                      >
                        <TagListEditor
                          value={ruleAuthPriorities}
                          disabled={disabled}
                          inputId={authPrioritiesInputId}
                          inputAriaLabel={t(
                            'config_management.visual.sections.network.error_response_rewrites_auth_priorities'
                          )}
                          ariaDescribedBy={`${authPrioritiesHintId}${
                            authPrioritiesError ? ` ${authPrioritiesErrorId}` : ''
                          }`}
                          ariaInvalid={Boolean(authPrioritiesError)}
                          placeholder={t(
                            'config_management.visual.sections.network.error_response_rewrites_auth_priorities_placeholder'
                          )}
                          emptyLabel={t(
                            'config_management.visual.sections.network.error_response_rewrites_auth_priorities_empty'
                          )}
                          onChange={(authPriorities) =>
                            updateErrorResponseRewrite(rule.clientId, {
                              authPriorities,
                            })
                          }
                        />
                      </FieldShell>
                    </div>

                    {hasLocalPriorityConflict ? (
                      <div className={styles.errorRewriteFilterWarning} role="note">
                        {t(
                          'config_management.visual.sections.network.error_response_rewrites_local_priority_warning'
                        )}
                      </div>
                    ) : null}

                    <div className={styles.errorResponseRewriteGrid}>
                      <Input
                        label={t(
                          'config_management.visual.sections.network.error_response_rewrites_status_code'
                        )}
                        type="number"
                        min={0}
                        max={599}
                        placeholder="400"
                        value={rule.statusCode}
                        onChange={(event) =>
                          updateErrorResponseRewrite(rule.clientId, {
                            statusCode: event.target.value,
                          })
                        }
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.error_response_rewrites_status_code_hint'
                        )}
                        error={statusCodeError}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.error_response_rewrites_message_contains'
                        )}
                        placeholder={t(
                          'config_management.visual.sections.network.error_response_rewrites_message_placeholder'
                        )}
                        value={rule.messageContains}
                        onChange={(event) =>
                          updateErrorResponseRewrite(rule.clientId, {
                            messageContains: event.target.value,
                          })
                        }
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.error_response_rewrites_message_hint'
                        )}
                        error={messageContainsError}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.network.error_response_rewrites_response_status_code'
                        )}
                        type="number"
                        min={0}
                        max={599}
                        placeholder="429"
                        value={rule.responseStatusCode}
                        onChange={(event) =>
                          updateErrorResponseRewrite(rule.clientId, {
                            responseStatusCode: event.target.value,
                          })
                        }
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.error_response_rewrites_response_status_code_hint'
                        )}
                        error={responseStatusCodeError}
                      />
                    </div>

                    <ToggleRow
                      title={t(
                        'config_management.visual.sections.network.error_response_rewrites_response_body'
                      )}
                      description={t(
                        'config_management.visual.sections.network.error_response_rewrites_response_body_toggle_hint'
                      )}
                      checked={rule.responseBodyEnabled}
                      onChange={(responseBodyEnabled) =>
                        updateErrorResponseRewrite(rule.clientId, { responseBodyEnabled })
                      }
                      disabled={disabled}
                    />

                    {rule.responseBodyEnabled ? (
                      <FieldShell
                        label={t(
                          'config_management.visual.sections.network.error_response_rewrites_response_body_json'
                        )}
                        htmlFor={responseBodyId}
                        hint={t(
                          'config_management.visual.sections.network.error_response_rewrites_response_body_hint'
                        )}
                        hintId={responseBodyHintId}
                        error={responseBodyError}
                        errorId={responseBodyErrorId}
                      >
                        <div className={styles.fieldControl}>
                          <textarea
                            id={responseBodyId}
                            className={`input ${styles.fieldTextarea} ${styles.errorResponseBodyEditor}`}
                            value={rule.responseBody}
                            onChange={(event) =>
                              updateErrorResponseRewrite(rule.clientId, {
                                responseBody: event.target.value,
                              })
                            }
                            disabled={disabled}
                            rows={5}
                            spellCheck={false}
                            aria-invalid={Boolean(responseBodyError)}
                            aria-describedby={`${responseBodyHintId} ${responseBodyError ? responseBodyErrorId : ''}`.trim()}
                          />
                        </div>
                      </FieldShell>
                    ) : responseBodyError ? (
                      <div className="error-box">{responseBodyError}</div>
                    ) : null}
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
