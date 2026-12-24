import { useMemo } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/ui/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from '@/components/config/ConfigTable';
import { CodexIdentityEditor } from '@/features/codexIdentity/CodexIdentityEditor';
import { RoutingQueueFields } from './RoutingQueueFields';
import { makeClientId } from '@/utils/clientId';
import type { RoutingPriorityOverrideVisualEntry as Rule } from '@/types/visualConfig';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import {
  getValidationMessage,
  limitOverrideSummary,
  hasDirtyConfigField,
} from '@/features/config/settingsFields';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';
import { PrioritySubscriptionOverrides } from './PrioritySubscriptionOverrides';
import {
  PriorityPolicyFields,
  PriorityLimitFields,
  type PriorityDefaults,
} from './PriorityOverrideFields';

const STRATEGIES = [
  ['', 'priority_overrides_strategy_inherit'],
  ['round-robin', 'strategy_round_robin'],
  ['weighted-round-robin', 'strategy_weighted_round_robin'],
  ['fill-first', 'strategy_fill_first'],
  ['random', 'strategy_random'],
] as const;

function newPriority(priority = ''): Rule {
  return {
    clientId: makeClientId(),
    priority,
    strategy: '',
    maxRetryCredentials: '',
    fillFirstRange: '',
    fillFirstPerAuthRpm: '',
    perAuthRequestLimit: '',
    perAuthRequestWindowMinutes: '',
    subscriptionOverrides: [],
  };
}

function savedRows(rules: Rule[]) {
  const priorities = new Map<string, Rule>();
  const subscriptions = new Set<string>();
  for (const rule of rules) {
    priorities.set(rule.clientId, rule);
    for (const entry of rule.subscriptionOverrides) subscriptions.add(entry.clientId);
  }
  return { priorities, subscriptions };
}

function usePriorityDefaults(
  t: TFunction,
  {
    values,
    admissionSupported,
    tierSupported,
    spilloverSupported,
  }: Pick<
    SettingsSectionProps,
    'values' | 'admissionSupported' | 'tierSupported' | 'spilloverSupported'
  >
): PriorityDefaults {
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
  const queueEnabled = values.routingAdmission?.queue.enabled;
  // Reuse the same global choices across rows while editing an override.
  return useMemo(() => {
    const defaultTier =
      values.routingServiceTierPolicy === 'inherit'
        ? t('tier_policy.inherit_legacy')
        : t('tier_policy.' + values.routingServiceTierPolicy);
    const fromGlobal = (value: string | number) => t('tier_policy.follow_global', { value });
    const followLimit = (value: string | number) =>
      fromGlobal(Number(value) > 0 ? value : t('traffic.unlimited'));
    return {
      strategyOptions,
      tier: tierSupported ? fromGlobal(defaultTier) : undefined,
      spilloverOptions: spilloverSupported
        ? [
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
          ]
        : undefined,
      maxRetryCredentials: followLimit(values.maxRetryCredentials),
      admission: admissionSupported
        ? {
            concurrency: followLimit(values.routingAdmission?.concurrency ?? 0),
            queue: fromGlobal(t(queueEnabled ? 'traffic.queue_on' : 'traffic.no_queue')),
          }
        : undefined,
      requestLimit: followLimit(values.routingPerAuthRequestLimit),
      windowMinutes: fromGlobal(Number(values.routingPerAuthRequestWindowMinutes) || 1),
      fillFirstRange: fromGlobal(Math.max(1, Number(values.routingFillFirstRange) || 1)),
      fillFirstRpm: followLimit(values.routingFillFirstPerAuthRpm),
    };
  }, [
    t,
    strategyOptions,
    admissionSupported,
    tierSupported,
    spilloverSupported,
    values.routingServiceTierPolicy,
    values.routingSessionAffinityCapacitySpillover,
    values.maxRetryCredentials,
    values.routingAdmission?.concurrency,
    queueEnabled,
    values.routingPerAuthRequestLimit,
    values.routingPerAuthRequestWindowMinutes,
    values.routingFillFirstRange,
    values.routingFillFirstPerAuthRpm,
  ]);
}

function priorityCells(
  t: TFunction,
  rule: Rule,
  index: number,
  defaults: PriorityDefaults,
  requestLimitActive: boolean,
  codexIdentitySupported: boolean
) {
  const identityCount = codexIdentitySupported && rule.codex ? Object.keys(rule.codex).length : 0;
  return [
    <strong>#{index + 1}</strong>,
    <ConfigSummary
      entries={[
        [t('config_management.visual.sections.network.priority_overrides_priority'), rule.priority],
      ]}
    />,
    <ConfigSummary
      empty={t('config_management.visual.common.inherit_global')}
      entries={[
        [
          t('config_management.visual.sections.network.priority_overrides_strategy'),
          defaults.strategyOptions.find((option) => option.value === rule.strategy)?.label ??
            rule.strategy,
        ],
        ['max-retry-credentials', rule.maxRetryCredentials],
        [
          t('tier_policy.title'),
          defaults.tier !== undefined
            ? rule.serviceTierPolicy && rule.serviceTierPolicy !== 'inherit'
              ? t('tier_policy.' + rule.serviceTierPolicy)
              : defaults.tier
            : '',
        ],
        [
          t('fill_order.spillover'),
          !defaults.spilloverOptions || rule.sessionAffinityCapacitySpillover === undefined
            ? ''
            : t(rule.sessionAffinityCapacitySpillover ? 'codex_identity.on' : 'codex_identity.off'),
        ],
        ['per-auth-concurrency', limitOverrideSummary(rule.perAuthConcurrency, t)],
        ['per-auth-request-limit', limitOverrideSummary(rule.perAuthRequestLimit, t)],
        [
          'per-auth-request-window-minutes',
          requestLimitActive ? rule.perAuthRequestWindowMinutes : '',
        ],
        [
          t('config_management.visual.sections.network.routing_fill_first_range'),
          rule.fillFirstRange,
        ],
        [
          t('config_management.visual.sections.network.routing_fill_first_per_auth_rpm'),
          rule.fillFirstPerAuthRpm,
        ],
        [
          t('traffic.queue_policy'),
          defaults.admission && rule.queue
            ? t(rule.queue.enabled ? 'traffic.queue_on' : 'traffic.no_queue')
            : '',
        ],
        ['Codex', identityCount ? t('codex_identity.overridden', { count: identityCount }) : ''],
        [
          t('config_management.visual.sections.network.priority_subscription_overrides'),
          rule.subscriptionOverrides.length
            ? t('config_management.settings_center.rules_summary', {
                count: rule.subscriptionOverrides.length,
              })
            : '',
        ],
      ]}
    />,
  ];
}

function fillFirstState(
  rule: Rule,
  original: Rule | undefined,
  globalStrategy: SettingsSectionProps['values']['routingStrategy'],
  focused: boolean
) {
  if ((rule.strategy || globalStrategy) === 'fill-first') return 'active';
  if (
    focused ||
    rule.fillFirstRange !== (original?.fillFirstRange ?? '') ||
    rule.fillFirstPerAuthRpm !== (original?.fillFirstPerAuthRpm ?? '')
  )
    return 'inactive';
  return 'hidden';
}

function usePriorityRows({
  values,
  baselineValues,
  validationErrors,
  selectedPriority,
  onChange,
}: Pick<
  SettingsSectionProps,
  'values' | 'baselineValues' | 'validationErrors' | 'selectedPriority' | 'onChange'
>) {
  const saved = useMemo(
    () => savedRows(baselineValues.routingPriorityOverrides),
    [baselineValues.routingPriorityOverrides]
  );
  const invalidPaths = useMemo(
    () =>
      Object.keys(validationErrors ?? {}).filter(
        (key) => key.startsWith('routingPriorityOverrides.') && validationErrors?.[key]
      ),
    [validationErrors]
  );
  const rules = values.routingPriorityOverrides;
  const add = (priority?: string) =>
    onChange({ routingPriorityOverrides: [...rules, newPriority(priority)] });
  const remove = (clientId: string) =>
    onChange({ routingPriorityOverrides: rules.filter((rule) => rule.clientId !== clientId) });
  const selectedRule =
    selectedPriority === undefined
      ? undefined
      : rules.find(
          (rule) =>
            rule.priority.trim() !== '' && Number(rule.priority) === Number(selectedPriority)
        );
  const missingPriority = selectedPriority !== undefined && !selectedRule;
  function updateRule(clientId: string, patch: Partial<Rule>) {
    onChange({
      routingPriorityOverrides: rules.map((rule) =>
        rule.clientId === clientId ? { ...rule, ...patch } : rule
      ),
    });
  }
  return { rules, saved, selectedRule, missingPriority, invalidPaths, add, remove, updateRule };
}

export function PrioritySettings(props: SettingsSectionProps) {
  const {
    values,
    validationErrors,
    disabled,
    dirtyFields,
    providerOptions,
    focusTarget,
    focusRequest,
    selectedPriority,
    priorityFocus,
    selectedSubscription,
    admissionSupported,
    codexIdentitySupported,
    routingPriorityOverridesErrorCount,
  } = props;
  const { t } = useTranslation();
  const defaults = usePriorityDefaults(t, props);
  const { rules, saved, selectedRule, missingPriority, invalidPaths, add, remove, updateRule } =
    usePriorityRows(props);
  const labels = [
    t('config_management.visual.common.rule_column'),
    t('config_management.visual.common.match_column'),
    t('config_management.visual.common.effect_column'),
  ];

  const dirty = hasDirtyConfigField(dirtyFields, ['routingPriorityOverrides']);
  return (
    <SettingsDisclosure
      id="config-routing-priority-overrides"
      title={t('config_management.visual.sections.network.priority_overrides')}
      description={t('config_management.visual.sections.network.priority_overrides_desc')}
      summary={t('config_management.settings_center.rules_summary', {
        count: rules.length,
      })}
      focusTarget={focusTarget}
      dirty={dirty}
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
          onClick={() => add(missingPriority ? selectedPriority : '')}
          disabled={disabled}
        >
          {missingPriority
            ? t('settings_hub.add_priority', { value: selectedPriority })
            : t('config_management.visual.sections.network.priority_overrides_add')}
        </Button>
      </div>
      {rules.length === 0 ? (
        <div className={styles.emptyState}>
          {t('config_management.visual.sections.network.priority_overrides_empty')}
        </div>
      ) : (
        <ConfigTable
          numbered
          label={t('config_management.visual.sections.network.priority_overrides')}
          columns={[...labels, t('config_management.visual.common.actions')]}
        >
          {rules.map((rule, index) => {
            const path = `routingPriorityOverrides.${rule.clientId}`;
            const fieldError = (field: keyof Rule) =>
              getValidationMessage(t, validationErrors?.[`${path}.${field}`]);
            const update = (patch: Partial<Rule>) => updateRule(rule.clientId, patch);
            const selected = selectedRule === rule;
            const fieldId = (field: string) =>
              selected ? 'rule-' + selectedPriority + '-' + field : undefined;
            const original = saved.priorities.get(rule.clientId);
            const fillFirst = fillFirstState(
              rule,
              original,
              values.routingStrategy,
              selected && !!priorityFocus?.startsWith(`rule-${selectedPriority}-fill-first-`)
            );
            const requestLimitActive =
              Number(
                rule.perAuthRequestLimit.trim()
                  ? rule.perAuthRequestLimit
                  : values.routingPerAuthRequestLimit
              ) > 0;
            const fields = { rule, defaults, disabled, fieldId, fieldError, update };
            return (
              <ConfigTableRow
                key={rule.clientId}
                reveal={selected ? focusRequest : undefined}
                title={t('config_management.visual.sections.network.priority_overrides_rule', {
                  index: index + 1,
                })}
                initialExpanded={!original}
                invalid={invalidPaths.some((key) => key.startsWith(`${path}.`))}
                labels={labels}
                cells={priorityCells(
                  t,
                  rule,
                  index,
                  defaults,
                  requestLimitActive,
                  codexIdentitySupported
                )}
                actions={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    className={styles.destructiveAction}
                    onClick={() => remove(rule.clientId)}
                  >
                    {t('config_management.visual.common.delete')}
                  </Button>
                }
              >
                <PriorityPolicyFields {...fields} />
                <PriorityLimitFields
                  {...fields}
                  fillFirst={fillFirst}
                  requestLimitActive={requestLimitActive}
                />
                {admissionSupported && (
                  <RoutingQueueFields
                    id={fieldId('queue')}
                    path={`${path}.queue`}
                    focusTarget={priorityFocus}
                    validationErrors={validationErrors}
                    inheritedLabel={defaults.admission?.queue}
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
  );
}
