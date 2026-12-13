import { useCallback, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import type { FixedErrorCooldownScope, FixedErrorCooldownVisualEntry } from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { getValidationMessage, hasDirtyConfigField } from '@/features/config/settingsFields';
import { ToggleRow, SectionGrid, PageGroup, FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CooldownSettings({
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  activePageId,
  focusTarget,
  fixedErrorCooldownsErrorCount,
  cooldownSupported,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const noCooldownStatusCodesInputId = useId();

  const noCooldownStatusCodesHintId = `${noCooldownStatusCodesInputId}-hint`;

  const noCooldownStatusCodesErrorId = `${noCooldownStatusCodesInputId}-error`;

  const fixedErrorCooldownScopeOptions = useMemo(
    () => [
      {
        value: 'model',
        label: t('config_management.visual.sections.quota.fixed_error_cooldowns_scope_model'),
      },
      {
        value: 'auth',
        label: t('config_management.visual.sections.quota.fixed_error_cooldowns_scope_auth'),
      },
    ],
    [t]
  );

  const noCooldownStatusCodesError = getValidationMessage(
    t,
    validationErrors?.noCooldownStatusCodes
  );

  const fixedErrorCooldownsDirty = hasDirtyConfigField(dirtyFields, ['fixedErrorCooldowns']);

  const noCooldownStatusCodesDirty = hasDirtyConfigField(dirtyFields, ['noCooldownStatusCodes']);

  const handleFixedErrorCooldownsChange = useCallback(
    (fixedErrorCooldowns: FixedErrorCooldownVisualEntry[]) => onChange({ fixedErrorCooldowns }),
    [onChange]
  );

  const addFixedErrorCooldown = useCallback(() => {
    handleFixedErrorCooldownsChange([
      ...values.fixedErrorCooldowns,
      {
        clientId: makeClientId(),
        statusCode: '',
        messageContains: '',
        cooldownSeconds: '',
        scope: 'model',
      },
    ]);
  }, [handleFixedErrorCooldownsChange, values.fixedErrorCooldowns]);

  const updateFixedErrorCooldown = useCallback(
    (clientId: string, patch: Partial<FixedErrorCooldownVisualEntry>) => {
      handleFixedErrorCooldownsChange(
        values.fixedErrorCooldowns.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleFixedErrorCooldownsChange, values.fixedErrorCooldowns]
  );

  const removeFixedErrorCooldown = useCallback(
    (clientId: string) => {
      handleFixedErrorCooldownsChange(
        values.fixedErrorCooldowns.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleFixedErrorCooldownsChange, values.fixedErrorCooldowns]
  );

  const getFixedErrorCooldownError = useCallback(
    (clientId: string, field: 'statusCode' | 'messageContains' | 'cooldownSeconds') =>
      getValidationMessage(t, validationErrors?.[`fixedErrorCooldowns.${clientId}.${field}`]),
    [t, validationErrors]
  );
  return (
    <>
      <PageGroup active={activePageId === 'global-request'}>
        {cooldownSupported && (
          <SettingsDisclosure
            id="config-cooldown-policy"
            title={t('route_policy.cooling')}
            description={t('route_policy.cooling_hint')}
            focusTarget={focusTarget}
            targetIds={[
              'cooldown-seconds',
              'config-save-cooldown-status',
              'config-model-level-cooling',
            ]}
            dirty={hasDirtyConfigField(dirtyFields, [
              'cooldownScopes',
              'cooldownSeconds',
              'cooldownPersist',
            ])}
            errorCount={validationErrors?.cooldownSeconds ? 1 : 0}
          >
            <ToggleRow
              id="config-save-cooldown-status"
              title={t('route_policy.persist')}
              description={t('route_policy.persist_hint')}
              checked={values.cooldownPersist}
              disabled={disabled}
              onChange={(cooldownPersist) => onChange({ cooldownPersist })}
            />
            <SectionGrid>
              <FieldShell
                htmlFor="cooldown-seconds"
                label={t('route_policy.seconds')}
                hint={t('route_policy.seconds_hint')}
                error={validationErrors?.cooldownSeconds ? t('route_policy.range') : undefined}
              >
                <input
                  className="input"
                  type="number"
                  id="cooldown-seconds"
                  min={-1}
                  max={9223372036}
                  step={1}
                  value={values.cooldownSeconds}
                  disabled={disabled}
                  aria-invalid={Boolean(validationErrors?.cooldownSeconds)}
                  onChange={(e) => onChange({ cooldownSeconds: e.target.value })}
                />
              </FieldShell>
              {Array.from(
                new Set(['codex', 'claude', 'devin', ...Object.keys(values.cooldownScopes)])
              ).map((provider) => (
                <FieldShell
                  key={provider}
                  labelId={`cooling-${provider}`}
                  label={t('route_policy.scope', { provider })}
                >
                  <Select
                    id={provider === 'codex' ? 'config-model-level-cooling' : undefined}
                    ariaLabelledBy={`cooling-${provider}`}
                    disabled={disabled}
                    value={
                      values.cooldownScopes[provider] === undefined
                        ? ''
                        : String(values.cooldownScopes[provider])
                    }
                    options={[
                      { value: '', label: t('route_policy.inherit') },
                      { value: 'true', label: t('route_policy.model') },
                      { value: 'false', label: t('route_policy.credential') },
                    ]}
                    onChange={(value) => {
                      const cooldownScopes = { ...values.cooldownScopes };
                      if (!value) delete cooldownScopes[provider];
                      else cooldownScopes[provider] = value === 'true';
                      onChange({ cooldownScopes });
                    }}
                  />
                </FieldShell>
              ))}
            </SectionGrid>
          </SettingsDisclosure>
        )}
        <SettingsDisclosure
          id="config-fixed-error-cooldowns"
          title={t('config_management.visual.sections.quota.fixed_error_cooldowns')}
          description={t('config_management.visual.sections.quota.fixed_error_cooldowns_desc')}
          summary={t('config_management.settings_center.rules_summary', {
            count: values.fixedErrorCooldowns.length,
          })}
          focusTarget={focusTarget}
          dirty={fixedErrorCooldownsDirty}
          errorCount={fixedErrorCooldownsErrorCount}
        >
          <div className={styles.blockHeaderRow}>
            <div className={styles.fieldHint}>
              {t('config_management.visual.sections.quota.fixed_error_cooldowns_hint')}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addFixedErrorCooldown}
              disabled={disabled}
            >
              {t('config_management.visual.sections.quota.fixed_error_cooldowns_add')}
            </Button>
          </div>
          {values.fixedErrorCooldowns.length === 0 ? (
            <div className={styles.emptyState}>
              {t('config_management.visual.sections.quota.fixed_error_cooldowns_empty')}
            </div>
          ) : (
            <ConfigTable
              numbered
              label={t('config_management.visual.sections.quota.fixed_error_cooldowns')}
              columns={[
                t('config_management.visual.common.rule_column'),
                t('config_management.visual.common.match_column'),
                t('config_management.visual.common.effect_column'),
                t('config_management.visual.common.actions'),
              ]}
            >
              {values.fixedErrorCooldowns.map((rule, index) => {
                const statusCodeError = getFixedErrorCooldownError(rule.clientId, 'statusCode');
                const cooldownSecondsError = getFixedErrorCooldownError(
                  rule.clientId,
                  'cooldownSeconds'
                );
                const messageContainsError = getFixedErrorCooldownError(
                  rule.clientId,
                  'messageContains'
                );

                return (
                  <ConfigTableRow
                    key={rule.clientId}
                    title={t('config_management.visual.sections.quota.fixed_error_cooldowns_rule', {
                      index: index + 1,
                    })}
                    initialExpanded={
                      !baselineValues.fixedErrorCooldowns.some(
                        (saved) => saved.clientId === rule.clientId
                      )
                    }
                    invalid={Boolean(
                      statusCodeError || cooldownSecondsError || messageContainsError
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
                          ['message-contains', rule.messageContains],
                        ]}
                      />,
                      <ConfigSummary
                        entries={[
                          ['cooldown-seconds', rule.cooldownSeconds],
                          [
                            'scope',
                            fixedErrorCooldownScopeOptions.find(
                              (option) => option.value === rule.scope
                            )?.label,
                          ],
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
                        onClick={() => removeFixedErrorCooldown(rule.clientId)}
                      >
                        {t('config_management.visual.common.delete')}
                      </Button>
                    }
                  >
                    <SectionGrid>
                      <Input
                        label={t(
                          'config_management.visual.sections.quota.fixed_error_cooldowns_status_code'
                        )}
                        type="number"
                        placeholder="401"
                        value={rule.statusCode}
                        onChange={(event) =>
                          updateFixedErrorCooldown(rule.clientId, {
                            statusCode: event.target.value,
                          })
                        }
                        disabled={disabled}
                        error={statusCodeError}
                      />
                      <Input
                        label={t(
                          'config_management.visual.sections.quota.fixed_error_cooldowns_cooldown_seconds'
                        )}
                        type="number"
                        placeholder="2592000"
                        value={rule.cooldownSeconds}
                        onChange={(event) =>
                          updateFixedErrorCooldown(rule.clientId, {
                            cooldownSeconds: event.target.value,
                          })
                        }
                        disabled={disabled}
                        error={cooldownSecondsError}
                      />
                      <div className="form-group">
                        <label>
                          {t('config_management.visual.sections.quota.fixed_error_cooldowns_scope')}
                        </label>
                        <Select
                          value={rule.scope}
                          options={fixedErrorCooldownScopeOptions}
                          disabled={disabled}
                          ariaLabel={t(
                            'config_management.visual.sections.quota.fixed_error_cooldowns_scope'
                          )}
                          onChange={(scope) =>
                            updateFixedErrorCooldown(rule.clientId, {
                              scope: scope as FixedErrorCooldownScope,
                            })
                          }
                        />
                      </div>
                    </SectionGrid>
                    <Input
                      label={t(
                        'config_management.visual.sections.quota.fixed_error_cooldowns_message_contains'
                      )}
                      placeholder={t(
                        'config_management.visual.sections.quota.fixed_error_cooldowns_message_placeholder'
                      )}
                      value={rule.messageContains}
                      onChange={(event) =>
                        updateFixedErrorCooldown(rule.clientId, {
                          messageContains: event.target.value,
                        })
                      }
                      disabled={disabled}
                      hint={t(
                        'config_management.visual.sections.quota.fixed_error_cooldowns_message_hint'
                      )}
                      error={messageContainsError}
                    />
                  </ConfigTableRow>
                );
              })}
            </ConfigTable>
          )}
        </SettingsDisclosure>
        <SettingsDisclosure
          id="config-no-cooldown-status-codes"
          title={t('config_management.settings_center.disclosures.cooldown_exceptions.title')}
          description={t(
            'config_management.settings_center.disclosures.cooldown_exceptions.description'
          )}
          focusTarget={focusTarget}
          dirty={noCooldownStatusCodesDirty}
          errorCount={noCooldownStatusCodesError ? 1 : 0}
        >
          <FieldShell
            label={t('config_management.visual.sections.quota.no_cooldown_status_codes')}
            htmlFor={noCooldownStatusCodesInputId}
            hint={t('config_management.visual.sections.quota.no_cooldown_status_codes_desc')}
            hintId={noCooldownStatusCodesHintId}
            error={noCooldownStatusCodesError}
            errorId={noCooldownStatusCodesErrorId}
          >
            <div className={styles.fieldControl}>
              <textarea
                id={noCooldownStatusCodesInputId}
                className={`input ${styles.fieldTextarea}`}
                placeholder="404, 409"
                value={values.noCooldownStatusCodes}
                onChange={(e) => onChange({ noCooldownStatusCodes: e.target.value })}
                disabled={disabled}
                rows={3}
                aria-invalid={Boolean(noCooldownStatusCodesError)}
                aria-describedby={`${noCooldownStatusCodesHintId} ${noCooldownStatusCodesError ? noCooldownStatusCodesErrorId : ''}`.trim()}
              />
            </div>
          </FieldShell>
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
