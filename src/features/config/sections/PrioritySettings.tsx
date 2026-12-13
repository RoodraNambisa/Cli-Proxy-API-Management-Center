import { TierSelect } from '@/components/providers/ServiceTierPolicy';
import { CodexIdentityEditor } from '@/features/codexIdentity/CodexIdentityEditor';
import { RoutingQueueFields } from './RoutingQueueFields';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import type {
  RoutingPriorityOverrideStrategy,
  RoutingPriorityOverrideVisualEntry,
} from '@/types/visualConfig';
import { makeClientId } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import {
  getValidationMessage,
  limitOverrideSummary,
  hasDirtyConfigField,
} from '@/features/config/settingsFields';
import { FieldShell, SettingInput, SectionGrid } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';
import { PrioritySubscriptionOverrides } from './PrioritySubscriptionOverrides';

const STRATEGIES = [
  ['', 'priority_overrides_strategy_inherit'],
  ['round-robin', 'strategy_round_robin'],
  ['weighted-round-robin', 'strategy_weighted_round_robin'],
  ['fill-first', 'strategy_fill_first'],
  ['random', 'strategy_random'],
] as const;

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
  priorityFocus,
  selectedSubscription,
  admissionSupported,
  codexIdentitySupported,
  tierSupported,
  spilloverSupported,
  routingPriorityOverridesErrorCount,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const strategyOptions = useMemo(
    () =>
      STRATEGIES.map(([value, key]) => ({
        value,
        label: value
          ? t(`config_management.visual.sections.network.${key}`)
          : t('tier_policy.follow_global', {
              value: t(
                'config_management.visual.sections.network.' +
                  STRATEGIES.find(([name]) => name === values.routingStrategy)?.[1]
              ),
            }),
      })),
    [t, values.routingStrategy]
  );
  const defaultTier =
    values.routingServiceTierPolicy === 'inherit'
      ? t('tier_policy.inherit_legacy')
      : t('tier_policy.' + values.routingServiceTierPolicy);
  const saved = useMemo(() => {
    const priorities = new Map<string, RoutingPriorityOverrideVisualEntry>();
    const subscriptions = new Set<string>();
    for (const rule of baselineValues.routingPriorityOverrides) {
      priorities.set(rule.clientId, rule);
      for (const entry of rule.subscriptionOverrides) subscriptions.add(entry.clientId);
    }
    return { priorities, subscriptions };
  }, [baselineValues.routingPriorityOverrides]);
  const fromGlobal = (value: string | number) => t('tier_policy.follow_global', { value });
  const followLimit = (value: string | number) =>
    fromGlobal(Number(value) > 0 ? value : t('traffic.unlimited'));
  const labels = [
    t('config_management.visual.common.rule_column'),
    t('config_management.visual.common.match_column'),
    t('config_management.visual.common.effect_column'),
  ];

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
            compact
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
            columns={[...labels, t('config_management.visual.common.actions')]}
          >
            {values.routingPriorityOverrides.map((rule, index) => {
              const path = `routingPriorityOverrides.${rule.clientId}`;
              const fieldError = (field: keyof RoutingPriorityOverrideVisualEntry) =>
                getValidationMessage(t, validationErrors?.[`${path}.${field}`]);
              const update = (patch: Partial<RoutingPriorityOverrideVisualEntry>) =>
                updateRoutingPriorityOverride(rule.clientId, patch);
              const selected = selectedRule === rule;
              const fieldId = (field: string) =>
                selected ? 'rule-' + selectedPriority + '-' + field : undefined;
              const strategyLabelId = `routing-priority-${rule.clientId}-strategy-label`;
              const effectiveStrategy = rule.strategy || values.routingStrategy;
              const original = saved.priorities.get(rule.clientId);
              const showFillFirst =
                effectiveStrategy === 'fill-first' ||
                (selected && priorityFocus?.startsWith(`rule-${selectedPriority}-fill-first-`)) ||
                rule.fillFirstRange !== (original?.fillFirstRange ?? '') ||
                rule.fillFirstPerAuthRpm !== (original?.fillFirstPerAuthRpm ?? '');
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
                  initialExpanded={!original}
                  invalid={Object.entries(validationErrors ?? {}).some(
                    ([key, error]) => Boolean(error) && key.startsWith(`${path}.`)
                  )}
                  labels={labels}
                  cells={[
                    <strong>#{index + 1}</strong>,
                    <ConfigSummary
                      entries={[
                        [
                          t(
                            'config_management.visual.sections.network.priority_overrides_priority'
                          ),
                          rule.priority,
                        ],
                      ]}
                    />,
                    <ConfigSummary
                      empty={t('config_management.visual.common.inherit_global')}
                      entries={[
                        [
                          t(
                            'config_management.visual.sections.network.priority_overrides_strategy'
                          ),
                          strategyOptions.find((option) => option.value === rule.strategy)?.label ??
                            rule.strategy,
                        ],
                        ['max-retry-credentials', rule.maxRetryCredentials],
                        [
                          t('tier_policy.title'),
                          tierSupported
                            ? rule.serviceTierPolicy && rule.serviceTierPolicy !== 'inherit'
                              ? t('tier_policy.' + rule.serviceTierPolicy)
                              : t('tier_policy.follow_global', { value: defaultTier })
                            : '',
                        ],
                        [
                          t('fill_order.spillover'),
                          !spilloverSupported || rule.sessionAffinityCapacitySpillover === undefined
                            ? ''
                            : t(
                                rule.sessionAffinityCapacitySpillover
                                  ? 'codex_identity.on'
                                  : 'codex_identity.off'
                              ),
                        ],
                        ['per-auth-concurrency', limitOverrideSummary(rule.perAuthConcurrency, t)],
                        [
                          'per-auth-request-limit',
                          limitOverrideSummary(rule.perAuthRequestLimit, t),
                        ],
                        [
                          'per-auth-request-window-minutes',
                          effectivePerAuthRequestLimit > 0 ? rule.perAuthRequestWindowMinutes : '',
                        ],
                        [
                          t('config_management.visual.sections.network.routing_fill_first_range'),
                          rule.fillFirstRange,
                        ],
                        [
                          t(
                            'config_management.visual.sections.network.routing_fill_first_per_auth_rpm'
                          ),
                          rule.fillFirstPerAuthRpm,
                        ],
                        [
                          t('traffic.queue_policy'),
                          admissionSupported && rule.queue
                            ? t(rule.queue.enabled ? 'traffic.queue_on' : 'traffic.no_queue')
                            : '',
                        ],
                        [
                          'Codex',
                          codexIdentitySupported && rule.codex && Object.keys(rule.codex).length
                            ? t('codex_identity.overridden', {
                                count: Object.keys(rule.codex).length,
                              })
                            : '',
                        ],
                        [
                          t(
                            'config_management.visual.sections.network.priority_subscription_overrides'
                          ),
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
                  <SectionGrid>
                    <SettingInput
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_priority'
                      )}
                      type="number"
                      placeholder="0"
                      id={fieldId('priority')}
                      value={rule.priority}
                      onChange={(event) => update({ priority: event.target.value })}
                      disabled={disabled}
                      error={fieldError('priority')}
                    />
                    <FieldShell
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_strategy'
                      )}
                      labelId={strategyLabelId}
                    >
                      <Select
                        id={fieldId('strategy')}
                        value={rule.strategy}
                        options={strategyOptions}
                        disabled={disabled}
                        ariaLabelledBy={strategyLabelId}
                        onChange={(strategy) =>
                          update({ strategy: strategy as RoutingPriorityOverrideStrategy })
                        }
                      />
                    </FieldShell>
                    <SettingInput
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_max_retry_credentials'
                      )}
                      type="number"
                      id={fieldId('max-retry-credentials')}
                      placeholder={followLimit(values.maxRetryCredentials)}
                      value={rule.maxRetryCredentials}
                      onChange={(event) => update({ maxRetryCredentials: event.target.value })}
                      disabled={disabled}
                      error={fieldError('maxRetryCredentials')}
                    />
                    {tierSupported && (
                      <FieldShell label={t('tier_policy.title')} labelId={'tier-' + rule.clientId}>
                        <TierSelect
                          disabled={disabled}
                          id={fieldId('tier')}
                          value={rule.serviceTierPolicy}
                          inheritLabel={t('tier_policy.follow_global', { value: defaultTier })}
                          onChange={(value) =>
                            update({ serviceTierPolicy: value === 'inherit' ? undefined : value })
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
                          id={fieldId('spillover')}
                          ariaLabelledBy={`spillover-${rule.clientId}`}
                          value={
                            rule.sessionAffinityCapacitySpillover === undefined
                              ? ''
                              : String(rule.sessionAffinityCapacitySpillover)
                          }
                          options={[
                            {
                              value: '',
                              label: fromGlobal(
                                t(
                                  values.routingSessionAffinityCapacitySpillover
                                    ? 'codex_identity.on'
                                    : 'codex_identity.off'
                                )
                              ),
                            },
                            { value: 'true', label: t('codex_identity.on') },
                            { value: 'false', label: t('codex_identity.off') },
                          ]}
                          disabled={disabled}
                          onChange={(value) =>
                            update({
                              sessionAffinityCapacitySpillover:
                                value === '' ? undefined : value === 'true',
                            })
                          }
                        />
                      </FieldShell>
                    )}
                    {admissionSupported && (
                      <SettingInput
                        label={t('traffic.credential_limit')}
                        type="number"
                        min={0}
                        id={fieldId('concurrency')}
                        value={rule.perAuthConcurrency ?? ''}
                        error={fieldError('perAuthConcurrency')}
                        placeholder={followLimit(values.routingAdmission?.concurrency ?? 0)}
                        disabled={disabled}
                        onChange={(e) => update({ perAuthConcurrency: e.target.value })}
                      />
                    )}
                  </SectionGrid>
                  <SectionGrid>
                    <SettingInput
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_limit'
                      )}
                      type="number"
                      min={0}
                      placeholder={followLimit(values.routingPerAuthRequestLimit)}
                      id={fieldId('limit')}
                      value={rule.perAuthRequestLimit}
                      onChange={(event) => update({ perAuthRequestLimit: event.target.value })}
                      disabled={disabled}
                      hint={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_limit_hint'
                      )}
                      error={fieldError('perAuthRequestLimit')}
                    />
                    <SettingInput
                      label={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes'
                      )}
                      type="number"
                      min={1}
                      placeholder={fromGlobal(
                        Number(values.routingPerAuthRequestWindowMinutes) || 1
                      )}
                      id={fieldId('window')}
                      value={rule.perAuthRequestWindowMinutes}
                      onChange={(event) =>
                        update({ perAuthRequestWindowMinutes: event.target.value })
                      }
                      disabled={disabled}
                      hint={t(
                        'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes_hint'
                      )}
                      error={fieldError('perAuthRequestWindowMinutes')}
                    />
                  </SectionGrid>
                  {showFillFirst && effectiveStrategy !== 'fill-first' && (
                    <div className="hint">
                      {t('config_management.visual.sections.network.fill_first_inactive')}
                    </div>
                  )}
                  {showFillFirst && (
                    <SectionGrid>
                      <SettingInput
                        label={t(
                          'config_management.visual.sections.network.priority_overrides_fill_first_range'
                        )}
                        type="number"
                        min={1}
                        id={fieldId('fill-first-range')}
                        placeholder={fromGlobal(
                          Math.max(1, Number(values.routingFillFirstRange) || 1)
                        )}
                        value={rule.fillFirstRange}
                        onChange={(event) => update({ fillFirstRange: event.target.value })}
                        disabled={disabled}
                        hint={t(
                          'config_management.visual.sections.network.priority_overrides_fill_first_range_hint'
                        )}
                        error={fieldError('fillFirstRange')}
                      />
                      <SettingInput
                        label={t(
                          'config_management.visual.sections.network.priority_overrides_fill_first_per_auth_rpm'
                        )}
                        type="number"
                        min={0}
                        id={fieldId('fill-first-per-auth-rpm')}
                        placeholder={followLimit(values.routingFillFirstPerAuthRpm)}
                        value={rule.fillFirstPerAuthRpm}
                        onChange={(event) => update({ fillFirstPerAuthRpm: event.target.value })}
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
                        error={fieldError('fillFirstPerAuthRpm')}
                      />
                    </SectionGrid>
                  )}
                  {admissionSupported && (
                    <RoutingQueueFields
                      id={fieldId('queue')}
                      path={`${path}.queue`}
                      focusTarget={priorityFocus}
                      validationErrors={validationErrors}
                      inheritedLabel={fromGlobal(
                        t(
                          values.routingAdmission?.queue.enabled
                            ? 'traffic.queue_on'
                            : 'traffic.no_queue'
                        )
                      )}
                      value={rule.queue}
                      disabled={disabled}
                      onChange={(queue) => update({ queue })}
                    />
                  )}
                  {codexIdentitySupported && (
                    <CodexIdentityEditor
                      id={fieldId('codex') ?? `codex-identity-${rule.clientId}`}
                      value={rule.codex}
                      error={fieldError('codex')}
                      disabled={disabled}
                      onChange={(codex) => update({ codex })}
                    />
                  )}
                  <PrioritySubscriptionOverrides
                    id={fieldId('subscriptions')}
                    selectedIndex={selected ? selectedSubscription : undefined}
                    focusRequest={focusRequest}
                    rule={rule}
                    savedIds={saved.subscriptions}
                    providerOptions={providerOptions}
                    validationErrors={validationErrors}
                    admissionSupported={admissionSupported}
                    disabled={disabled}
                    onChange={(subscriptionOverrides) => update({ subscriptionOverrides })}
                  />
                </ConfigTableRow>
              );
            })}
          </ConfigTable>
        )}
      </SettingsDisclosure>
    </>
  );
}
