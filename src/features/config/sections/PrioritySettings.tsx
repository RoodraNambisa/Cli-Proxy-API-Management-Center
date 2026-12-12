import { TierSelect } from '@/components/providers/ServiceTierPolicy';
import { CodexIdentityEditor } from '@/features/codexIdentity/CodexIdentityEditor';
import { QueueFields } from '@/features/traffic/QueueFields';
import { RoutingCredentialPicker } from '@/components/config/RoutingCredentialPicker';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import type {
  RoutingPriorityOverrideStrategy,
  RoutingPriorityOverrideVisualEntry,
  RoutingSubscriptionOverrideVisualEntry,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import { TagListEditor } from '@/components/config/VisualConfigEditorBlocks';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import {
  getValidationMessage,
  limitOverrideSummary,
  hasDirtyConfigField,
} from '@/features/config/settingsFields';
import { FieldShell } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function PrioritySettings({
  values,
  baselineValues,
  validationErrors,
  disabled,
  dirtyFields,
  onChange,
  providerOptions,
  focusTarget,
  focusRequest,
  selectedPriority,
  admissionSupported,
  codexIdentitySupported,
  tierSupported,
  spilloverSupported,
  routingPriorityOverridesErrorCount,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const routingPlanTypeSuggestionOptions = useMemo(
    () => [
      {
        value: 'free',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_free'
        ),
      },
      {
        value: 'plus',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_plus'
        ),
      },
      {
        value: 'pro',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_pro'
        ),
      },
      {
        value: 'team',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_team'
        ),
      },
      {
        value: 'business',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_business'
        ),
      },
      {
        value: 'enterprise',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_enterprise'
        ),
      },
      {
        value: 'go',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_go'
        ),
      },
      {
        value: 'k12',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_k12'
        ),
      },
      {
        value: 'free_workspace',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_free_workspace'
        ),
      },
      {
        value: 'prolite',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_prolite'
        ),
      },
      {
        value: 'education',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_education'
        ),
      },
      {
        value: 'edu',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_edu'
        ),
      },
      {
        value: 'edu_plus',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_edu_plus'
        ),
      },
      {
        value: 'edu_pro',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_edu_pro'
        ),
      },
      {
        value: 'enterprise_cbp_automation',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_enterprise_cbp_automation'
        ),
      },
      {
        value: 'enterprise_cbp_usage_based',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_enterprise_cbp_usage_based'
        ),
      },
      {
        value: 'finserv',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_finserv'
        ),
      },
      {
        value: 'hc',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_hc'
        ),
      },
      {
        value: 'quorum',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_quorum'
        ),
      },
      {
        value: 'sci',
        label: t(
          'config_management.visual.sections.network.priority_subscription_overrides_plan_type_sci'
        ),
      },
    ],
    [t]
  );

  const routingPriorityOverrideStrategyOptions = useMemo(
    () => [
      {
        value: '',
        label: t('config_management.visual.sections.network.priority_overrides_strategy_inherit'),
      },
      {
        value: 'round-robin',
        label: t('config_management.visual.sections.network.strategy_round_robin'),
      },
      {
        value: 'weighted-round-robin',
        label: t('config_management.visual.sections.network.strategy_weighted_round_robin'),
      },
      {
        value: 'fill-first',
        label: t('config_management.visual.sections.network.strategy_fill_first'),
      },
      {
        value: 'random',
        label: t('config_management.visual.sections.network.strategy_random'),
      },
    ],
    [t]
  );

  const routingPriorityOverridesDirty = hasDirtyConfigField(dirtyFields, [
    'routingPriorityOverrides',
  ]);

  const handleRoutingPriorityOverridesChange = useCallback(
    (routingPriorityOverrides: RoutingPriorityOverrideVisualEntry[]) =>
      onChange({ routingPriorityOverrides }),
    [onChange]
  );

  const addRoutingPriorityOverride = useCallback(
    (priority = '') => {
      handleRoutingPriorityOverridesChange([
        ...values.routingPriorityOverrides,
        {
          clientId: makeClientId(),
          priority,
          strategy: '',
          maxRetryCredentials: '',
          fillFirstRange: '',
          fillFirstPerAuthRpm: '',
          perAuthRequestLimit: '',
          perAuthRequestWindowMinutes: '',
          subscriptionOverrides: [],
        },
      ]);
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );

  const updateRoutingPriorityOverride = useCallback(
    (clientId: string, patch: Partial<RoutingPriorityOverrideVisualEntry>) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === clientId ? { ...rule, ...patch } : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );

  const removeRoutingPriorityOverride = useCallback(
    (clientId: string) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.filter((rule) => rule.clientId !== clientId)
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );

  const addRoutingSubscriptionOverride = useCallback(
    (priorityClientId: string) => {
      const subscriptionOverride: RoutingSubscriptionOverrideVisualEntry = {
        clientId: makeClientId(),
        providers: [],
        planTypes: [],
        perAuthRequestLimit: '',
        perAuthRequestWindowMinutes: '',
      };
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === priorityClientId
            ? {
                ...rule,
                subscriptionOverrides: [...rule.subscriptionOverrides, subscriptionOverride],
              }
            : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );

  const updateRoutingSubscriptionOverride = useCallback(
    (
      priorityClientId: string,
      subscriptionClientId: string,
      patch: Partial<RoutingSubscriptionOverrideVisualEntry>
    ) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === priorityClientId
            ? {
                ...rule,
                subscriptionOverrides: rule.subscriptionOverrides.map((subscriptionRule) =>
                  subscriptionRule.clientId === subscriptionClientId
                    ? { ...subscriptionRule, ...patch }
                    : subscriptionRule
                ),
              }
            : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );

  const removeRoutingSubscriptionOverride = useCallback(
    (priorityClientId: string, subscriptionClientId: string) => {
      handleRoutingPriorityOverridesChange(
        values.routingPriorityOverrides.map((rule) =>
          rule.clientId === priorityClientId
            ? {
                ...rule,
                subscriptionOverrides: rule.subscriptionOverrides.filter(
                  (subscriptionRule) => subscriptionRule.clientId !== subscriptionClientId
                ),
              }
            : rule
        )
      );
    },
    [handleRoutingPriorityOverridesChange, values.routingPriorityOverrides]
  );

  const getRoutingPriorityOverrideError = useCallback(
    (
      clientId: string,
      field:
        | 'priority'
        | 'maxRetryCredentials'
        | 'fillFirstRange'
        | 'fillFirstPerAuthRpm'
        | 'perAuthRequestLimit'
        | 'perAuthRequestWindowMinutes'
    ) =>
      getValidationMessage(t, validationErrors?.[`routingPriorityOverrides.${clientId}.${field}`]),
    [t, validationErrors]
  );

  const getRoutingSubscriptionOverrideError = useCallback(
    (
      priorityClientId: string,
      subscriptionClientId: string,
      field: 'planTypes' | 'credentials' | 'perAuthRequestLimit' | 'perAuthRequestWindowMinutes'
    ) =>
      getValidationMessage(
        t,
        validationErrors?.[
          `routingPriorityOverrides.${priorityClientId}.subscriptionOverrides.${subscriptionClientId}.${field}`
        ]
      ),
    [t, validationErrors]
  );
  const selectedRule =
    selectedPriority === undefined
      ? undefined
      : values.routingPriorityOverrides.find(
          (rule) =>
            rule.priority.trim() !== '' && Number(rule.priority) === Number(selectedPriority)
        );
  const missingPriority = selectedPriority !== undefined && !selectedRule;
  return (
    <>
      <SettingsDisclosure
        id="config-routing-priority-overrides"
        title={t('config_management.visual.sections.network.priority_overrides')}
        description={t('config_management.visual.sections.network.priority_overrides_desc')}
        summary={t('config_management.settings_center.rules_summary', {
          count: values.routingPriorityOverrides.length,
        })}
        focusTarget={focusTarget}
        dirty={routingPriorityOverridesDirty}
        errorCount={routingPriorityOverridesErrorCount}
      >
        <div className={styles.blockHeaderRow}>
          <ConfigHelp
            title={t('config_management.visual.sections.network.priority_overrides')}
            text={t('config_management.visual.sections.network.priority_overrides_hint')}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            id={missingPriority ? 'rule-' + selectedPriority + '-priority' : undefined}
            onClick={() => addRoutingPriorityOverride(missingPriority ? selectedPriority : '')}
            disabled={disabled}
          >
            {missingPriority
              ? t('settings_hub.add_priority', { value: selectedPriority })
              : t('config_management.visual.sections.network.priority_overrides_add')}
          </Button>
        </div>
        {values.routingPriorityOverrides.length === 0 ? (
          <div className={styles.emptyState}>
            {t('config_management.visual.sections.network.priority_overrides_empty')}
          </div>
        ) : (
          <ConfigTable
            numbered
            label={t('config_management.visual.sections.network.priority_overrides')}
            columns={[
              t('config_management.visual.common.rule_column'),
              t('config_management.visual.common.match_column'),
              t('config_management.visual.common.effect_column'),
              t('config_management.visual.common.actions'),
            ]}
          >
            {values.routingPriorityOverrides.map((rule, index) => {
              const priorityError = getRoutingPriorityOverrideError(rule.clientId, 'priority');
              const selected = selectedRule === rule;
              const fieldId = (field: string) =>
                selected ? 'rule-' + selectedPriority + '-' + field : undefined;
              const maxRetryCredentialsError = getRoutingPriorityOverrideError(
                rule.clientId,
                'maxRetryCredentials'
              );
              const fillFirstRangeError = getRoutingPriorityOverrideError(
                rule.clientId,
                'fillFirstRange'
              );
              const fillFirstPerAuthRpmError = getRoutingPriorityOverrideError(
                rule.clientId,
                'fillFirstPerAuthRpm'
              );
              const perAuthRequestLimitError = getRoutingPriorityOverrideError(
                rule.clientId,
                'perAuthRequestLimit'
              );
              const perAuthRequestWindowMinutesError = getRoutingPriorityOverrideError(
                rule.clientId,
                'perAuthRequestWindowMinutes'
              );
              const strategyLabelId = `routing-priority-${rule.clientId}-strategy-label`;
              const effectiveStrategy = rule.strategy || values.routingStrategy;
              const effectivePerAuthRequestLimit = Number(
                rule.perAuthRequestLimit.trim()
                  ? rule.perAuthRequestLimit
                  : values.routingPerAuthRequestLimit
              );

              return (
                <ConfigTableRow
                  key={rule.clientId}
                  reveal={selected ? focusRequest : undefined}
                  title={t('config_management.visual.sections.network.priority_overrides_rule', {
                    index: index + 1,
                  })}
                  initialExpanded={
                    !baselineValues.routingPriorityOverrides.some(
                      (saved) => saved.clientId === rule.clientId
                    )
                  }
                  invalid={Object.entries(validationErrors ?? {}).some(
                    ([key, error]) =>
                      Boolean(error) && key.startsWith(`routingPriorityOverrides.${rule.clientId}.`)
                  )}
                  labels={[
                    t('config_management.visual.common.rule_column'),
                    t('config_management.visual.common.match_column'),
                    t('config_management.visual.common.effect_column'),
                  ]}
                  cells={[
                    <strong>#{index + 1}</strong>,
                    <ConfigSummary entries={[['priority', rule.priority]]} />,
                    <ConfigSummary
                      empty={t('config_management.visual.common.inherit_global')}
                      entries={[
                        ['strategy', rule.strategy],
                        [
                          t('tier_policy.title'),
                          tierSupported && rule.serviceTierPolicy
                            ? t('tier_policy.' + rule.serviceTierPolicy)
                            : '',
                        ],
                        [
                          t('fill_order.spillover'),
                          rule.sessionAffinityCapacitySpillover === undefined
                            ? ''
                            : t(
                                rule.sessionAffinityCapacitySpillover
                                  ? 'codex_identity.on'
                                  : 'codex_identity.off'
                              ),
                        ],
                        [
                          'Codex',
                          codexIdentitySupported && rule.codex && Object.keys(rule.codex).length
                            ? t('codex_identity.overridden', {
                                count: Object.keys(rule.codex).length,
                              })
                            : '',
                        ],
                        ['max-retry-credentials', rule.maxRetryCredentials],
                        ['fill-first-range', rule.fillFirstRange],
                        ['fill-first-per-auth-rpm', rule.fillFirstPerAuthRpm],
                        [
                          'per-auth-request-limit',
                          limitOverrideSummary(rule.perAuthRequestLimit, t),
                        ],
                        [
                          'per-auth-request-window-minutes',
                          effectivePerAuthRequestLimit > 0 ? rule.perAuthRequestWindowMinutes : '',
                        ],
                        ['per-auth-concurrency', limitOverrideSummary(rule.perAuthConcurrency, t)],
                        [
                          'subscription-overrides',
                          rule.subscriptionOverrides.length
                            ? t('config_management.settings_center.rules_summary', {
                                count: rule.subscriptionOverrides.length,
                              })
                            : '',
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
                      onClick={() => removeRoutingPriorityOverride(rule.clientId)}
                    >
                      {t('config_management.visual.common.delete')}
                    </Button>
                  }
                >
                  {codexIdentitySupported && (
                    <CodexIdentityEditor
                      id={`codex-identity-${rule.clientId}`}
                      value={rule.codex}
                      error={getValidationMessage(
                        t,
                        validationErrors?.[`routingPriorityOverrides.${rule.clientId}.codex`]
                      )}
                      disabled={disabled}
                      onChange={(codex) => updateRoutingPriorityOverride(rule.clientId, { codex })}
                    />
                  )}
                  <div
                    className={`${styles.priorityOverrideGrid} ${
                      effectiveStrategy === 'fill-first' ? styles.priorityOverrideGridWithFill : ''
                    }`}
                  >
                    <Input
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_priority'
                      )}
                      type="number"
                      placeholder="0"
                      id={fieldId('priority')}
                      value={rule.priority}
                      onChange={(event) =>
                        updateRoutingPriorityOverride(rule.clientId, {
                          priority: event.target.value,
                        })
                      }
                      disabled={disabled}
                      error={priorityError}
                    />
                    <FieldShell
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_strategy'
                      )}
                      labelId={strategyLabelId}
                    >
                      <Select
                        value={rule.strategy}
                        options={routingPriorityOverrideStrategyOptions}
                        disabled={disabled}
                        ariaLabelledBy={strategyLabelId}
                        onChange={(strategy) =>
                          updateRoutingPriorityOverride(rule.clientId, {
                            strategy: strategy as RoutingPriorityOverrideStrategy,
                          })
                        }
                      />
                    </FieldShell>
                    <Input
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_max_retry_credentials'
                      )}
                      type="number"
                      placeholder={t(
                        'config_management.visual.sections.network.priority_overrides_inherit_global'
                      )}
                      value={rule.maxRetryCredentials}
                      onChange={(event) =>
                        updateRoutingPriorityOverride(rule.clientId, {
                          maxRetryCredentials: event.target.value,
                        })
                      }
                      disabled={disabled}
                      error={maxRetryCredentialsError}
                    />
                    {tierSupported && (
                      <FieldShell label={t('tier_policy.title')} labelId={'tier-' + rule.clientId}>
                        <TierSelect
                          disabled={disabled}
                          id={fieldId('tier')}
                          value={rule.serviceTierPolicy}
                          inheritLabel={
                            values.routingServiceTierPolicy === 'inherit'
                              ? t('tier_policy.inherit_legacy')
                              : t('tier_policy.inherit') +
                                ' · ' +
                                t('tier_policy.' + values.routingServiceTierPolicy)
                          }
                          onChange={(value) =>
                            updateRoutingPriorityOverride(rule.clientId, {
                              serviceTierPolicy: value === 'inherit' ? undefined : value,
                            })
                          }
                        />
                      </FieldShell>
                    )}
                    {spilloverSupported && (
                      <FieldShell
                        label={t('fill_order.spillover')}
                        labelId={`spillover-${rule.clientId}`}
                      >
                        <Select
                          ariaLabelledBy={`spillover-${rule.clientId}`}
                          value={
                            rule.sessionAffinityCapacitySpillover === undefined
                              ? ''
                              : String(rule.sessionAffinityCapacitySpillover)
                          }
                          options={[
                            { value: '', label: t('traffic.inherit') },
                            { value: 'true', label: t('codex_identity.on') },
                            { value: 'false', label: t('codex_identity.off') },
                          ]}
                          disabled={disabled}
                          onChange={(value) =>
                            updateRoutingPriorityOverride(rule.clientId, {
                              sessionAffinityCapacitySpillover:
                                value === '' ? undefined : value === 'true',
                            })
                          }
                        />
                      </FieldShell>
                    )}
                    {admissionSupported && (
                      <>
                        <Input
                          label={t('traffic.credential_limit')}
                          type="number"
                          min={0}
                          id={fieldId('concurrency')}
                          value={rule.perAuthConcurrency ?? ''}
                          placeholder={t('traffic.inherit')}
                          disabled={disabled}
                          onChange={(e) =>
                            updateRoutingPriorityOverride(rule.clientId, {
                              perAuthConcurrency: e.target.value,
                            })
                          }
                        />
                        <QueueFields
                          id={fieldId('queue')}
                          inherit
                          value={rule.queue}
                          disabled={disabled}
                          onChange={(queue) =>
                            updateRoutingPriorityOverride(rule.clientId, { queue })
                          }
                        />
                      </>
                    )}
                    <Input
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_limit'
                      )}
                      type="number"
                      min={0}
                      placeholder={t(
                        'config_management.visual.sections.network.priority_overrides_inherit_global'
                      )}
                      id={fieldId('limit')}
                      value={rule.perAuthRequestLimit}
                      onChange={(event) =>
                        updateRoutingPriorityOverride(rule.clientId, {
                          perAuthRequestLimit: event.target.value,
                        })
                      }
                      disabled={disabled}
                      hint={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_limit_hint'
                      )}
                      error={perAuthRequestLimitError}
                    />
                    <Input
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes'
                      )}
                      type="number"
                      min={1}
                      placeholder={t(
                        'config_management.visual.sections.network.priority_overrides_inherit_global'
                      )}
                      value={rule.perAuthRequestWindowMinutes}
                      onChange={(event) =>
                        updateRoutingPriorityOverride(rule.clientId, {
                          perAuthRequestWindowMinutes: event.target.value,
                        })
                      }
                      disabled={disabled}
                      hint={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes_hint'
                      )}
                      error={perAuthRequestWindowMinutesError}
                    />
                    {effectiveStrategy === 'fill-first' && (
                      <>
                        <Input
                          label={t(
                            'config_management.visual.sections.network.priority_overrides_fill_first_range'
                          )}
                          type="number"
                          min={1}
                          placeholder={t(
                            'config_management.visual.sections.network.priority_overrides_inherit_global'
                          )}
                          value={rule.fillFirstRange}
                          onChange={(event) =>
                            updateRoutingPriorityOverride(rule.clientId, {
                              fillFirstRange: event.target.value,
                            })
                          }
                          disabled={disabled}
                          hint={t(
                            'config_management.visual.sections.network.priority_overrides_fill_first_range_hint'
                          )}
                          error={fillFirstRangeError}
                        />
                        <Input
                          label={t(
                            'config_management.visual.sections.network.priority_overrides_fill_first_per_auth_rpm'
                          )}
                          type="number"
                          min={0}
                          placeholder={t(
                            'config_management.visual.sections.network.priority_overrides_inherit_global'
                          )}
                          value={rule.fillFirstPerAuthRpm}
                          onChange={(event) =>
                            updateRoutingPriorityOverride(rule.clientId, {
                              fillFirstPerAuthRpm: event.target.value,
                            })
                          }
                          disabled={disabled}
                          hint={`${t(
                            'config_management.visual.sections.network.priority_overrides_fill_first_per_auth_rpm_hint'
                          )}${
                            effectivePerAuthRequestLimit > 0
                              ? ` ${t(
                                  'config_management.visual.sections.network.routing_generic_limit_precedence'
                                )}`
                              : ''
                          }`}
                          error={fillFirstPerAuthRpmError}
                        />
                      </>
                    )}
                  </div>
                  <div className={styles.subscriptionOverrideSection}>
                    <div className={styles.blockHeaderRow}>
                      <div>
                        <div className={styles.blockLabel}>
                          {t(
                            'config_management.visual.sections.network.priority_subscription_overrides'
                          )}
                        </div>
                        <div className={styles.fieldHint}>
                          {t(
                            'config_management.visual.sections.network.priority_subscription_overrides_hint'
                          )}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => addRoutingSubscriptionOverride(rule.clientId)}
                        disabled={disabled}
                      >
                        {t(
                          'config_management.visual.sections.network.priority_subscription_overrides_add'
                        )}
                      </Button>
                    </div>
                    {rule.subscriptionOverrides.length === 0 ? (
                      <div className={styles.emptyState}>
                        {t(
                          'config_management.visual.sections.network.priority_subscription_overrides_empty'
                        )}
                      </div>
                    ) : (
                      <ConfigTable
                        numbered
                        label={t(
                          'config_management.visual.sections.network.priority_subscription_overrides'
                        )}
                        columns={[
                          t('config_management.visual.common.rule_column'),
                          t('config_management.visual.common.match_column'),
                          t('config_management.visual.common.effect_column'),
                          t('config_management.visual.common.actions'),
                        ]}
                      >
                        {rule.subscriptionOverrides.map((subscriptionRule, subscriptionIndex) => {
                          const planTypesError = getRoutingSubscriptionOverrideError(
                            rule.clientId,
                            subscriptionRule.clientId,
                            'planTypes'
                          );
                          const subscriptionLimitError = getRoutingSubscriptionOverrideError(
                            rule.clientId,
                            subscriptionRule.clientId,
                            'perAuthRequestLimit'
                          );
                          const subscriptionWindowError = getRoutingSubscriptionOverrideError(
                            rule.clientId,
                            subscriptionRule.clientId,
                            'perAuthRequestWindowMinutes'
                          );
                          const credentialsError = getRoutingSubscriptionOverrideError(
                            rule.clientId,
                            subscriptionRule.clientId,
                            'credentials'
                          );
                          const planTypesInputId = `routing-subscription-${subscriptionRule.clientId}-plan-types`;
                          const planTypesHintId = `${planTypesInputId}-hint`;
                          const planTypesErrorId = `${planTypesInputId}-error`;
                          const providersInputId = `routing-subscription-${subscriptionRule.clientId}-providers`;
                          const providersHintId = `${providersInputId}-hint`;
                          return (
                            <ConfigTableRow
                              key={subscriptionRule.clientId}
                              title={t(
                                'config_management.visual.sections.network.priority_subscription_overrides_rule',
                                { index: subscriptionIndex + 1 }
                              )}
                              initialExpanded={
                                !baselineValues.routingPriorityOverrides.some((saved) =>
                                  saved.subscriptionOverrides.some(
                                    (entry) => entry.clientId === subscriptionRule.clientId
                                  )
                                )
                              }
                              invalid={Boolean(
                                planTypesError ||
                                credentialsError ||
                                subscriptionLimitError ||
                                subscriptionWindowError
                              )}
                              labels={[
                                t('config_management.visual.common.rule_column'),
                                t('config_management.visual.common.match_column'),
                                t('config_management.visual.common.effect_column'),
                              ]}
                              cells={[
                                <strong>#{subscriptionIndex + 1}</strong>,
                                <ConfigSummary
                                  entries={[
                                    [
                                      t('routing_credentials.label'),
                                      (subscriptionRule.credentials ?? []).join(', '),
                                    ],
                                    ['providers', subscriptionRule.providers.join(', ')],
                                    [
                                      'plan-types',
                                      subscriptionRule.planTypes.join(', ') ||
                                        t(
                                          'config_management.visual.sections.network.priority_subscription_overrides_plan_types_empty'
                                        ),
                                    ],
                                  ]}
                                />,
                                <ConfigSummary
                                  entries={[
                                    [
                                      'per-auth-request-limit',
                                      limitOverrideSummary(subscriptionRule.perAuthRequestLimit, t),
                                    ],
                                    [
                                      'per-auth-request-window-minutes',
                                      subscriptionRule.perAuthRequestLimit.trim() &&
                                      Number(subscriptionRule.perAuthRequestLimit) === 0
                                        ? ''
                                        : subscriptionRule.perAuthRequestWindowMinutes,
                                    ],
                                    [
                                      'per-auth-concurrency',
                                      limitOverrideSummary(subscriptionRule.perAuthConcurrency, t),
                                    ],
                                  ]}
                                  empty={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_inherit_priority'
                                  )}
                                />,
                              ]}
                              actions={
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={disabled}
                                  className={styles.destructiveAction}
                                  onClick={() =>
                                    removeRoutingSubscriptionOverride(
                                      rule.clientId,
                                      subscriptionRule.clientId
                                    )
                                  }
                                >
                                  {t('config_management.visual.common.delete')}
                                </Button>
                              }
                            >
                              <div className={styles.subscriptionOverrideGrid}>
                                <div className={styles.subscriptionCredentialPicker}>
                                  <RoutingCredentialPicker
                                    value={subscriptionRule.credentials ?? []}
                                    priority={rule.priority}
                                    disabled={disabled}
                                    error={credentialsError}
                                    onChange={(credentials) =>
                                      updateRoutingSubscriptionOverride(
                                        rule.clientId,
                                        subscriptionRule.clientId,
                                        { credentials }
                                      )
                                    }
                                  />
                                </div>
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types'
                                  )}
                                  htmlFor={planTypesInputId}
                                  hint={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_plan_types_hint'
                                  )}
                                  hintId={planTypesHintId}
                                  error={planTypesError}
                                  errorId={planTypesErrorId}
                                >
                                  <TagListEditor
                                    value={subscriptionRule.planTypes}
                                    disabled={disabled}
                                    inputId={planTypesInputId}
                                    inputAriaLabel={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_plan_types'
                                    )}
                                    ariaDescribedBy={`${planTypesHintId}${
                                      planTypesError ? ` ${planTypesErrorId}` : ''
                                    }`}
                                    ariaInvalid={Boolean(planTypesError)}
                                    placeholder={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_plan_types_placeholder'
                                    )}
                                    emptyLabel={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_plan_types_empty'
                                    )}
                                    suggestionOptions={routingPlanTypeSuggestionOptions}
                                    suggestionButtonLabel={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_plan_types_choose'
                                    )}
                                    suggestionTitle={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_plan_types_choose_title'
                                    )}
                                    suggestionDescription={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_plan_types_choose_desc'
                                    )}
                                    onChange={(planTypes) =>
                                      updateRoutingSubscriptionOverride(
                                        rule.clientId,
                                        subscriptionRule.clientId,
                                        { planTypes }
                                      )
                                    }
                                  />
                                </FieldShell>
                                <FieldShell
                                  label={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_providers'
                                  )}
                                  htmlFor={providersInputId}
                                  hint={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_providers_hint'
                                  )}
                                  hintId={providersHintId}
                                >
                                  <TagListEditor
                                    value={subscriptionRule.providers}
                                    disabled={disabled}
                                    inputId={providersInputId}
                                    inputAriaLabel={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_providers'
                                    )}
                                    ariaDescribedBy={providersHintId}
                                    placeholder={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_providers_placeholder'
                                    )}
                                    emptyLabel={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_providers_empty'
                                    )}
                                    suggestionOptions={providerOptions}
                                    suggestionButtonLabel={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_providers_choose'
                                    )}
                                    suggestionTitle={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_providers_choose_title'
                                    )}
                                    suggestionDescription={t(
                                      'config_management.visual.sections.network.priority_subscription_overrides_providers_choose_desc'
                                    )}
                                    onChange={(providers) =>
                                      updateRoutingSubscriptionOverride(
                                        rule.clientId,
                                        subscriptionRule.clientId,
                                        { providers }
                                      )
                                    }
                                  />
                                </FieldShell>
                                {admissionSupported && (
                                  <Input
                                    label={t('traffic.credential_limit')}
                                    type="number"
                                    min={0}
                                    value={subscriptionRule.perAuthConcurrency ?? ''}
                                    placeholder={t('traffic.inherit')}
                                    disabled={disabled}
                                    onChange={(e) =>
                                      updateRoutingSubscriptionOverride(
                                        rule.clientId,
                                        subscriptionRule.clientId,
                                        { perAuthConcurrency: e.target.value }
                                      )
                                    }
                                  />
                                )}
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_limit'
                                  )}
                                  type="number"
                                  min={0}
                                  placeholder={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_inherit_priority'
                                  )}
                                  value={subscriptionRule.perAuthRequestLimit}
                                  onChange={(event) =>
                                    updateRoutingSubscriptionOverride(
                                      rule.clientId,
                                      subscriptionRule.clientId,
                                      {
                                        perAuthRequestLimit: event.target.value,
                                      }
                                    )
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_limit_hint'
                                  )}
                                  error={subscriptionLimitError}
                                />
                                <Input
                                  label={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_window'
                                  )}
                                  type="number"
                                  min={1}
                                  placeholder={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_inherit_priority'
                                  )}
                                  value={subscriptionRule.perAuthRequestWindowMinutes}
                                  onChange={(event) =>
                                    updateRoutingSubscriptionOverride(
                                      rule.clientId,
                                      subscriptionRule.clientId,
                                      {
                                        perAuthRequestWindowMinutes: event.target.value,
                                      }
                                    )
                                  }
                                  disabled={disabled}
                                  hint={t(
                                    'config_management.visual.sections.network.priority_subscription_overrides_window_hint'
                                  )}
                                  error={subscriptionWindowError}
                                />
                              </div>
                            </ConfigTableRow>
                          );
                        })}
                      </ConfigTable>
                    )}
                  </div>
                </ConfigTableRow>
              );
            })}
          </ConfigTable>
        )}
      </SettingsDisclosure>
    </>
  );
}
