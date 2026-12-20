import { TierSelect } from '@/components/providers/ServiceTierPolicy';
import { useTranslation } from 'react-i18next';
import { Select, type SelectOption } from '@/components/ui/Select';
import type {
  RoutingPriorityOverrideStrategy,
  RoutingPriorityOverrideVisualEntry,
} from '@/types/visualConfig';
import { FieldShell, SettingInput, SectionGrid } from '@/features/config/SettingsLayout';

export type PriorityDefaults = {
  strategyOptions: readonly SelectOption[];
  maxRetryCredentials: string;
  tier?: string;
  spilloverOptions?: readonly SelectOption[];
  admission?: { concurrency: string; queue: string };
  requestLimit: string;
  windowMinutes: string;
  fillFirstRange: string;
  fillFirstRpm: string;
};

type RuleFields = {
  rule: RoutingPriorityOverrideVisualEntry;
  defaults: PriorityDefaults;
  disabled: boolean;
  fieldId: (field: string) => string | undefined;
  fieldError: (field: keyof RoutingPriorityOverrideVisualEntry) => string | undefined;
  update: (patch: Partial<RoutingPriorityOverrideVisualEntry>) => void;
};

export function PriorityPolicyFields({
  rule,
  defaults,
  disabled,
  fieldId,
  fieldError,
  update,
}: RuleFields) {
  const { t } = useTranslation();
  const strategyLabelId = `routing-priority-${rule.clientId}-strategy-label`;
  return (
    <SectionGrid>
      <SettingInput
        label={t('config_management.visual.sections.network.priority_overrides_priority')}
        type="number"
        placeholder="0"
        id={fieldId('priority')}
        value={rule.priority}
        onChange={(event) => update({ priority: event.target.value })}
        disabled={disabled}
        error={fieldError('priority')}
      />
      <FieldShell
        label={t('config_management.visual.sections.network.priority_overrides_strategy')}
        labelId={strategyLabelId}
      >
        <Select
          id={fieldId('strategy')}
          value={rule.strategy}
          options={defaults.strategyOptions}
          disabled={disabled}
          ariaLabelledBy={strategyLabelId}
          onChange={(strategy) => update({ strategy: strategy as RoutingPriorityOverrideStrategy })}
        />
      </FieldShell>
      <SettingInput
        label={t(
          'config_management.visual.sections.network.priority_overrides_max_retry_credentials'
        )}
        type="number"
        id={fieldId('max-retry-credentials')}
        placeholder={defaults.maxRetryCredentials}
        value={rule.maxRetryCredentials}
        onChange={(event) => update({ maxRetryCredentials: event.target.value })}
        disabled={disabled}
        error={fieldError('maxRetryCredentials')}
      />
      {defaults.tier !== undefined && (
        <FieldShell label={t('tier_policy.title')} labelId={'tier-' + rule.clientId}>
          <TierSelect
            disabled={disabled}
            id={fieldId('tier')}
            value={rule.serviceTierPolicy}
            inheritLabel={defaults.tier}
            onChange={(value) =>
              update({ serviceTierPolicy: value === 'inherit' ? undefined : value })
            }
          />
        </FieldShell>
      )}
      {defaults.spilloverOptions && (
        <FieldShell label={t('fill_order.spillover')} labelId={`spillover-${rule.clientId}`}>
          <Select
            id={fieldId('spillover')}
            ariaLabelledBy={`spillover-${rule.clientId}`}
            value={
              rule.sessionAffinityCapacitySpillover === undefined
                ? ''
                : String(rule.sessionAffinityCapacitySpillover)
            }
            options={defaults.spilloverOptions}
            disabled={disabled}
            onChange={(value) =>
              update({
                sessionAffinityCapacitySpillover: value === '' ? undefined : value === 'true',
              })
            }
          />
        </FieldShell>
      )}
      {defaults.admission && (
        <SettingInput
          label={t('traffic.credential_limit')}
          type="number"
          min={0}
          id={fieldId('concurrency')}
          value={rule.perAuthConcurrency ?? ''}
          error={fieldError('perAuthConcurrency')}
          placeholder={defaults.admission.concurrency}
          disabled={disabled}
          onChange={(e) => update({ perAuthConcurrency: e.target.value })}
        />
      )}
    </SectionGrid>
  );
}

type LimitFields = RuleFields & {
  fillFirst: 'active' | 'inactive' | 'hidden';
  requestLimitActive: boolean;
};

export function PriorityLimitFields({
  rule,
  defaults,
  disabled,
  fieldId,
  fieldError,
  update,
  fillFirst,
  requestLimitActive,
}: LimitFields) {
  const { t } = useTranslation();
  return (
    <>
      <SectionGrid>
        <SettingInput
          label={t(
            'config_management.visual.sections.network.priority_overrides_per_auth_request_limit'
          )}
          type="number"
          min={0}
          placeholder={defaults.requestLimit}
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
          placeholder={defaults.windowMinutes}
          id={fieldId('window')}
          value={rule.perAuthRequestWindowMinutes}
          onChange={(event) => update({ perAuthRequestWindowMinutes: event.target.value })}
          disabled={disabled}
          hint={t(
            'config_management.visual.sections.network.priority_overrides_per_auth_request_window_minutes_hint'
          )}
          error={fieldError('perAuthRequestWindowMinutes')}
        />
      </SectionGrid>
      {fillFirst === 'inactive' && (
        <div className="hint">
          {t('config_management.visual.sections.network.fill_first_inactive')}
        </div>
      )}
      {fillFirst !== 'hidden' && (
        <SectionGrid>
          <SettingInput
            label={t(
              'config_management.visual.sections.network.priority_overrides_fill_first_range'
            )}
            type="number"
            min={1}
            id={fieldId('fill-first-range')}
            placeholder={defaults.fillFirstRange}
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
            placeholder={defaults.fillFirstRpm}
            value={rule.fillFirstPerAuthRpm}
            onChange={(event) => update({ fillFirstPerAuthRpm: event.target.value })}
            disabled={disabled}
            hint={`${t(
              'config_management.visual.sections.network.priority_overrides_fill_first_per_auth_rpm_hint'
            )}${
              requestLimitActive
                ? ` ${t(
                    'config_management.visual.sections.network.routing_generic_limit_precedence'
                  )}`
                : ''
            }`}
            error={fieldError('fillFirstPerAuthRpm')}
          />
        </SectionGrid>
      )}
    </>
  );
}
